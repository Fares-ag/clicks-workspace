/**
 * Email sender for portal alerts, invitations and password resets.
 *
 * Off until an email sender is chosen and set up. It uses Resend's HTTP API
 * (no extra package) when both of these are set:
 *   RESEND_API_KEY  the sending service's key
 *   MAIL_FROM       the sender, e.g. "Sanad RSA <alerts@clicks.qa>"
 * Without them nothing is sent and the answer says why, so callers can
 * record "not sent" instead of failing. It never throws.
 */

let transport = null; // tests replace the sender with __setTransport

function isMailConfigured() {
  return Boolean(transport || (process.env.RESEND_API_KEY && process.env.MAIL_FROM));
}

async function sendWithResend(message) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: process.env.MAIL_FROM, ...message }),
  });
  if (!res.ok) return { sent: false, reason: `HTTP_${res.status}` };
  const body = await res.json().catch(() => ({}));
  return { sent: true, id: body.id || null };
}

/**
 * @param {{ to: string|string[], subject: string, text: string, html?: string }} mail
 * @returns {Promise<{ sent: boolean, reason?: string, id?: string|null }>}
 */
async function sendMail({ to, subject, text, html } = {}) {
  const list = (Array.isArray(to) ? to : [to]).map((a) => String(a || "").trim()).filter(Boolean);
  if (!list.length) return { sent: false, reason: "NO_ADDRESS" };
  if (!isMailConfigured()) return { sent: false, reason: "NO_SENDER" };
  const message = { to: list, subject: String(subject || "").slice(0, 300), text: String(text || "") };
  if (html) message.html = html;
  try {
    if (transport) return await transport(message);
    return await sendWithResend(message);
  } catch (err) {
    return { sent: false, reason: "NETWORK", error: err && err.message };
  }
}

/** Tests only: replace the sender (a function taking the message), or null to restore. */
function __setTransport(fn) {
  transport = fn || null;
}

module.exports = { sendMail, isMailConfigured, __setTransport };
