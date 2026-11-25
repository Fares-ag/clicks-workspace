const CustomerOnboarding = require("../models/CustomerOnboarding");

/**
 * The customer has taken over an account that staff made for them (signed up
 * in the app with a code, or set a password through "Forgot password").
 * Moves the onboarding record to "signed_in". Never throws: the customer's
 * sign-up must not fail because of the staff-side record.
 */
async function markOnboardingSignedIn(customer, { via = "sign-up" } = {}) {
  try {
    if (!customer?._id) return null;
    const record = await CustomerOnboarding.findOne({ customer_id: customer._id });
    if (!record) return null;
    const now = new Date();
    record.status = "signed_in";
    if (!record.signed_in_at) record.signed_in_at = now;
    record.follow_up_at = null;
    record.customer_name = `${customer.first_name || ""} ${customer.last_name || ""}`.trim();
    record.phone_number = customer.phone_number || record.phone_number;
    record.notes.push({
      kind: "system",
      text:
        via === "password-reset"
          ? "Customer set a password with Forgot password and can now sign in."
          : via === "code-sign-in"
            ? "Customer signed in with a code by text message and took over this account."
            : "Customer signed up in the app and took over this account.",
      at: now,
    });
    await record.save();
    return record;
  } catch (err) {
    console.error("markOnboardingSignedIn failed:", err.message);
    return null;
  }
}

module.exports = { markOnboardingSignedIn };
