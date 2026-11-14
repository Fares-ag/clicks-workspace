# Clicks customer app: device check before submitting

Run this on **one iPhone and one Android phone**, with the exact build that will be uploaded (the AAB from `scripts/build-aab-production.ps1`, the IPA from `scripts/build-ios-production.sh`). Emulators and the web build do not count: push notifications, GPS prompts and the receipt viewer only behave properly on real phones.

Use a test customer account and have someone on the admin site (`https://admin.clicks.qa`) to answer the SOS and assign a technician test account. Tell dispatch before you start, because the SOS is real.

Mark each line Pass or Fail on both phones. Any Fail in sections 1 to 5 stops the submission.

## 1. Install and sign up

| # | Step | Expected |
|---|---|---|
| 1.1 | Install the build and open it for the first time | No notification prompt and no location prompt on the first screen |
| 1.2 | Sign up with a real phone number | The SMS code arrives; the account is created |
| 1.2b | On the code screen, wait for the countdown and tap **Send again** | A new SMS arrives and the app stays on the code screen with the countdown restarted |
| 1.2c | With the phone keyboard set to Arabic numerals, type the phone number and the code | The digits appear and are accepted |
| 1.2d | Sign up with an email that is already registered | The app returns to the email step with its Next button; fixing the email completes sign-up |
| 1.3 | Log out, then log in again | Lands on Home; logout takes under 5 seconds |
| 1.4 | Close the app completely and reopen it | Still signed in; lands on Home |

## 2. Raise an SOS

| # | Step | Expected |
|---|---|---|
| 2.1 | Tap SOS and allow location when asked | The system prompt shows the Clicks location text (Arabic when the phone is in Arabic) |
| 2.2 | Check the confirm-location sheet | The pin is on your real position |
| 2.3 | Send the SOS | The waiting screen appears, then the notification prompt. Allow it. |
| 2.4 | Dispatcher claims the SOS in the admin | The app moves to the in-call screen |
| 2.5 | Repeat 2.1 with location **denied** for the app | The sheet says location is not allowed, offers Open Settings, and you can still place the pin and send |

## 3. Push notifications on a locked phone

Lock the phone before each step. This is the check that matters most.

| # | Step | Expected |
|---|---|---|
| 3.1 | Dispatcher assigns a technician | "Technician assigned" appears on the lock screen with sound |
| 3.2 | Technician marks en route, then arrived | A notification for each; they replace each other, not stack |
| 3.3 | Tap a notification | The app opens on the right screen for that job |
| 3.4 | Force-close the app, then have the technician start the job | The notification still arrives |

If nothing arrives: on Android check that `google-services.json` was in the build; on iPhone check the APNs key in Firebase and the Push Notifications capability on the App ID.

## 4. Job, payment, rating

| # | Step | Expected |
|---|---|---|
| 4.1 | Watch tracking while the technician moves | The marker moves; the ETA changes |
| 4.2 | On the in-progress screen tap Call Dispatch and Call Technician | The dialler opens with the right number each time |
| 4.3 | Technician confirms a **cash** payment and completes the job | The app shows the amount, then paid, without pulling to refresh |
| 4.3b | Repeat on a second job with the technician confirming **Card** (tap to pay on their machine), and a third with **Fawran** | Same result each time: the app shows paid without the customer tapping anything |
| 4.3c | Pay one job through a **payment link**, then have it marked paid | The app shows paid; note here how the link payment was recorded |
| 4.4 | Rate the job | The rating is saved; you return to Home |
| 4.5 | Open Activity, open the job, open the receipt | The receipt shows the right amount and can be opened or shared |
| 4.6 | While in-app card payment is switched off, there is no "Pay now" button anywhere | The payment card says to pay the technician by cash, card machine or Fawran, or with the payment link |

## 5. Interruptions

| # | Step | Expected |
|---|---|---|
| 5.1 | During a live job, force-close the app and reopen it | It returns to the live job screen and greets you by name |
| 5.2 | During a live job, switch to airplane mode for a minute, then back | The screen catches up by itself within about 15 seconds |
| 5.3 | With airplane mode on, open Activity | A translated message and a Retry button, not an error dump |
| 5.4 | With airplane mode on, open Settings, then Privacy Policy | The saved copy of the policy is shown |

## 5b. Things that must never trap the customer

| # | Step | Expected |
|---|---|---|
| 5b.1 | Request a service for **now**, tap Go to Home | Home shows a card for the request |
| 5b.2 | With that request still waiting, send an SOS | A message at the top says a request is waiting, with **View**; View opens the request, where it can be cancelled |
| 5b.3 | Have dispatch complete a job **without recording payment** (the payment-link case), then reopen the app | The app opens on Home with a "Payment due" card and the SOS button still usable; the card opens the payment page, which has a back arrow |
| 5b.4 | Mark that job paid in the admin while the payment page is open | Within about 15 seconds the page closes by itself and the card is gone |
| 5b.5 | Have dispatch put a live job **on hold**, then reopen the app | The app opens on Home with an "on hold" card; the card opens the job with a back arrow |
| 5b.6 | Have the technician add a part while the in-progress screen is open | The amount on the screen changes within about 15 seconds |
| 5b.7 | In any bottom sheet, cause an error (for example, request a service with no car chosen) | The message appears at the top of the screen, above the sheet |

## 6. Arabic

Switch the app to Arabic (Settings, then Language). The app returns to Home; check that Home and Settings are now in Arabic without restarting. Then repeat sections 2 and 4 quickly.

| # | Check | Expected |
|---|---|---|
| 6.1 | SOS, tracking, in-progress and Activity screens | Text and buttons are mirrored; nothing is cut off or overlapping |
| 6.2 | Dates in Activity and the date-range picker, with the **phone itself set to English** | Month names, times and picker texts are Arabic |
| 6.2b | Open Notifications in the Arabic app | Titles and messages are Arabic (the lock-screen text is still English for now) |
| 6.3 | Phone numbers and prices | Still read left to right |

## 7. Account deletion

| # | Step | Expected |
|---|---|---|
| 7.1 | Settings, then Delete account (at the bottom) | One tap reaches the deletion sheet |
| 7.2 | Confirm deletion on a throwaway account | Signed out; logging in again is refused |
| 7.3 | Open `https://admin.clicks.qa/account-deletion/customer` | The page is about the Clicks app, not the technician app |

## 8. Record

Write down for each phone: model, OS version, build number, date, who tested, and the failures. Keep it with the release notes.
