<?php
// Contact form handler. Runs on the same IONOS web hosting as the pages: plain PHP, no packages.
//
// The contact page posts JSON here (see ../js/contact-client.mjs). This script checks the message,
// sends it with PHP's mail() and keeps a copy in a log file. Replies are JSON:
//   200 {"ok":true}                      sent
//   400 {"ok":false,"errors":{...}}      a field is wrong (same wording as the page's own checks)
//   403 / 405 / 413 / 415 {"ok":false}   not from this site / not a POST / too large / not JSON
//   429 {"ok":false,"error":"..."}       more than 5 messages in an hour from one address
//   502 {"ok":false,"error":"..."}       the mail system refused the message (it is still logged)
//
// Settings: the build writes contact-config.php next to this file when CONTACT_MAIL_TO or
// CONTACT_MAIL_FROM is set (ionos/README.md). Without it, both are the address below.
// The log and the rate-limit file live in contact-data/ beside the site folder, outside the web root.
//
// Written for PHP 7.4 and newer.
declare(strict_types=1);

const CONTACT_DEFAULT_ADDRESS = 'r_anthony@raygraves.com';
const CONTACT_MAX_BODY = 10000;
const CONTACT_RATE_MAX = 5;
const CONTACT_RATE_WINDOW = 3600;

// One plain address: no spaces, quotes, brackets, commas or other address-list characters.
const CONTACT_EMAIL = '/^[^\s\p{Z}\p{Cc}\x{FEFF}@<>()\[\],;:"\\\\]+@[^\s\p{Z}\p{Cc}\x{FEFF}@<>()\[\],;:"\\\\]+\.[^\s\p{Z}\p{Cc}\x{FEFF}@<>()\[\],;:"\\\\]{2,}$/uD';
// Stricter form for the addresses this script itself sends from and to.
const CONTACT_PLAIN_ADDRESS = '/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/D';
const CONTACT_LINE_BREAK = '/[\r\n\x{0085}\x{2028}\x{2029}\x00]/u';
const CONTACT_EDGE_SPACE = '/^[\s\p{Z}\x{FEFF}]+|[\s\p{Z}\x{FEFF}]+$/u';

function contact_reply(int $status, array $body, array $headers = []): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    foreach ($headers as $name => $value) {
        header($name . ': ' . $value);
    }
    echo json_encode($body);
    exit;
}

// Trims the way the page's JavaScript does (Unicode spaces too). Text that is not valid UTF-8 becomes ''.
function contact_trim($value): string
{
    if (!is_string($value)) {
        return '';
    }
    $trimmed = preg_replace(CONTACT_EDGE_SPACE, '', $value);
    return is_string($trimmed) ? $trimmed : '';
}

// Length as JavaScript counts it, so the page and this script agree on every limit.
function contact_length(string $text): int
{
    return (int) preg_match_all('/./su', $text) + (int) preg_match_all('/[\x{10000}-\x{10FFFF}]/u', $text);
}

function contact_lower(string $text): string
{
    return function_exists('mb_strtolower') ? mb_strtolower($text, 'UTF-8') : strtolower($text);
}

function contact_upper(string $text): string
{
    return function_exists('mb_strtoupper') ? mb_strtoupper($text, 'UTF-8') : strtoupper($text);
}

// Same rules, limits and wording as validateContactFields in js/contact-client.mjs.
// Returns [errors, cleaned values].
function contact_validate(array $src): array
{
    $errors = [];
    $v = [];
    foreach (['first_name', 'last_name', 'email', 'phone', 'title', 'company', 'city', 'state', 'subject', 'message'] as $name) {
        $v[$name] = contact_trim($src[$name] ?? null);
    }
    $v['email'] = contact_lower($v['email']);
    $v['state'] = contact_upper($v['state']);

    if ($v['first_name'] === '') {
        $errors['first_name'] = 'First name is required';
    }
    if ($v['last_name'] === '') {
        $errors['last_name'] = 'Last name is required';
    }
    foreach (['first_name' => 100, 'last_name' => 100, 'title' => 100, 'company' => 200, 'city' => 100] as $name => $max) {
        if (isset($errors[$name])) {
            continue;
        }
        if (preg_match(CONTACT_LINE_BREAK, $v[$name]) === 1) {
            $errors[$name] = 'This field must be one line';
        } elseif (contact_length($v[$name]) > $max) {
            $errors[$name] = "This field cannot exceed $max characters";
        }
    }
    if ($v['email'] === '') {
        $errors['email'] = 'Email is required';
    } elseif (contact_length($v['email']) > 254 || preg_match(CONTACT_EMAIL, $v['email']) !== 1) {
        $errors['email'] = 'Please enter a valid email address';
    }
    if ($v['phone'] !== '') {
        $digits = (string) preg_replace('/[^0-9]/', '', $v['phone']);
        if (strlen($digits) !== 10) {
            $errors['phone'] = 'Please enter a valid 10-digit phone number.';
        }
        $v['phone'] = $digits;
    }
    if ($v['state'] !== '' && preg_match('/^[A-Z]{2}$/D', $v['state']) !== 1) {
        $errors['state'] = 'Use the two-letter state code';
    }
    if ($v['subject'] === '') {
        $errors['subject'] = 'Subject is required';
    } elseif (contact_length($v['subject']) > 200) {
        $errors['subject'] = 'Subject cannot exceed 200 characters';
    } elseif (preg_match(CONTACT_LINE_BREAK, $v['subject']) === 1) {
        $errors['subject'] = 'Subject must be one line';
    }
    if ($v['message'] === '') {
        $errors['message'] = 'Message is required';
    } elseif (contact_length($v['message']) < 10) {
        $errors['message'] = 'Message must be at least 10 characters long.';
    } elseif (contact_length($v['message']) > 2000) {
        $errors['message'] = 'Message cannot exceed 2000 characters.';
    }
    return [$errors, $v];
}

