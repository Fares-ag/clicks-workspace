# Brief: build admin website pages in the Sanad admin phone app

You are one of several agents building, in parallel, the pages of the admin
website inside the Flutter admin app. Each agent owns a few pages.

## Where

- App (Flutter): `C:\Users\TS\Downloads\clicks-workspace\.claude\worktrees\dispatch-app\clicks-admin`
  (git worktree, branch `feat/admin-dispatch-app`).
- Website to copy (React): `...\dispatch-app\clicks-interface\src`.
  Pages are under `pages/`, their dialogs under `components/`, and the API calls
  (RTK Query, with the exact URLs, query params and bodies) under `store/*Api.js`.
- Server (to check a response shape when the website code is unclear): `...\dispatch-app\clicks-api`.
- Flutter: `C:\Users\TS\flutter\bin\flutter.bat`; dart: `C:\Users\TS\flutter\bin\dart.bat`.

## Goal

Rebuild each page you own so a person on a phone can do on it what they can do
on the website page: the same data, filters, search, actions, dialogs and
rules, in the same words. Leave nothing out silently; if something truly
cannot work on the phone, say so on the screen in one plain line and list it
in your report.

**It must be fast.** Lists: use `AdminListScreen` (paged, search, filter chips,
live reload); it already shows the last-seen page at once and refreshes in place.
Detail pages: load with `DioHelper.getWithMemory(url:, onData:)`, which calls
`onData` at once with what this session last saw, then with the fresh answer.
Spinners only when there is nothing to show yet. Never load the same thing twice
on one screen; load independent sections in parallel (`Future.wait`), not one after
another. Keep `build` light (no parsing or sorting large lists in `build`).

## Files you may touch

- ONLY files inside your own feature folders (listed in your task), which
  already hold placeholder files with the exact class names and constructors the
  router uses. Replace the placeholders; keep those class names and constructor
  parameters. Add more files in your folders freely (widgets, `*_api.dart`
  with your endpoint constants, helpers).
- You may add a test file `test/<your_folder>_test.dart` for pure logic.
- Do NOT edit anything else: not `lib/core/**`, not the router, menu, `pubspec.yaml`,
  `end_points.dart`, other features, the website or the server. Other agents are
  editing in parallel. If you truly need a change in shared code, do not make
  it: write it in your report.

## Already done for you

- Routes (all paths as on the website), the menu, role rules (same as the
  website's `adminRoles.js`; a refused page shows a message), the back-button
  guard on form pages (`/onboarding/new`, `/businesses/new`).
- Pages open inside `AdminShell`, which draws the top bar with the page title and
  a back arrow on sub-pages. So: list pages start with their content (no big
  title); detail pages use `AdminDetailHeader(showBack: false, title: ...)`.
  The two form pages (`/onboarding/new`, `/businesses/new`) have no top bar:
  use `AdminDetailHeader(title: ...)` with its own back arrow, and a
  Cancel button that calls `Navigator.of(context).maybePop()` (that asks before
  leaving). After a successful save, use `Navigator.pop` / `pushReplacementNamed`.
- Packages available: dio (via `DioHelper`), flutter_bloc, intl, url_launcher,
  flutter_svg, google_maps_flutter (no Maps key in test builds: show a list or
  drawn fallback when the map cannot load, like `features/live_map`),
  **fl_chart** (charts), **file_picker** (photos and documents for uploads; send with
  dio `FormData`/`MultipartFile` through `DioHelper.postData(data: formData)`).
  No new packages.

## Shared pieces to use (read them first)

- `lib/core/api/dio_helper.dart`: `getData`, `postData`, `putData`, `patchData`,
  `deleteData`, `getBytes`, `isOk(res)`, `errorMessage(res)`, `getWithMemory`.
  Base URL already ends in `/api`; endpoints are paths like `/technicians`.
  Network failures come back as status 0, never throw.
- `lib/core/components/admin_list_screen.dart` (`AdminListScreen`: endpoint,
  `cardBuilder`, `filterOptions`, `filterKey`, `initialFilter`, `extraQuery`,
  `searchHint`, `headerActions`, `topics`, `limit`). It reads lists from keys
  like `data`, `items`, `technicians`... (see `paginated_list_repository.dart`);
  if your endpoint uses another key or shape, build your own list with the same
  speed rules rather than editing the shared file.
- `lib/core/components/dispatch_ui.dart`: `DispatchCard`, `InfoLine`, `CardActions`,
  `SmallAction`, `showToast`, `reportResult`, `confirmAction`, `askText`,
  `callNumber`, `openWhatsApp`, `openMaps`.
- `admin_card.dart`, `admin_info_list.dart` (`AdminInfoList` / `AdminInfoItem`),
  `admin_detail_header.dart`, `admin_page_content.dart`, `admin_page_scaffold.dart`
  (`AdminFormSection`, `AdminFormActions`, `AdminLabeledField`), `status_pill.dart`,
  `primary_button.dart`, `filter_chip_bar.dart`, `admin_empty_state.dart`.
- `lib/core/forms/form_fields.dart` (`PhoneInputField`, `DateTimePickerField`,
  `AdminDropdown`) and `dispatch_fields.dart` (`VehiclePicker`, `TechnicianPicker`, ...).
- `lib/core/helper/qatar_date.dart` (`QatarDate.formatShort`, `formatDateTime`,
  `formatDay`: use these for every date; the business runs on Qatar time).
- `lib/core/theme/` (`AppColors`, `AdminTypography`, `AppSpacing`, `AppRadii`).
- `lib/core/auth/admin_roles.dart` (`AdminRoles.currentRole()`, `isFullAdmin`) for
  buttons the website shows only to some roles.
- Good examples of finished pages: `lib/features/jobs/*`, `lib/features/leads/*`,
  `lib/features/service_requests/*`.

## Look and words

- The admin's light look in Sanad red `#981F1F` (`AppColors.primary`), white cards
  on a light grey page, like the existing screens. Phone first: one column, cards
  instead of wide tables, actions as `SmallAction` buttons or a bottom sheet;
  everything reachable with a thumb; no horizontal scrolling of whole pages.
- Use the website's labels for fields, statuses and buttons so staff recognise them.
  Your own words (empty states, errors, hints): short, plain English, no jargon.
- Money: `QAR 1,234.50` style, as the website shows it.

## Testing

- `flutter.bat analyze lib/features/<your folders>` must show **no issues** (errors,
  warnings and infos). Run `dart.bat format` only on your own files.
- Do NOT run `flutter pub get`, `flutter build`, `flutter run`, or anything on the
  emulator/adb: other agents share this folder and the lead tests on the emulator.
- A local test server is running. Admin API: `http://localhost:5199/api`.
  Do NOT sign in with POST /api/auth/login (its rate limit trips with several
  agents). Get a token from `http://localhost:5194/token?as=super` (Super Admin;
  `as=disp1` = Job Dispatcher); the reply is pretty-printed JSON, read its
  `token` field with node, and send it as `Authorization: Bearer ...`. Use it with curl to see
  real response shapes. GETs freely; write only to records you created yourself.
  The local data is thin: many lists may be empty. That is fine; code from the
  website and the server when there is no data.
- NEVER call production or any non-localhost URL. Do not print secrets.
- No git commits, pushes or deploys.

## Report (your final message)

1. Files written.
2. For each page: what it does, and anything from the website you left out or
   could not do, and why.
3. Shared-code changes you needed but did not make.
4. What you checked (analyze result, which endpoints you tried locally).
Keep it short.
