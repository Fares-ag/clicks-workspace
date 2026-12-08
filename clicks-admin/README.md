# Sanad Admin (phone app)

The admin website (`clicks-interface`) on an Android phone: every page of the
website's menu, the same data, filters, actions and role rules, in the admin's
light look with Sanad red `#981F1F`. Application ID `com.roya.clicks_admin`,
shown on the phone as **Sanad Admin**.

It talks to the same servers as the website:

- **REST:** `https://admin-api.clicks.qa/api` (`API_BASE_URL`, like `VITE_API_BASE_URL`)
- **Live updates:** Socket.IO `/admin` on `https://tech-api.clicks.qa` (`SOCKET_URL`)
- **Push (FCM):** SOS and booking alerts while the app is closed. Needs
  `android/app/google-services.json` (see [BUILD.md](BUILD.md)); without it the
  app builds and works, only push is off.

## Pages

Menu groups as on the website (each role sees only what the website shows it):

| Group | Pages |
|---|---|
| Home | Dashboard |
| Dispatch | SOS Inbox, Service Requests, Job Management (+ job details, new job, edit job), Leads (+ add, edit, convert), Live Map |
| Customers | Clients, Customer Onboarding, Support Tickets |
| Team | Technician Management (+ add, edit, approve), Vehicle Management (+ Vehicle Makes, Vehicle Models), Technician Logs |
| Partners | Business Management, Partner Management |
| Finance | Finance, Money Requests, Refunds, Payment Ledger, Finance Users, Membership Packages, Customer Memberships |
| Reports | Heat Map, Data Analysis, Performance |
| Setup | Admin Management, App Settings, Source Configurator, Failed Events |

Page-by-page notes and the few differences from the website: [PARITY.md](PARITY.md).

## Speed

- Lists show the last page seen at once and refresh in place; detail pages
  show what this session last saw while the fresh copy loads
  (`DioHelper.getWithMemory`).
- Independent sections load in parallel; live socket events refresh only the
  record that changed.

## Run and build

```powershell
cd clicks-admin
flutter pub get
# against a local server (emulator):
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5199 --dart-define=SOCKET_URL=http://10.0.2.2:5198
# production release:
flutter build apk --release --dart-define=ENV=production
```

Signing, Firebase and store details: [BUILD.md](BUILD.md), [PLAY_STORE.md](PLAY_STORE.md).

## Code layout

```
lib/
├── core/       api (DioHelper, endpoints), auth + role rules, routing, socket,
│               push, theme, shared widgets (lists, cards, forms)
├── features/   one folder per website page group (jobs, sos, leads, finance,
│               technicians, data_analysis, heat_map, ...)
└── main.dart
test/           logic and phone-size widget tests (flutter test)
```
