<?php
// Contact form endpoint for the IONOS web hosting copy of the site (POST /api/contact).
// Same contract as contact-service/server.mjs: JSON in, JSON out, same field rules and messages,
// so site/src/lib/contact-client.mjs works unchanged. Mail goes out through the host's PHP mail().
//
// Settings and data live in a "private" folder next to the web root (never served):
//   <deploy dir>/site/api/contact.php     this file
//   <deploy dir>/private/contact-config.php  written by .github/workflows/deploy-ionos.yml
//   <deploy dir>/private/contacts.jsonl      every valid message (mode 0600)
//   <deploy dir>/private/rate-limit.json     recent send times per hashed visitor address

declare(strict_types=1);

const MAX_BODY = 10000;
const RATE_MAX = 5;
const RATE_WINDOW = 3600;

$privateDir = getenv('RESUME_CONTACT_PRIVATE') ?: dirname(__DIR__, 2) . '/private';

function reply(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    echo json_encode($body);
    exit;
}

function one_line_ok(string $v): bool
{
    return !preg_match('/[\r\n\x{0085}\x{2028}\x{2029}\x{0}]/u', $v);
}

function clean($v): string
{
    return is_string($v) ? trim($v) : '';
}

// Mirrors contact-service/validate.mjs (limits and wording).
function validate_contact(array $src): array
{
    $v = [];
    foreach (['first_name', 'last_name', 'email', 'phone', 'title', 'company', 'city', 'state', 'subject', 'message'] as $f) {
        $v[$f] = clean($src[$f] ?? '');
    }
    $v['email'] = mb_strtolower($v['email']);
    $v['state'] = mb_strtoupper($v['state']);
    $e = [];
    if ($v['first_name'] === '') $e['first_name'] = 'First name is required';
    if ($v['last_name'] === '') $e['last_name'] = 'Last name is required';
    foreach (['first_name' => 100, 'last_name' => 100, 'title' => 100, 'company' => 200, 'city' => 100] as $f => $max) {
        if (isset($e[$f])) continue;
        if (!one_line_ok($v[$f])) $e[$f] = 'This field must be one line';
        elseif (mb_strlen($v[$f]) > $max) $e[$f] = "This field cannot exceed $max characters";
    }
    $email = '/^[^\s@<>()\[\],;:"\\\\]+@[^\s@<>()\[\],;:"\\\\]+\.[^\s@<>()\[\],;:"\\\\]{2,}$/u';
    if ($v['email'] === '') $e['email'] = 'Email is required';
    elseif (mb_strlen($v['email']) > 254 || !preg_match($email, $v['email']) || !one_line_ok($v['email'])) {
        $e['email'] = 'Please enter a valid email address';
    }
    if ($v['phone'] !== '') {
        $digits = preg_replace('/\D/', '', $v['phone']);
        if (strlen($digits) !== 10) $e['phone'] = 'Please enter a valid 10-digit phone number.';
        $v['phone'] = $digits;
    }
    if ($v['state'] !== '' && !preg_match('/^[A-Z]{2}$/', $v['state'])) $e['state'] = 'Use the two-letter state code';
    if ($v['subject'] === '') $e['subject'] = 'Subject is required';
    elseif (mb_strlen($v['subject']) > 200) $e['subject'] = 'Subject cannot exceed 200 characters';
    elseif (!one_line_ok($v['subject'])) $e['subject'] = 'Subject must be one line';
    $len = mb_strlen($v['message']);
    if ($v['message'] === '') $e['message'] = 'Message is required';
    elseif ($len < 10) $e['message'] = 'Message must be at least 10 characters long.';
    elseif ($len > 2000) $e['message'] = 'Message cannot exceed 2000 characters.';
    return [$v, $e];
}

function build_message(array $c): string
{
    $loc = trim($c['city'] . ' ' . $c['state']);
    return implode("\n", [
        'New contact form submission:', '',
        "From: {$c['first_name']} {$c['last_name']}",
        "Email: {$c['email']}",
        'Phone: ' . ($c['phone'] ?: 'Not provided'),
        'Title: ' . ($c['title'] ?: 'Not provided'),
        'Company: ' . ($c['company'] ?: 'Not provided'),
        'Location: ' . ($loc ?: 'Not provided'),
        '', 'Message:', $c['message'], '', 'Sent via: Portfolio Contact Form',
    ]);
}

