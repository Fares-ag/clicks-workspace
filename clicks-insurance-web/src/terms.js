// The portal's words for each kind of account. An insurer and a car
// dealership use the same portal; a dealership reads its own words (an
// invoice, not a policy; an owner, not a policyholder). The kind comes from
// /me once signed in, and from the address before sign-in: dealers.clicks.qa
// (or any address with "dealer" in it) shows the dealership words.
//
// Visible text stays plain English here; Arabic is added later.

const WORDS = {
  insurer: {
    tag: "Insurance",
    portalName: "The insurance portal of Sanad RSA",
    signInHeading: "Roadside cover for your policyholders, tracked live.",
    signInSub: "For insurers' claims and assistance teams.",
    signInAccounts: "Accounts are created by Sanad RSA for each insurer's staff.",
    signInPoints: [
      "Open a case for any covered car in under a minute.",
      "Watch the technician on the map until they arrive.",
      "See response times and your monthly statement.",
    ],
    policy: "Policy",
    policyNumber: "Policy number",
    holder: "Policyholder",
    holderAndCar: "Policyholder and car",
    claim: "Claim",
    claimNumber: "Claim number",
    yourClaim: "Your claim",
    yourClaimNumber: "Your claim number",
    coveredCars: "Covered cars",
    claimsTeam: "Claims team",
    accountOwner: "Account owner",
    paidByCover: "This visit is paid for by the policy. The driver pays only for parts, such as a new battery.",
    coverIdle: "Type the plate and check the cover. What the policy pays for is shown here.",
    notOnList: "Check the plate, or add the car under Covered cars first.",
    searchHint: "You can also search by policy number or the driver's phone.",
    carsSearch: "Search plate, policy or name",
    casesSearch: "Case, plate, claim, policy or name",
    uploadTitle: "Upload a list of covered cars",
    carsEmpty: "Upload your list of covered cars, or add one car.",
  },
  dealer: {
    tag: "Dealerships",
    portalName: "The dealership portal of Sanad RSA",
    signInHeading: "Roadside cover for the cars you sell, from the day of handover.",
    signInSub: "For dealerships' sales, after-sales and head office teams.",
    signInAccounts: "Accounts are created by Sanad RSA for each dealership's staff.",
    signInPoints: [
      "Enrol a car at handover, even before it has a plate.",
      "Tow broken-down cars to your own service centre.",
      "See workshop visits our technicians advise, and your monthly statement.",
    ],
    policy: "Invoice",
    policyNumber: "Invoice number",
    holder: "Owner",
    holderAndCar: "Owner and car",
    claim: "Job card",
    claimNumber: "Job card number",
    yourClaim: "Job card",
    yourClaimNumber: "Job card number",
    coveredCars: "Cars sold",
    claimsTeam: "After-sales",
    accountOwner: "Head office",
    paidByCover:
      "This visit is paid for by the dealership's roadside cover. The owner pays only for parts, such as a new battery.",
    coverIdle: "Type the plate, the VIN or the owner's phone and check the cover. What the cover pays for is shown here.",
    notOnList: "Check the plate or the VIN, or enrol the car first.",
    searchHint: "You can also search by the VIN (all of it or its last 6 characters), the invoice number or the owner's phone.",
    carsSearch: "Search plate, VIN, invoice or name",
    casesSearch: "Case, plate, job card, invoice or name",
    uploadTitle: "Upload a list of cars sold",
    carsEmpty: "Enrol a car at handover, upload your list of cars sold, or add one car.",
  },
};

const ROLE = {
  owner: { insurer: "Account owner", dealer: "Head office" },
  staff: { insurer: "Claims team", dealer: "After-sales" },
  sales: { insurer: "Sales", dealer: "Sales" },
  viewer: { insurer: "Viewer", dealer: "Viewer" },
};

/** The kind the address says, before anyone has signed in. */
export function kindFromHost(host = typeof window !== "undefined" ? window.location.hostname : "") {
  return /dealer/i.test(String(host || "")) ? "dealer" : "insurer";
}

let current = kindFromHost();

/** Called by App with the signed-in account's kind (or null when signed out). */
export function setKind(kind) {
  current = kind === "dealer" ? "dealer" : kind === "insurer" ? "insurer" : kindFromHost();
}

export function kindNow() {
  return current;
}

export function isDealer() {
  return current === "dealer";
}

/** The word for `key` in the current kind's words. */
export function t(key) {
  const words = WORDS[current] || WORDS.insurer;
  return key in words ? words[key] : WORDS.insurer[key] ?? key;
}

/** "Head office" for a dealership's owner, "Account owner" for an insurer's. */
export function roleName(role) {
  const labels = ROLE[role] || ROLE.staff;
  return labels[current] || labels.insurer;
}

/** For components: the words of the current kind. */
export function useTerms() {
  return { t, kind: current, dealer: current === "dealer", roleName };
}
