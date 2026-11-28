#!/bin/bash
# Pushes the country-tenants branches and opens their pull requests, stacked.
#
#   bash push-and-open-pull-requests.sh            # says what it would do
#   bash push-and-open-pull-requests.sh --go       # does it
#
# READ FIRST. The GitHub repository is public. The first branch pushed,
# base/country-tenants-2026-11-25, is a snapshot of the main folder's
# uncommitted clicks-api, clicks-interface and docs/plans as they stood on
# 25 Nov 2026 (the code that is live), plus main's commit 8f89343, which is
# not on GitHub either. Pushing publishes all of it. A scan of every added
# line (keys, tokens, passwords, key files) found nothing on 26 Nov 2026.
# The last branch (p8) also carries a snapshot of the main folder's uncommitted
# finance website, for the same reason.
#
# Nothing here pushes to main, deploys, or touches Railway or Vercel. A push
# starts the repository's own checks on each pull request (tests, secret
# scan); the production deploy workflow runs on v* tags only.
set -e
W=/c/Users/TS/Downloads/clicks-workspace/.claude/worktrees/country-tenants
cd "$W"
GO=0; [ "$1" = "--go" ] && GO=1
BASE=base/country-tenants-2026-11-25
FOOT='🤖 Generated with [Claude Code](https://claude.com/claude-code)'
NOTES='Review notes for the whole stack: `docs/plans/country-tenants-pull-requests.md`. Plan: `docs/plans/country-tenants-implementation.md`.'

BRANCHES="$BASE feat/country-tenants-p1 feat/country-tenants-p2 feat/country-tenants-p3 feat/country-tenants-p4 feat/country-tenants-p5 feat/country-tenants-p6 feat/country-tenants-p7 feat/country-tenants-p8 feat/country-tenants-p9"
echo "Branches: $BRANCHES"
if [ $GO = 1 ]; then git push origin $BRANCHES; else echo "(dry run) git push origin <those>"; fi

open_pr() { # head base title body
  if [ $GO = 1 ]; then
    gh pr create --head "$1" --base "$2" --title "$3" --body "$4

$NOTES

$FOOT"
  else
    echo "(dry run) PR  $1  ->  $2 :  $3"
  fi
}

open_pr feat/country-tenants-p1 $BASE "Country tenants 1: Qatar becomes a country row" \
"Plan PR 1. The Country model, the Qatar seed, countryCode stamped on create, \`market\` in the public config, the business clock wrapper, the backfill script, Phase 1 tests.

Qatar behaves exactly as before. Stacked on \`$BASE\`, a snapshot of the code that is live (not part of this change)."

open_pr feat/country-tenants-p2 feat/country-tenants-p1 "Country tenants 2: a country's rows stay in the country" \
"Plan PR 2. The country a request runs in (staff, technicians), narrowing at the model layer, the Country GM role, \`/api/countries\`, \`GET /api/super/comparison\`, leak tests.

Qatar behaves exactly as before."

open_pr feat/country-tenants-p3 feat/country-tenants-p2 "Country tenants 3: per-country unique rules, script only" \
"Plan PR 3. \`scripts/migrate-country-unique-indexes.js\`: reports by default, changes indexes only with \`--apply\`. No behaviour change. Not run on a real database."

open_pr feat/country-tenants-p4 feat/country-tenants-p3 "Country tenants 4: Egypt and Abu Dhabi for staging, the country follows the pin" \
"Plan PR 4. Egypt and Abu Dhabi seeds (closed; only the staging script opens them, never in production), city zones, the customer's country from the pin, cash only outside Qatar, receipts in the job's currency, the same customer with a cash job in New Cairo and a job in Doha.

No production switch is changed."

open_pr feat/country-tenants-p5 feat/country-tenants-p4 "Country tenants 5 and 6: head office and the pinned country admin" \
"Plan PRs 5 and 6, in one branch because they share the same new files. Head office shell (comparison with no summed revenue, enter-country, audit), zones with draft, publish, restore and take out of use, the Country GM pinned to the country admin.

No production domain or environment variable is added."

open_pr feat/country-tenants-p6 feat/country-tenants-p5 "Country tenants follow-up: the rest of the data, currency in answers" \
"Not one of the plan's six. Refunds, notifications, tickets, fleet vehicles, insurance, onboarding, the audit log and technician activity are split by country; amounts name the country's own currency."

open_pr feat/country-tenants-p7 feat/country-tenants-p6 "Country tenants follow-up: the last tables, and fixes from a phone run" \
"Not one of the plan's six. Finance, technician earnings and settlements, free inspections and account deletion requests are split by country. Two faults found running both apps on a phone with three countries open are fixed (the app's switches follow its country; a cash-only country records cash only). A trial script runs the two database scripts on an in-memory copy.

Server suite at the tip: 837 of 837."

open_pr feat/country-tenants-p8 feat/country-tenants-p7 "Country tenants follow-up: one brand, each country's own admin and finance" "Not one of the plan's six. The brand is Sanad RSA in every country and countries are named by the country; receipts decide Qatar's address by country. Head office lists and adds each country's Country GM, admins and finance people. The finance website takes its currency and clock from the signed-in user's country (its first commit is a snapshot of the finance website as it stands, not part of the change)."

open_pr feat/country-tenants-p9 feat/country-tenants-p8 "Country tenants follow-up: head office analytics, in dollars too" \
"Not one of the plan's six. Head office gets an overview, maps (live, demand, lost jobs, speed, coverage), operations, customers, financials, alerts and a board pack. Every amount is in the country's own currency and in US dollars; totals across countries are in US dollars, at a rate head office sets per country. This replaces the plan's no-totals and no-live-map lines on the owner's word."

echo "Done. The two app branches (feat/customer-markets, feat/technician-markets) are NOT pushed by this script: each sits on an app release branch that is not on GitHub either."
