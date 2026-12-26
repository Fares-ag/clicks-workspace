/**
 * Accounts that staff create for an existing customer (onboarding).
 *
 * Such an account has no password its owner knows and, usually, no email yet.
 * The customer takes it over ("claims" it) by going through the app's normal
 * sign-up with a code sent to the phone, or through "Forgot password".
 *
 * The email column is required and unique, so an account without an email
 * carries a placeholder on a domain that can never receive mail; this is the
 * same convention as deleted+<id>@deleted.invalid. Nothing outside the server
 * should ever show it: use publicEmail() when answering a client.
 */

const PLACEHOLDER_DOMAIN = "onboarding.invalid";
const PLACEHOLDER_RE = /^pending\+[0-9a-f]{24}@onboarding\.invalid$/i;

function placeholderEmail(id) {
  return `pending+${String(id)}@${PLACEHOLDER_DOMAIN}`;
}

function isPlaceholderEmail(email) {
  return PLACEHOLDER_RE.test(String(email || ""));
}

/**
 * The stand-in name for an account made with only a phone number: the office
 * sees "Customer 0001" (the last four digits), never a blank.
 */
function standInName(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return { first_name: "Customer", last_name: digits.slice(-4) || "Sanad" };
}

/** The email as a client may see it: "" while it is still a placeholder. */
function publicEmail(email) {
  return isPlaceholderEmail(email) ? "" : email || "";
}

/** Made by staff and not yet taken over by its owner. */
function isUnclaimedStaffAccount(customer) {
  return Boolean(
    customer &&
      customer.account_origin === "staff" &&
      !customer.claimed_at &&
      !customer.deleted_at
  );
}

module.exports = {
  PLACEHOLDER_DOMAIN,
  placeholderEmail,
  isPlaceholderEmail,
  publicEmail,
  isUnclaimedStaffAccount,
  standInName,
};
