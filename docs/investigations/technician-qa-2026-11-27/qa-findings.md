# Technician QA 2026-11-27: working notes (not the report)

Branch feat/technician-job-reveal, tip 96c1ff8 (no map before en route). Emulator rig: scratchpad/tech/tech-stack4.js
(main folder clicks-api, in-memory DB, :5098, control :5094), scratchpad/phone/emu/e.sh, debug APK API 10.0.2.2:5098.
Server part LIVE since 27 Nov 19:28 (head-office session deployed: tech API 24fbef51, rollback 6853446d; admin API 7732c323, rollback 94a71876).

## Emulator run findings
- E1 minor: alert banner says "ETA Not available" for a few seconds, then "ETA 9 min". The socket event `newJobAssigned` has `location` text but no coordinates; ETA from the address text is cached per job for 3 min and not redone when the pin arrives (job_eta.dart cache keyed by job id; job_eta_line reloads only when minutes == null).
- E2 older: en route, map does not zoom out to show the customer (camera stays on the technician). `_fetchRoute` returns after `_fetchRouteDirect` without `_fitBounds` when the server maps proxy answers 404/503. To recheck with different longitudes.
- E3 older: bottomPad clamp(140, 280) is lower than the en-route sheet (38% of height): the "centre on me" round button sits behind the sheet, and the map's bottom padding is too small.
- E4 older: Location card shows "25.2854, 51.531" (the pin) when the job also has an address text: `jobLocation` prefers coordinates.
- OK: no map / no address / no price before Start En Route on job screen, sheet, Activity list, Activity details. Start En Route keeps the app in front, own map with route.

## Server review (agent) : no blocker
- M1 older, widened today: REST step handlers (updateJobStatus, markArrived, startJob, resumeHeldJob, signature, details, hold request) do findById -> check -> save() with no status guard; a concurrent cancel/reassign is overwritten (cancelled job comes back as "arrived"). Socket handlers use conditional updates; REST does not. JC:345-352, 773-790, 839-896, 1967-1990.
- M2: "one busy job" only checked in resumeHeldJob; accept (TC:725-751), create (TC:1611), admin resume have no check. Existing tests assert multiple in-progress jobs allowed -> owner decision.
- M3 today: activity event "job.resumed" not in clicks-shared/constants/technicianActivityEvents.js -> silently dropped. JC:2004-2013.
- M4 older: price 0 -> complete with payment "waived", no approval; price change does not clear the customer's signature.
- m1 today: junk positions stored (0,0, "", booleans); out-of-range returns null instead of falling back; strict parser exists: parseCoordinatePair in clicks-shared/utils/technicianLocationWrite.js:52-60.
- m2 today: throw in applyTechnicianPresence after resume saved -> 500 though resumed; retry gets JOB_NOT_ON_HOLD.
- m3 older: steps not idempotent (repeat after lost response -> 400).
- m5 older: malformed job id -> 500 with mongoose message.
- m6 older: SESSION_JOB_SELECT lacks status_before_hold, on_hold_at, scheduled_return_at, garage; lists non-fields.
- m7 older: repairs unbounded price/quantity. m8: fully refunded counts as paid.
- Where place/price still travel before en route: session, active, job by id, activity-detail, total, lists, socket newJobAssigned, push data block (location, price, customer_name), hold/resume responses. Push body = free-text issue.

## App reviews (agents): pending

## More emulator findings
- OK: GPS arrival fired ~45 m from the pin (not at 510 m); price showed only after arrival; Start Job recorded started_location; hold request -> office approve -> On hold screen with Resume Job -> resume -> in_progress; price change 150 -> 180 saved.
- E2/E5: camera never refits when the server maps proxy answers 503 (fallback path); on prod the normal path refits after each route refresh. Fix: fit after _fetchRouteDirect.
- E6 older: office approves/rejects a hold -> technician app only learns at the 45 s session poll; no socket event, no push to the technician (admin approveHoldRequestJob notifies the customer only).
- Confirmed M3 on the rig: no job.resumed activity row.