// True when the request comes from a page of this same site. A browser always says where a POST
// comes from (Origin, or Referer on old browsers); a request that says neither is refused.
function contact_same_site(array $server): bool
{
    $host = strtolower((string) ($server['HTTP_HOST'] ?? ''));
    if ($host === '') {
        return false;
    }
    foreach (['HTTP_ORIGIN', 'HTTP_REFERER'] as $key) {
        $from = (string) ($server[$key] ?? '');
        if ($from === '') {
            continue;
        }
        $parts = parse_url($from);
        if (!is_array($parts) || !isset($parts['host'])) {
            return false;
        }
        return strtolower($parts['host']) . (isset($parts['port']) ? ':' . $parts['port'] : '') === $host;
    }
    return false;
}

// The folder for the log and the rate-limit file: beside the site folder, so the web server does
// not serve it and a deploy (which mirrors only the site folder) never deletes it.
function contact_data_dir(array $config): string
{
    $dir = isset($config['data_dir']) && is_string($config['data_dir']) && $config['data_dir'] !== ''
        ? $config['data_dir']
        : dirname(__DIR__, 2) . '/contact-data';
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    // In case some other address is ever pointed at the parent folder.
    if (is_dir($dir) && !is_file($dir . '/.htaccess')) {
        @file_put_contents($dir . '/.htaccess', "Require all denied\n");
    }
    return $dir;
}

// At most CONTACT_RATE_MAX messages per CONTACT_RATE_WINDOW seconds from one address. Addresses are
// stored hashed. If the file cannot be used, the message is let through rather than losing it.
function contact_rate_allow(string $dir, string $ip, int $now): bool
{
    $handle = @fopen($dir . '/rate.json', 'c+');
    if ($handle === false) {
        error_log('contact: rate file not writable');
        return true;
    }
    try {
        flock($handle, LOCK_EX);
        $hits = json_decode((string) stream_get_contents($handle), true);
        if (!is_array($hits)) {
            $hits = [];
        }
        $oldest = $now - CONTACT_RATE_WINDOW;
        foreach ($hits as $key => $times) {
            $recent = [];
            foreach (is_array($times) ? $times : [] as $t) {
                if (is_int($t) && $t > $oldest) {
                    $recent[] = $t;
                }
            }
            if ($recent) {
                $hits[$key] = $recent;
            } else {
                unset($hits[$key]);
            }
        }
        $key = hash('sha256', $ip);
        $mine = $hits[$key] ?? [];
        $allowed = count($mine) < CONTACT_RATE_MAX;
        if ($allowed) {
            $mine[] = $now;
            $hits[$key] = $mine;
        }
        ftruncate($handle, 0);
        rewind($handle);
        fwrite($handle, (string) json_encode((object) $hits));
        fflush($handle);
        return $allowed;
    } finally {
        flock($handle, LOCK_UN);
        fclose($handle);
    }
}

function contact_message_text(array $c): string
{
    $or = function (string $text): string {
        return $text !== '' ? $text : 'Not provided';
    };
    $location = trim($c['city'] . ' ' . $c['state']);
    return implode("\n", [
        'New contact form submission:', '',
        'From: ' . $c['first_name'] . ' ' . $c['last_name'],
        'Email: ' . $c['email'],
        'Phone: ' . $or($c['phone']),
        'Title: ' . $or($c['title']),
        'Company: ' . $or($c['company']),
        'Location: ' . $or($location),
        '', 'Message:', $c['message'], '', 'Sent via: Portfolio Contact Form',
    ]);
}

// A header value: plain ASCII goes as it is, anything else as UTF-8 encoded words (RFC 2047),
// split between characters and folded so no line gets too long.
function contact_header_text(string $text): string
{
    if (preg_match('/[^\x20-\x7E]/', $text) !== 1) {
        return $text;
    }
    $words = [];
    $chunk = '';
    foreach ((array) preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY) as $char) {
        if (strlen($chunk) + strlen($char) > 39) {
            $words[] = '=?UTF-8?B?' . base64_encode($chunk) . '?=';
            $chunk = '';
        }
        $chunk .= $char;
    }
    if ($chunk !== '') {
        $words[] = '=?UTF-8?B?' . base64_encode($chunk) . '?=';
    }
    return implode("\r\n ", $words);
}

