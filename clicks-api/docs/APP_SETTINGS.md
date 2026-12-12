# App Settings: phone countries and service areas

Two settings a full admin controls in the web admin under **App Settings**, without a deploy or an app release. Both default to how the product worked before: Qatar only.

## Customer phone numbers

Which countries' phone numbers customers can sign up with and receive verification codes on.

- Choices: **Qatar only**, **Selected countries**, or **All countries**.
- Existing customers can always sign in, whatever the setting.
- The customer app shows a country picker on the login, sign-up and forgot-password screens, listing exactly the allowed countries. With Qatar only, the code is shown and there is nothing to pick.
- Prefer a selected list. "All countries" lets any international number request SMS codes, which raises SMS cost and the risk of fake sign-ups from premium-rate numbers. The existing limits still apply (3 codes an hour and 10 a day per number).
- **Before allowing a country, check that the SMS provider (SMSala) delivers to it**, and send yourself a test code. The app cannot tell you if the provider drops the message.

## Service areas

Where customers can request SOS and book services. A request from outside every area is refused (`OUTSIDE_COVERAGE`).

- Each area is a rectangle (north, south, west, east) with two switches: **SOS** and **Services**. A point inside an area whose switch is off gets "not available in this area yet" (`SERVICE_NOT_AVAILABLE_IN_AREA`).
- Presets exist for Qatar, Saudi Arabia, the UAE, Bahrain, Kuwait and Oman. They are rough country rectangles that reach past the border; tighten them to the cities you serve. New areas are added switched off.
- Removing every area resets to Qatar. To stop SOS somewhere, switch it off for that area.
- A dispatcher's job location (pin or map link) is accepted anywhere inside a configured area.
- **SOS from anywhere for chosen customers:** the tech API variable `SOS_ANYWHERE_PHONES` (numbers separated by commas, e.g. `+97455512345,+97466612345`; an 8-digit number is read as Qatar) lists customers whose SOS is taken wherever they are: outside every area or zone, in an area with SOS switched off, or in a country that is not open. Their SOS goes to the country they last used (else Qatar), so that country's dispatch gets it, with the real pin. The SOS on/off switch (`LAUNCH_PUBLIC_SOS`) still applies to them. It is a server variable, not an App Settings field, so the numbers never go into the public repository. Code: `clicks-shared/utils/sosAnywhere.js`.

## How fast changes apply

- The APIs cache these settings for 15 seconds.
- The customer app reads them when it starts, so a customer already on the login screen sees a new country after reopening the app.

## Env fallbacks

- `OTP_ALLOWED_PREFIXES` (comma-separated, `+` alone means all) is used only when the admin has not set phone countries. Default `+974`.
- There is no env setting for service areas; the default is Qatar.

## Launching in another country: what this does not do

Adding an area and a phone country lets customers there sign up and raise SOS. These are still Qatar-specific and need their own work first:

- **Dispatch and technicians** for the new area. An SOS there reaches the same dispatch inbox as Qatar.
- **Currency and payments**: prices are in QAR and SkipCash is a Qatar gateway.
- **Support and on-call numbers** are one pair for all areas.
- **Time zone**: scheduling and membership dates assume Qatar time (UTC+3).
- **Country names** in the picker are in English only.

## Where the code is

- `clicks-shared/services/opsSettings.js` (settings and validation), `clicks-shared/utils/serviceAreas.js` (coverage check), `clicks-shared/utils/countries.js` (dial codes and presets), `clicks-shared/utils/phone.js` (`phoneAllowedByPolicy`).
- Admin API: `GET/PUT /api/ops-settings`, `GET /api/ops-settings/meta`. Web page: `clicks-interface/src/pages/AppSettings/`.
- Customer app: `lib/core/helper/phone_number.dart`, `lib/core/components/phone_number_field.dart`.
- Tests: `tests/integration/intl-phones-service-areas.integration.test.js`.

## Service bookings

One more ops setting, `service_booking`, edited in the "Service bookings" card of App Settings:

- **Services**: each of the ten bookable services can be switched off, or made bookable for a chosen time only (no "now"). The list itself is `clicks-shared/constants/bookableServices.js`; a service name that is not on it is refused with `SERVICE_NOT_AVAILABLE`. Adding a service still needs a release of the app (its photo, wording and job type).
- **Bookings per time** (`slot_capacity`, default 0 = no limit): how many open bookings one half-hour time takes. A full time is refused with `SLOT_FULL`, and the app greys it out (`GET /api/service-requests/slots?date=YYYY-MM-DD`). Two bookings arriving in the same instant can both pass; it is a planning aid, not a lock.
- **Alert staff after** (`unanswered_minutes`, default 10, 0 = never): a booking still without a job is raised to the admins again, once, through the same alert as a new service request.
- **Remind the customer** (`reminder_minutes`, default 60, 0 = off): one notification before a scheduled booking. A booking made inside the reminder window gets none.

The reminder and the alert are sent by a sweeper in the customer/technician API (`clicks-shared/services/serviceBookingSweeper.js`), every minute on one instance (ops lease `bookings:sweep`). `BOOKING_SWEEP_DISABLED=true` switches it off. Bookings older than 12 hours are never chased, so a first deploy does not alert for requests that were already waiting.

Defaults: every service on; Full Service and Car Tinting by booked time only. Older builds of the app still offer "now" for those two and are refused with `SERVICE_SCHEDULE_ONLY`; tick "Can be asked for now" for them if that matters before customers update.

A booking also carries the address the app showed (`location_label`) and a customer note.

**Photos on a booking are off** (decision, 19 Nov 2026) until `BOOKING_PHOTOS_ENABLED=true` is set on the customer/technician API. While off, the app does not offer "Add a photo" (`service_booking.photos` in the public config is false) and the upload route answers `PHOTOS_DISABLED`. The reason: production has no blob storage configured, so photos would be kept inside the database and anything larger than about 450 KB refused. Set up the storage that technician documents use (`AZURE_STORAGE_ACCOUNT_NAME`, `AZURE_STORAGE_ACCOUNT_KEY`, `AZURE_BLOB_CONTAINER`) first, then switch photos on; a booking then takes up to four. Customers can move a booking (`POST /api/service-requests/:id/reschedule`) until a job exists; staff can decline one (`POST /api/service-requests/:id/decline` on the admin API), which tells the customer.

Code: `clicks-shared/services/serviceBooking.js` (rules and slots), `serviceBookingSweeper.js`, the two `serviceRequestController.js` files. Tests: `tests/integration/service-booking-upgrade.integration.test.js`.
