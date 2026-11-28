const { EmailClient } = require("@azure/communication-email");

const connectionString = process.env.AZURE_COMMUNICATION_CONNECTION_STRING;
const senderAddress = process.env.AZURE_EMAIL_FROM;

if (!connectionString || !senderAddress) {
  console.warn("Azure Communication Services email configuration is missing");
}

const emailClient = connectionString ? new EmailClient(connectionString) : null;

/**
 * Send password reset email with OTP code
 * @param {string} recipientEmail - The recipient's email address
 * @param {string} recipientName - The recipient's name
 * @param {string} resetToken - The reset token/OTP code
 * @returns {Promise<void>}
 */
async function sendPasswordResetEmail(recipientEmail, recipientName, resetToken) {
  if (!emailClient) {
    throw new Error("Email service is not configured");
  }

  const emailMessage = {
    senderAddress: senderAddress,
    content: {
      subject: "Password Reset Request - Clicks Admin",
      plainText: `Hello ${recipientName},\n\nYou have requested to reset your password. Your password reset code is:\n\n${resetToken}\n\nThis code will expire in 15 minutes.\n\nIf you did not request this password reset, please ignore this email.\n\nBest regards,\nClicks Support Team`,
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background-color: #1a73e8; color: white; padding: 20px; text-align: center; }
            .content { padding: 30px; background-color: #f9f9f9; }
            .code-box { background-color: #ffffff; border: 2px solid #1a73e8; padding: 20px; text-align: center; margin: 20px 0; border-radius: 5px; }
            .code { font-size: 32px; font-weight: bold; color: #1a73e8; letter-spacing: 5px; }
            .footer { text-align: center; padding: 20px; color: #666; font-size: 12px; }
            .warning { color: #e74c3c; margin-top: 20px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>Clicks Admin Portal</h1>
            </div>
            <div class="content">
              <h2>Password Reset Request</h2>
              <p>Hello ${recipientName},</p>
              <p>You have requested to reset your password. Use the code below to reset your password:</p>
              <div class="code-box">
                <div class="code">${resetToken}</div>
              </div>
              <p><strong>This code will expire in 15 minutes.</strong></p>
              <p class="warning">If you did not request this password reset, please ignore this email and your password will remain unchanged.</p>
            </div>
            <div class="footer">
              <p>&copy; ${new Date().getFullYear()} Clicks Roadside Assistance. All rights reserved.</p>
            </div>
          </div>
        </body>
        </html>
      `
    },
    recipients: {
      to: [{ address: recipientEmail }]
    }
  };

  try {
    const poller = await emailClient.beginSend(emailMessage);
    const result = await poller.pollUntilDone();
    console.log(`Email sent successfully. Message ID: ${result.id}`);
    return result;
  } catch (error) {
    console.error("Error sending email:", error);
    throw new Error("Failed to send password reset email");
  }
}

/**
 * Send password reset confirmation email
 * @param {string} recipientEmail - The recipient's email address
 * @param {string} recipientName - The recipient's name
 * @returns {Promise<void>}
 */
async function sendPasswordResetConfirmationEmail(recipientEmail, recipientName) {
  if (!emailClient) {
    throw new Error("Email service is not configured");
  }

  const emailMessage = {
    senderAddress: senderAddress,
    content: {
      subject: "Password Reset Successful - Clicks Admin",
      plainText: `Hello ${recipientName},\n\nYour password has been successfully reset.\n\nIf you did not perform this action, please contact support immediately.\n\nBest regards,\nClicks Support Team`,
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background-color: #27ae60; color: white; padding: 20px; text-align: center; }
            .content { padding: 30px; background-color: #f9f9f9; }
            .footer { text-align: center; padding: 20px; color: #666; font-size: 12px; }
            .warning { color: #e74c3c; margin-top: 20px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>Clicks Admin Portal</h1>
            </div>
            <div class="content">
              <h2>Password Reset Successful</h2>
              <p>Hello ${recipientName},</p>
              <p>Your password has been successfully reset. You can now log in with your new password.</p>
              <p class="warning">If you did not perform this action, please contact our support team immediately.</p>
            </div>
            <div class="footer">
              <p>&copy; ${new Date().getFullYear()} Clicks Roadside Assistance. All rights reserved.</p>
            </div>
          </div>
        </body>
        </html>
      `
    },
    recipients: {
      to: [{ address: recipientEmail }]
    }
  };

  try {
    const poller = await emailClient.beginSend(emailMessage);
    const result = await poller.pollUntilDone();
    console.log(`Confirmation email sent successfully. Message ID: ${result.id}`);
    return result;
  } catch (error) {
    console.error("Error sending confirmation email:", error);
    throw new Error("Failed to send password reset confirmation email");
  }
}

/**
 * Ops copy of a website contact form. Missing Azure config is a no-op so
 * the ticket is still saved in Contact Us.
 */
async function sendWebsiteContactEmail({ name, email, phone, issue, description, ticketNumber }) {
  if (!emailClient || !senderAddress) return null;
  const to = process.env.SUPPORT_INBOX_EMAIL || "support@sanad.qa";
  const poller = await emailClient.beginSend({
    senderAddress,
    content: {
      subject: `[Clicks website] ${ticketNumber || ""} ${issue || "Message"}`.trim(),
      plainText: [
        `Ticket: ${ticketNumber || "—"}`,
        `From: ${name} <${email}>`,
        phone ? `Phone: ${phone}` : null,
        `Topic: ${issue || "—"}`,
        "",
        description,
      ]
        .filter(Boolean)
        .join("\n"),
    },
    recipients: { to: [{ address: to }] },
    replyTo: email ? [{ address: email }] : undefined,
  });
  return poller.pollUntilDone();
}

/** True when this server can send email at all (Azure account and sender set). */
function isEmailConfigured() {
  return Boolean(emailClient && senderAddress);
}

/**
 * Staff reply to a website contact-form ticket, for a visitor with no app
 * account. Waits only until Azure accepts the message, so the reply screen
 * is not held up by delivery; a later delivery failure is logged.
 * Throws when email is not set up or Azure refuses the message.
 */
async function sendTicketReplyEmail({ to, name, ticketNumber, issue, message }) {
  if (!isEmailConfigured()) throw new Error("Email service is not configured");
  const supportInbox = process.env.SUPPORT_INBOX_EMAIL || "support@sanad.qa";
  const poller = await emailClient.beginSend({
    senderAddress,
    content: {
      subject: `Re: ${[ticketNumber, issue || "Your message"].filter(Boolean).join(" ")}`,
      plainText: [
        `Hello ${name || "there"},`,
        "",
        message,
        "",
        "Sanad RSA support",
        ticketNumber ? `Ticket ${ticketNumber}` : null,
      ]
        .filter((line) => line !== null)
        .join("\n"),
    },
    recipients: { to: [{ address: to }] },
    replyTo: [{ address: supportInbox }],
  });
  poller
    .pollUntilDone()
    .catch((err) => console.error("[contact-us] reply email delivery failed:", err.message));
  return true;
}

module.exports = {
  sendPasswordResetEmail,
  sendPasswordResetConfirmationEmail,
  sendWebsiteContactEmail,
  isEmailConfigured,
  sendTicketReplyEmail,
};