function contact_send(array $c, string $to, string $from): bool
{
    $headers = [
        'From' => $from,
        'MIME-Version' => '1.0',
        'Content-Type' => 'text/plain; charset=UTF-8',
        'Content-Transfer-Encoding' => 'quoted-printable',
    ];
    // Replies go to the visitor. An address with characters outside plain ASCII is left to the
    // message text, where it always is, rather than risked in a header.
    if (preg_match('/^[\x21-\x7E]+$/D', $c['email']) === 1) {
        $headers['Reply-To'] = $c['email'];
    }
    $subject = contact_header_text('Contact Form: ' . $c['subject']);
    $body = quoted_printable_encode((string) preg_replace('/\r\n|\r|\n/', "\r\n", contact_message_text($c)));
    // -f makes the site address the envelope sender too, so bounces come back to it. If the host
    // does not take the option, send without it rather than not at all.
    return @mail($to, $subject, $body, $headers, '-f' . $from) || @mail($to, $subject, $body, $headers);
}

function contact_log(string $dir, array $c, bool $mailed): void
{
    $at = (new DateTime('now', new DateTimeZone('UTC')))->format('Y-m-d\TH:i:s.v\Z');
    $line = json_encode(['at' => $at, 'mailed' => $mailed] + $c, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (!is_string($line) || @file_put_contents($dir . '/contacts.jsonl', $line . "\n", FILE_APPEND | LOCK_EX) === false) {
        error_log('contact: log not written');
    }
}

function contact_address(array $config, string $key): string
{
    $value = $config[$key] ?? '';
    return is_string($value) && preg_match(CONTACT_PLAIN_ADDRESS, $value) === 1 ? $value : CONTACT_DEFAULT_ADDRESS;
}

function contact_handle(): void
{
    $server = $_SERVER;
    if (($server['REQUEST_METHOD'] ?? '') !== 'POST') {
        contact_reply(405, ['ok' => false], ['Allow' => 'POST']);
    }
    if (!contact_same_site($server)) {
        contact_reply(403, ['ok' => false]);
    }
    $type = strtolower(trim(explode(';', (string) ($server['CONTENT_TYPE'] ?? $server['HTTP_CONTENT_TYPE'] ?? ''))[0]));
    if ($type !== 'application/json') {
        contact_reply(415, ['ok' => false]);
    }

    $configFile = __DIR__ . '/contact-config.php';
    $config = is_file($configFile) ? require $configFile : [];
    if (!is_array($config)) {
        $config = [];
    }
    $dir = contact_data_dir($config);

    if (!contact_rate_allow($dir, (string) ($server['REMOTE_ADDR'] ?? 'unknown'), time())) {
        contact_reply(429, ['ok' => false, 'error' => 'Too many messages. Please try again later.']);
    }

    if ((int) ($server['CONTENT_LENGTH'] ?? 0) > CONTACT_MAX_BODY) {
        contact_reply(413, ['ok' => false]);
    }
    $raw = file_get_contents('php://input', false, null, 0, CONTACT_MAX_BODY + 1);
    if ($raw === false) {
        contact_reply(400, ['ok' => false]);
    }
    if (strlen($raw) > CONTACT_MAX_BODY) {
        contact_reply(413, ['ok' => false]);
    }
    $data = json_decode($raw);
    if (!($data instanceof stdClass)) {
        contact_reply(400, ['ok' => false]);
    }
    $data = get_object_vars($data);

    // Hidden spam field filled in: pretend it worked, send and keep nothing.
    $trap = $data['website'] ?? null;
    if ($trap !== null && !(is_string($trap) && contact_trim($trap) === '')) {
        contact_reply(200, ['ok' => true]);
    }

    [$errors, $value] = contact_validate($data);
    if ($errors) {
        contact_reply(400, ['ok' => false, 'errors' => $errors]);
    }

    $mailed = contact_send($value, contact_address($config, 'mail_to'), contact_address($config, 'mail_from'));
    if (!$mailed) {
        error_log('contact: mail refused');
    }
    // Every valid message is kept in the log, including ones the mail system refused.
    contact_log($dir, $value, $mailed);
    if (!$mailed) {
        contact_reply(502, ['ok' => false, 'error' => 'Could not send the message. Please try again later.']);
    }
    contact_reply(200, ['ok' => true]);
}

// Warnings must never end up in the reply, and new files are readable by the site's own user only.
ini_set('display_errors', '0');
umask(0077);
try {
    contact_handle();
} catch (Throwable $e) {
    // Error text can carry paths or settings, so only the kind of error is logged.
    error_log('contact: request failed (' . get_class($e) . ')');
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json');
    }
    echo json_encode(['ok' => false]);
}