## App job-flow review (agent)
- B1 BLOCKER: own-created job hidden like an office job: session select (tech jobController.js:83-84 SESSION_JOB_SELECT) lacks created_by_technician; isOwnCreated home_cubit.dart:728-742. Knock-ons: GPS arrival runs for own jobs, Start Job 200 m gate, flicker after replies with the full job, Activity details shows what the job screen hides.
- J2 major new: GPS arrival retries without end on failure (home_cubit.dart:1324-1329, 1960-2011): no back-off, screen flips, red message each ~8 s.
- J3 major: optimistic status: place shows while Start En Route request is out (home_cubit.dart:1230, 1973-1976); same for price on I've Arrived (:1254). Navigate usable during the wait.
- J4 minor new: ETA worked out once per widget life (job_eta_line.dart:52-57); re-asks on every rebuild when no answer.
- J5: held job cannot be opened from Activity (_canContinue leaves out on_hold, activity_details_screen.dart:62-64); card says "On hold — contact dispatch" (activity_job_card.dart:149-153).
- J6: resumeHeldJob does not bump _sessionRequestToken (home_cubit.dart:1611-1642) -> stale refresh can put it back On hold.
- J7: GPS arrival: fixes over 50 m dropped before the check (:2244, location_tracking.dart:12) so 60 m limit never applies; speed 0 when unknown counts as stopped (:1318); heartbeat re-feeds last-known fix (:2207-2209), no age check.
- J8: job action result written onto whatever activeJob is by then (:1232, 1256, 1991, 1999); focusJob :645 no in-flight guard.
- J9 older: incoming banner swaps jobs under Accept (:388-391).
- J10: repair lines in Activity details show prices before arrival (activity_details_screen.dart:271-276, 535-553), e.g. inspection fee line.
- J11 older: accepting from Activity details while busy moves focus to the new job (:177-180).
- J12 older: job leaving through a refresh closes the screen with no message.
- J13 older: address with "number, number" read as a pin (home_cubit.dart:699-707, 1064-1065).

## Alerts / lifecycle review (agent): no blocker
- A1: server push text "issue — location" is the OLD text in the worktree's clicks-api; the main folder has body = issue only and that is LIVE since 27 Nov 19:28 -> met on production now. Push DATA block still has location/price/customer_name (hidden payload).
- A2 new: language change does not restart screens: MaterialApp key changes but the global navigatorKey grafts the old Navigator (app_root.dart:36,39) -> stays on Language screen though it says "takes you back to Home"; already-built screens keep the old language until rebuilt; foreground notice keeps old language. test/language_test.dart builds without navigatorKey.
- A3: alerts from the push isolate follow the PHONE language, main isolate the APP language (job_notification_service.dart:757-759, 1046-1070). No crash.
- A4/J7: GPS arrival second-fix guard can be met by a replay of the same cached fix (home_cubit.dart:2193-2213, 1318-1322); speed 0 for speedless fixes; no timestamp age check; stale replays mark arrival at ~24 s.
- A5 = J2: failed automatic arrival repeats without limit.
- A6 new in effect: sign-out clears all preferences including the chosen language (cache_helper.dart:130-133).
- A7 new: TechMarket.reset() never called; market applied only at sign-in (tech_market.dart:97-104, login_cubit.dart:42); already-signed-in technicians do not pick up a market until they sign in again.
- A8 older: job_reassigned push ignored when the app is not running (job_notification_service.dart:258-259, 738-739).
- A9 older plausible: "Reconnecting…" while connected (home_cubit.dart:68, 345-348).
- A10: start-up awaits before runApp unguarded (main.dart:25-58); no position-stream watchdog after first fix; push isolates have no Sentry; version still 1.2.4+17 (same as the 23 Nov APK) -> bump.