// File-based limiter: RATE_MAX messages per RATE_WINDOW seconds per visitor. Addresses are stored hashed.
function rate_allow(string $file, string $ip, int $now): bool
{
    $fh = @fopen($file, 'c+');
    if (!$fh) return true; // never block real visitors because the limiter itself broke
    try {
        flock($fh, LOCK_EX);
        $data = json_decode((string) stream_get_contents($fh), true);
        if (!is_array($data)) $data = [];
        foreach ($data as $k => $list) {
            $data[$k] = array_values(array_filter((array) $list, fn($t) => is_int($t) && $now - $t < RATE_WINDOW));
            if (!$data[$k]) unset($data[$k]);
        }
        $key = hash('sha256', $ip);
        $recent = $data[$key] ?? [];
        $ok = count($recent) < RATE_MAX;
        if ($ok) $recent[] = $now;
        $data[$key] = $recent;
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode($data));
        fflush($fh);
        return $ok;
    } finally {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
}

// ---- request ----

$configFile = $privateDir . '/contact-config.php';
$config = is_file($configFile) ? require $configFile : null;
if (!is_array($config) || empty($config['mail_to']) || empty($config['mail_from'])) {
    error_log('resume contact: missing settings');
    reply(500, ['ok' => false]);
}
$allowed = array_values(array_filter((array) ($config['allowed_origins'] ?? [])));

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$originOk = !$allowed || in_array($origin, $allowed, true);
if ($allowed) header('Vary: Origin');
if ($allowed && $originOk) header('Access-Control-Allow-Origin: ' . $origin);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'OPTIONS') {
    if (!$originOk) reply(403, ['ok' => false]);
    header('Access-Control-Allow-Headers: content-type');
    header('Access-Control-Allow-Methods: POST');
    http_response_code(204);
    exit;
}
if ($method !== 'POST') {
    header('Allow: POST, OPTIONS');
    reply(405, ['ok' => false]);
}
if (!$originOk) reply(403, ['ok' => false]);

$type = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
if ($type !== 'application/json') reply(415, ['ok' => false]);

if (!is_dir($privateDir)) @mkdir($privateDir, 0700, true);
if (!rate_allow($privateDir . '/rate-limit.json', $_SERVER['REMOTE_ADDR'] ?? 'unknown', time())) {
    reply(429, ['ok' => false, 'error' => 'Too many messages. Please try again later.']);
}

$raw = file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
if ($raw === false) reply(400, ['ok' => false]);
if (strlen($raw) > MAX_BODY) reply(413, ['ok' => false]);
$data = json_decode($raw, true);
if (!is_array($data) || array_is_list($data) && $data !== []) reply(400, ['ok' => false]);

// Hidden spam field filled in: pretend it worked, send and keep nothing.
if (clean($data['website'] ?? '') !== '') reply(200, ['ok' => true]);

[$value, $errors] = validate_contact($data);
if ($errors) reply(400, ['ok' => false, 'errors' => $errors]);

// Every header value below is one line: the visitor's email passed the one-line check above.
$subject = mb_encode_mimeheader('Contact Form: ' . $value['subject'], 'UTF-8', 'Q');
$headers = [
    'From' => $config['mail_from'],
    'Reply-To' => $value['email'],
    'MIME-Version' => '1.0',
    'Content-Type' => 'text/plain; charset=UTF-8',
    'Content-Transfer-Encoding' => '8bit',
];
$mailed = mail($config['mail_to'], $subject, build_message($value), $headers, '-f' . $config['mail_from']);
if (!$mailed) error_log('resume contact: mail() failed');

// Every valid message is kept in the log, including ones the mail server refused.
$log = $privateDir . '/contacts.jsonl';
$isNew = !is_file($log);
$line = json_encode(['at' => gmdate('c'), 'mailed' => $mailed] + $value, JSON_UNESCAPED_UNICODE) . "\n";
if (@file_put_contents($log, $line, FILE_APPEND | LOCK_EX) === false) error_log('resume contact: log failed');
elseif ($isNew) @chmod($log, 0600);

if (!$mailed) reply(502, ['ok' => false, 'error' => 'Could not send the message. Please try again later.']);
reply(200, ['ok' => true]);
