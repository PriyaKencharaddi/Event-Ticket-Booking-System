const nodemailer = require('nodemailer');

async function sendVerificationCode(email, code) {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !SMTP_FROM) {
    throw new Error('Email service is not configured');
  }

  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 587),
    secure: SMTP_SECURE === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  });
  await transport.sendMail({
    from: SMTP_FROM,
    to: email,
    subject: 'Your TicketView verification code',
    text: `Your verification code is ${code}. It expires in 10 minutes.`
  });
}

module.exports = { sendVerificationCode };
