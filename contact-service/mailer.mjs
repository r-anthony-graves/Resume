import nodemailer from 'nodemailer';

export function buildMessage(c) {
  return [
    'New contact form submission:', '',
    `From: ${c.first_name} ${c.last_name}`,
    `Email: ${c.email}`,
    `Phone: ${c.phone || 'Not provided'}`,
    `Title: ${c.title || 'Not provided'}`,
    `Company: ${c.company || 'Not provided'}`,
    `Location: ${[c.city, c.state].filter(Boolean).join(' ') || 'Not provided'}`,
    '', 'Message:', c.message, '', 'Sent via: Portfolio Contact Form',
  ].join('\n');
}

export function createMailer(env = process.env) {
  for (const k of ['SMTP_HOST', 'MAIL_TO', 'MAIL_FROM']) {
    if (!env[k]) throw new Error(`missing setting ${k}`);
  }
  const secure = env.SMTP_SECURE === '1';
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure,
    // When a login is used, never fall back to sending it over an unencrypted connection.
    requireTLS: !secure && Boolean(env.SMTP_USER),
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    async send(c) {
      await transport.sendMail({
        from: env.MAIL_FROM, to: env.MAIL_TO, replyTo: c.email,
        subject: `Contact Form: ${c.subject}`, text: buildMessage(c),
      });
    },
  };
}
