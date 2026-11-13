# Apple Pay in the customer app (iOS), through SkipCash

Apple Pay is built and **off by default**. Nothing changes for customers until the steps in "Turning it on" are done. It has **not been run on a real iPhone or against SkipCash's servers yet**: the server side is covered by tests against a fake SkipCash, and the app side by unit tests.

## How it works

1. On an iPhone, the job payment screens (job in progress, payment hold) show an Apple Pay button above "Pay now". It appears only when the server has Apple Pay on and the customer has a usable card in Wallet.
2. The customer authorises in the Apple Pay sheet. The app gets a payment token and sends it to our API: `POST /api/jobs/:id/skipcash/apple-pay` with `{ "token": "<token>" }`. The amount is never sent; the server prices the job.
3. The API finds or creates the job's **one** live SkipCash payment (the same one the card page uses, so card and Apple Pay cannot both be paid), then calls SkipCash: `POST /api/v1/payments/apple/{id}/pay-mc` with `{ "token": { "paymentData": <token> }, "ip": <customer ip> }`.
4. The API then looks the payment up at SkipCash and settles it through the same path as a webhook. The answer to step 3 alone never marks a job paid.
5. Responses to the app:
   - `200 { paid: true }`: confirmed.
   - `202 { processing: true }`: sent but not confirmed yet. The app polls for up to 15 s, and the webhook and reconciler settle it regardless.
   - `402 APPLE_PAY_DECLINED`: SkipCash refused it.
   - `503 APPLE_PAY_DISABLED`: switched off; the app hides the button.

The job is recorded as paid by `card`, with an `apple_pay` event on its payment attempt. Refunds, receipts and the payment ledger work as for any card payment.

## Turning it on

Do these in order.

1. **Card payments must be on.** Apple Pay depends on SkipCash being enabled (`SKIPCASH_*` keys set; production currently has them off).
2. **Ask SkipCash** (their Apple Pay setup page is missing, so none of this is documented):
   - Is Apple Pay enabled on our merchant account?
   - Do we create the Apple Merchant ID and upload a Payment Processing Certificate from their CSR, or do we use a Merchant ID of theirs?
   - Does `pay-mc` need an Authorization header? (Their samples send none, and so do we.)
   - What does `pay-mc` return, and is it safe to call twice for the same payment?
   - Is there a sandbox for `pay-mc`, and how do we test Apple Pay there?
3. **Apple Developer account** (team `TVSQU4RKRZ`):
   - Create the Merchant ID. The code assumes `merchant.com.roya.clicksUser`; if you use another, change it in `clicks-user/ios/Runner/Runner.entitlements`.
   - Enable Apple Pay on the App ID `com.roya.clicksUser` and tick that Merchant ID.
   - Create the Payment Processing Certificate as SkipCash instructs.
   - Regenerate the provisioning profiles (automatic signing does this in Xcode).
4. **Tech API env** (Railway):
   - `APPLE_PAY_ENABLED=true`
   - `APPLE_PAY_MERCHANT_ID=merchant.com.roya.clicksUser` (must match the entitlement)
   - `APPLE_PAY_MERCHANT_NAME=Clicks` (optional; shown on the payment sheet)
   - `SKIPCASH_APPLE_PAY_PATH` only if SkipCash gives a different path.
5. **Ship an iOS build** that contains this change. The button stays hidden until step 4 is done, so the build can go out first.

**Warning:** the iOS project now declares the Apple Pay entitlement. Until the Merchant ID exists and is enabled on the App ID (step 3), **the iOS build will fail to sign**. If you need an iOS build before then, hold back the commit "iOS: Apple Pay entitlement".

## Test plan (real iPhone, sandbox first)

1. Add a sandbox test card to Wallet on a device signed in with an Apple sandbox tester account.
2. Pay an in-progress job with Apple Pay: job becomes paid, receipt issued, payment ledger shows one attempt with an `apple_pay` event.
3. Open the card page, go back, pay with Apple Pay: still one payment at SkipCash.
4. Decline (a failing test card): the app shows the error and the job stays unpaid.
5. Turn on airplane mode right after authorising: the job is settled by the webhook or the next status check, and is never charged twice.
6. Refund the Apple Pay payment from the admin Refunds page.
7. `APPLE_PAY_ENABLED=false`: the button disappears after the next app start.

## Known limits

- **The sheet shows "Done" before the charge.** The `pay` plugin closes the Apple Pay sheet as successful as soon as the customer authorises. If SkipCash then declines, the app shows the error on the payment screen.
- **Jobs only.** Membership checkout still uses the card page.
- **iOS only.** SkipCash documents no Google Pay integration; the `pay` plugin also brings Google Pay's Android library, which is unused.
- **Not offered on the SkipCash card page inside the app.** Whether their hosted page shows Apple Pay in an in-app browser is not documented.

## Where the code is

- API: `clicks-shared/utils/skipcash.js` (`getApplePayConfig`), `clicks-shared/services/skipcashClient.js` (`processApplePay`), `clicks-customer-tech-api/src/controllers/skipcashController.js` (`payWithApplePay`, `openJobCheckout`), tests in `tests/integration/apple-pay.integration.test.js`.
- App: `clicks-user/lib/features/home/apple_pay.dart`, `lib/core/config/apple_pay_setup.dart`, the two payment screens, tests in `test/apple_pay_test.dart`.
- SkipCash docs: https://dev.skipcash.app/doc/apple-pay-sdk/back-end/