## Arabic / account screens review (agent): no blocker
- R-M1: Job ID typed at completion is sent as typed (Arabic-Indic digits stored; admin search by 45123 misses it): complete_job_sheet.dart:185, 219-223, 321-338; home_cubit 'job_reference'. Display: all-digit reference drawn in Arabic digits (activity_job_card.dart:79, activity_details_screen.dart:376, invoice_screen.dart:166, app_lang.dart:55-60); hyphenated all-digit ref could swap groups.
- R-M2 older: vehicle make/model fields return the SELECTED item, not the retyped text (vehicle_make_model_fields.dart:51-57, 301-323, 402-435) -> saves Camry when box says Corolla. Consumers add_job_screen.dart:116-117, active_job_screen.dart:728-729.
- R-m1 = A2 language change; plus snack bar flag stuck if one is showing at the switch (app_snack_bars.dart:117-124).
- R-m2 older: vehicle year int.tryParse(_year.text) no trim, no Arabic digits (add_job_screen.dart:146; active_job_screen.dart:739-741); plate/VIN as typed.
- R-m3: Add Job job-type list English in Arabic (add_job_screen.dart:319-325 Text(type.label) -> jobTypeLabel(type.value)).
- R-m4: raw English: add_job_screen.dart:90, 101-104 (welcome_service.dart:26 "Location permissions are denied"); activity details "Job Description" raw issue (activity_details_screen.dart:262-267 vs header 383-385); router.dart:131,150.
- R-m5 older: empty phone box says "Please enter 11111111" (login_screen.dart:96-104, app_text_field.dart:251-257).
- R-m6 older: sign-up step 3 names do not re-check the step (register_step_three_view.dart:24-45; register_cubit.dart:168-173 isEmpty without trim).
- R-m7 older plausible: sign-up success page opened twice (register_cubit.dart:256-258, register_screen.dart:42-44).
- R-m8 older: sign-up lost if Android closes the app while camera is open (no retrieveLostData).
- R-m9: Home image no byte cap (home_screen.dart:115-121).
- R-m10 older: notifications popup failed load looks empty; failed mark-read turns list into "Failed to load".
- R-m11: Contact Us / rejected say call support with no number; language only changeable after approval.
- R-m12 new: LTR content in RTL boxes: sign-up email, profile email, Job ID, Add Job plate/VIN/year/price.
- R-m13: weekly chart day names may clip in Arabic (earnings_tab.dart:602-615).
- R-m14 older: Activity details rounds money (activity_details_screen.dart:131-136 toStringAsFixed(0)).
- R-m15 older: weekly bars UTC weekday without dayIndex (earnings_tab.dart:112-115).
- Wording: Start Job "بدء العمل" (ar_job:115) vs errors «بدء المهمة» (ar_core:119,151,153); Complete "إنهاء المهمة" (ar_job:117,132,245) vs "إكمال المهمة" (ar_core:115-122,154); "حصّل المبلغ" vs "حصّل الدفع" -> إنهاء + المبلغ, "تحصيل الدفع" (ar_job:116) -> "تحصيل المبلغ"; hint -> "يظهر الموقع بعد الضغط على «بدء التوجّه»."; counts "{count} مهام" (ar_job:77-82,95) -> "مهام بانتظار قبولك: {count}"; Fawran "فورا" (ar_core:77) vs "فوراً" (ar_activity:64) -> فورا; app name "سند للفنيين" (ar_core:38, ar_job:60) vs "فني سند" (ar_auth:228,245); Model "الموديل" (ar_core:194-195) vs "الطراز" (ar_job:153) -> الموديل; Jump Start "تشغيل البطارية" (ar_core:55) -> "اشتراك بطارية"; Send again «إرسال مرة أخرى» (ar_core:112) vs "أرسل مرة أخرى." (ar_auth:54).
- Sound: phone numbers, codes, price input digits; t() keys/placeholders (587 keys); no logic on displayed text; dates; RTL layout.
