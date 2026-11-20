# Sanad RSA customer app: answers for the store privacy forms

What to enter in Google Play's **Data safety** form and Apple's **App Privacy** section for the Sanad RSA customer app (Android `com.roya.clicks_user`, iOS `com.roya.clicksUser`), version 1.2.0.

The answers come from what the app's code sends. They match `ios/Runner/PrivacyInfo.xcprivacy` and the privacy policy at `https://admin.clicks.qa/privacy-policy.html`. If the app starts collecting something new, change all three together.

These answers assume the first listing has **no card payment inside the app**. Customers pay the technician in cash, by card on the technician's machine (tap to pay), by Fawran transfer, or through a payment link we send them. None of those pass card or bank details through the app, so the app collects no payment details. When card payment inside the app is switched on, read "When in-app card payment goes live" at the end.

## Links both stores ask for

| Field | Value |
|---|---|
| Privacy policy URL | `https://admin.clicks.qa/privacy-policy.html` |
| Account deletion URL | `https://admin.clicks.qa/account-deletion/customer` |
| Support email | `support@sanad.qa` |

Use the `.html` policy address, not `/privacy-policy`.

## What the app collects

| Data | Why | Required? | Linked to the customer? |
|---|---|---|---|
| Phone number | Account, one-time code, calls from dispatch and the technician | Yes | Yes |
| Name | Shown to dispatch and the technician, printed on receipts | Yes | Yes |
| Email address | Account and receipts | Yes | Yes |
| Precise location, only while the app is open | Send a technician to the customer, show the technician on the map | No: the customer can place a pin instead | Yes |
| Vehicle details (make, model, year, plate) | So the technician finds the right car | No | Yes |
| Requests, jobs, amounts paid, receipts | Service history and accounting | Yes | Yes |
| Support messages and ratings | Customer support | No | Yes |
| Push notification ID of the phone | Notify the customer about their request | Yes | Yes |
| Account ID | Sign-in | Yes | Yes |
| Crash logs and diagnostics (Sentry) | Find and fix faults | Yes | No: phone numbers and tokens are scrubbed before sending |

What the app does **not** collect: contacts, photos, camera, microphone, health data, browsing history, advertising ID, background location. It shows no ads and does no cross-app tracking.

## Google Play: Data safety

**Overview questions**

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | Yes |
| Is all of the user data collected by your app encrypted in transit? | Yes |
| Do you provide a way for users to request that their data is deleted? | Yes. Enter the account deletion URL above. |

**Data types.** Tick only these. For every one: **Collected: yes. Shared: no.** Processed ephemerally: no.

| Play category | Data type | Required or optional | Purposes to tick |
|---|---|---|---|
| Location | Precise location | Optional | App functionality |
| Personal info | Name | Required | App functionality, Account management |
| Personal info | Email address | Required | App functionality, Account management |
| Personal info | Phone number | Required | App functionality, Account management |
| Personal info | User IDs | Required | App functionality, Account management |
| Personal info | Other info (vehicle details) | Optional | App functionality |
| Financial info | Purchase history | Required | App functionality |
| App activity | Other user-generated content (support messages, ratings) | Optional | App functionality |
| App info and performance | Crash logs | Required | Analytics |
| App info and performance | Diagnostics | Required | Analytics |
| Device or other IDs | Device or other IDs (push notification ID) | Required | App functionality |

Do not tick Approximate location, Financial info > User payment info, Messages, Photos and videos, Contacts, or anything under Health, Web browsing, Calendar, Audio or Files.

Why "Shared: no": the technician and dispatch staff see the customer's name, phone, vehicle and location, but they work for the service. Google's form does not count a transfer to a service provider acting for you, or one the user asked for, as sharing.

**Other Play declarations**

| Declaration | Answer |
|---|---|
| Location permission | Foreground only. The app does not request background location. |
| Ads | No ads. |
| Target audience | 18 and over. Not designed for children. |
| News app, health app, financial features, government app | No to each. |
| Account creation | Yes, with phone number and password. Deletion is available in the app and at the deletion URL. |

## Apple: App Privacy

**Tracking:** No. The app does not track users.

For every data type below: **Used to track you: no.** Purpose: **App Functionality** only.

| Apple data type | Collected | Linked to the user |
|---|---|---|
| Contact Info > Name | Yes | Yes |
| Contact Info > Email Address | Yes | Yes |
| Contact Info > Phone Number | Yes | Yes |
| Location > Precise Location | Yes | Yes |
| Identifiers > User ID | Yes | Yes |
| Identifiers > Device ID (push notification ID) | Yes | Yes |
| Purchases > Purchase History | Yes | Yes |
| User Content > Customer Support | Yes | Yes |
| User Content > Other User Content (vehicle details, ratings) | Yes | Yes |
| Diagnostics > Crash Data | Yes | No |

Do not tick Coarse Location, Payment Info, Contacts, Photos or Videos, Health, Browsing History, Search History, Usage Data or Advertising Data.

**Other App Store Connect answers**

| Field | Answer |
|---|---|
| Export compliance (encryption) | The app uses only standard HTTPS. `ITSAppUsesNonExemptEncryption` is set to false in the app, so no documents are needed. |
| Age rating | Answer "None" to every content question. The result is 4+. |
| Sign-in required | Yes. Give App Review a demo account (below). |
| Account deletion | In the app: Settings, then Delete account. |

## App Review demo account

Apple and Google both need a login that works without a real SMS. Create one customer account on production for review only and put its phone number and password in the review notes. Do not reuse the QA demo account: its password has been in the repository's documents.

Write in the review notes: "Sanad RSA: roadside help and booked car care in Qatar. To see the full flow, sign in with the demo account and tap SOS. This raises a real request that our dispatch team answers, so please cancel it when done. Location outside Qatar is refused by design; place the pin in Doha."

## Listing text and screenshots

The listing may say that customers can pay by cash, card, Fawran or payment link, because all four are real. Do not show or promise card payment inside the app, or membership, while those are switched off.

## When in-app card payment goes live

- Play: card numbers are typed into the payment provider's page, not the app, so User payment info stays unticked. Recheck this if the app ever shows its own card form.
- Apple: same reasoning; Payment Info stays unticked.
- The policy already says the payment provider handles card details.
- When Apple Pay is added, add nothing to these forms; add the Apple Pay capability and merchant ID.

## Before each release

1. Compare this file with the forms in both consoles.
2. On a Mac, archive the app and read Xcode's privacy report. It lists what the third-party SDKs (Firebase, Sentry, Google Maps) declare. If it shows a data type missing from the table above, add it here and in the consoles.
3. If the privacy policy page changed, run `node scripts/sync-privacy-policy.js` so the copy inside the app matches.
