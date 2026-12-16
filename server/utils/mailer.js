const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

const EMAIL_LOG_DIR = path.join(__dirname, '..', 'logs', 'emails');

function formatDate(date) {
  return new Date(date).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function createTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, USE_ETHEREAL } = process.env;

  if (SMTP_HOST && SMTP_USER && SMTP_PASS) {
    return {
      mode: 'smtp',
      transporter: nodemailer.createTransport({
        host: SMTP_HOST,
        port: Number(SMTP_PORT) || 587,
        secure: SMTP_SECURE === 'true',
        auth: {
          user: SMTP_USER,
          pass: SMTP_PASS,
        },
      }),
    };
  }

  if (USE_ETHEREAL === 'true') {
    const testAccount = await nodemailer.createTestAccount();
    return {
      mode: 'ethereal',
      transporter: nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      }),
    };
  }

  // Fallback for local dev without SMTP credentials: Nodemailer builds the full RFC-822 message
  // and we write it to server/logs/emails/<orderNumber>.eml for easy inspection.
  return {
    mode: 'file-fallback',
    transporter: nodemailer.createTransport({
      streamTransport: true,
      newline: 'unix',
      buffer: true,
    }),
  };
}

function buildRentalConfirmationEmail(user, order) {
  const rentalDateStr = formatDate(order.orderDate);
  const dueDateStr = formatDate(order.dueDate);
  const totalStr = `$${Number(order.totalRentalFee).toFixed(2)}`;

  const itemLines = order.items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.title} by ${item.author}\n   Format: ${item.format} | Qty: ${item.quantity} | Fee: $${item.unitFee.toFixed(2)} each | Subtotal: $${item.lineTotal.toFixed(2)}`
    )
    .join('\n');

  const text = [
    `Hello ${user.name},`,
    '',
    'Thank you for renting with Campus Library! Your rental order is confirmed.',
    '',
    `Order ID: ${order.orderNumber} (Ref: ${order._id})`,
    `Rental Date: ${rentalDateStr}`,
    `Due Date: ${dueDateStr}`,
    '',
    'Rental Summary:',
    '----------------------------------------',
    itemLines,
    '----------------------------------------',
    `Total Rental Fee: ${totalStr}`,
    '',
    `Please return all rented books on or before ${dueDateStr}.`,
    '',
    'Regards,',
    'Campus Library',
  ].join('\n');

  const rowsHtml = order.items
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;">
          <strong>${escapeHtml(item.title)}</strong><br/>
          <span style="color:#555;font-size:13px;">${escapeHtml(item.author)}</span>
        </td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;">${escapeHtml(item.format)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:center;">${item.quantity}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">$${item.lineTotal.toFixed(2)}</td>
      </tr>`
    )
    .join('');

  const html = `
  <div style="font-family:Arial,sans-serif;color:#222;max-width:620px;margin:0 auto;line-height:1.5;">
    <h2 style="margin-bottom:4px;color:#1f3a5f;">Rental Order Confirmed</h2>
    <p style="margin-top:0;color:#555;">Hello ${escapeHtml(user.name)}, your library rental has been processed.</p>

    <div style="background:#f4f6f8;padding:12px 16px;border-radius:4px;margin:16px 0;font-size:14px;">
      <div><strong>Order ID:</strong> ${escapeHtml(order.orderNumber)}</div>
      <div><strong>Database Reference:</strong> ${escapeHtml(order._id)}</div>
      <div><strong>Rental Date:</strong> ${rentalDateStr}</div>
      <div><strong>Due Date:</strong> ${dueDateStr}</div>
    </div>

    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:12px;">
      <thead>
        <tr style="background:#e9edf2;text-align:left;">
          <th style="padding:8px 10px;">Book</th>
          <th style="padding:8px 10px;">Format</th>
          <th style="padding:8px 10px;text-align:center;">Qty</th>
          <th style="padding:8px 10px;text-align:right;">Subtotal</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="3" style="padding:10px;text-align:right;font-weight:bold;">Total Rental Fee:</td>
          <td style="padding:10px;text-align:right;font-weight:bold;">${totalStr}</td>
        </tr>
      </tfoot>
    </table>

    <p style="margin-top:18px;font-size:13px;color:#555;">
      Please return all rented books on or before <strong>${dueDateStr}</strong>.
    </p>
  </div>`;

  return {
    from: process.env.EMAIL_FROM || 'Campus Library <no-reply@campuslibrary.local>',
    to: user.email,
    subject: `Library Rental Confirmation - ${order.orderNumber}`,
    text,
    html,
  };
}

async function sendRentalConfirmationEmail(user, order) {
  const { mode, transporter } = await createTransporter();
  const mailOptions = buildRentalConfirmationEmail(user, order);
  const info = await transporter.sendMail(mailOptions);

  let previewUrl = '';
  let savedFilePath = '';

  if (mode === 'ethereal') {
    previewUrl = nodemailer.getTestMessageUrl(info) || '';
    console.log(`[Email/Ethereal] Sent to ${user.email}. Preview: ${previewUrl}`);
  } else if (mode === 'file-fallback') {
    fs.mkdirSync(EMAIL_LOG_DIR, { recursive: true });
    savedFilePath = path.join(EMAIL_LOG_DIR, `${order.orderNumber}.eml`);
    fs.writeFileSync(savedFilePath, info.message);
    console.log(`[Email/Local] Saved confirmation email for ${user.email} to ${savedFilePath}`);
  } else {
    console.log(`[Email/SMTP] Sent confirmation to ${user.email} (messageId: ${info.messageId})`);
  }

  return {
    sent: true,
    mode,
    messageId: info.messageId || '',
    previewUrl,
    savedFilePath: savedFilePath ? `logs/emails/${order.orderNumber}.eml` : '',
  };
}

module.exports = {
  sendRentalConfirmationEmail,
  buildRentalConfirmationEmail,
};
