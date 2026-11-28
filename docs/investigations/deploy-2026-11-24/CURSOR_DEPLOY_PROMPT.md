You are deploying an already prepared and tested release to production. Your job is to run the steps below exactly, in order, and report. You are not here to write or fix code.

## What this is

- Project folder: `C:\Users\TS\Downloads\clicks-workspace` (the "main folder"). Production is deployed from this folder's working tree, which has uncommitted changes on purpose.
- What goes live: two Railway services (`clicks-admin-api`, `clicks-tech-api`) from `clicks-api\`, and two Vercel websites (`clicks-interface` = admin.clicks.qa, `clicks-finance-web` = finance.clicks.qa).
- The code was merged, tested (773 of 773 server tests) and fingerprinted on 2026-11-24. A check script confirms nothing has changed since.

## Hard rules

1. Do not edit, create, delete, format or "fix" any file. If something looks wrong, STOP and report.
2. No git commands that change anything: no commit, push, tag, checkout, switch, stash, reset, clean, pull, merge or rebase.
3. Do not change any Railway or Vercel setting or variable, with exactly two exceptions, both written out in the steps below: the release label (set by the script in steps 3 and 4) and the one variable in step 4.
4. Do not run any migration or database script (in particular not `scripts\migrate-package-categories.js`). Do not write to the production database in any way.
5. Do not run `railway link`, `railway init`, `railway login`, `vercel link` or `vercel login`. If a tool says it is not linked or not logged in, STOP and report.
6. Do not change replicas, `numReplicas`, `overlapSeconds`, `SINGLE_INSTANCE` or any `railway*.toml` file.
7. Do not run `ops\deploy-*-production.ps1` or `ops\release-production.ps1` (they stop on a known false alarm). Use the plain commands below.
8. Do not print secrets: never show `.env` files, `railway variables` output, tokens or keys.
9. Do not build or touch the mobile apps or the landing site.
10. Use PowerShell for every command (not Git Bash, not cmd). The Railway CLI matches the folder path by exact letter case.
11. If any step fails or prints something these instructions do not expect, STOP at once and report what you saw. Never retry a deploy more than once.

## Step 1: confirm the code is what was tested

```powershell
Set-Location "C:\Users\TS\Downloads\clicks-workspace"
python -I docs\investigations\deploy-2026-11-24\verify_release.py
```

Expected: `OK: all 1280 files are as tested`. Anything else (it lists added, removed or changed files): STOP and report the list. Do not try to repair it.

## Step 2: confirm the Railway target and record the rollback points

```powershell
Set-Location "C:\Users\TS\Downloads\clicks-workspace\clicks-api"
railway status
railway deployment list --service clicks-admin-api | Select-Object -First 3
railway deployment list --service clicks-tech-api | Select-Object -First 3
```

`railway status` must show project `melodious-achievement` and environment `production`. If it says "No linked project", or shows any other project or environment: STOP.

Write down the id of the top `SUCCESS` row for each service. These are the rollback points. (On 2026-11-24 they were admin `82867a74-1be5-41bf-8a99-82219b98bbd0` and tech `816ab50a-2703-4543-8479-15e204540117`; use whatever is on top now.)

## Step 3: deploy the admin API

```powershell
Set-Location "C:\Users\TS\Downloads\clicks-workspace\clicks-api"
.\ops\set-release-label.ps1 -Service clicks-admin-api
railway up --service clicks-admin-api --detach
```

Then check every 30 seconds, for up to 15 minutes:

```powershell
railway deployment list --service clicks-admin-api | Select-Object -First 3
```

Wait until the top row is a new id with `SUCCESS`. If it shows `FAILED` or `CRASHED`, or 15 minutes pass: STOP and report (the previous deployment keeps serving).

Then:

```powershell
(Invoke-WebRequest "https://clicks-admin-api-production.up.railway.app/api/health" -UseBasicParsing).StatusCode
```

Expected: `200`. Otherwise STOP.

## Step 4: deploy the customer and technician API

This restart drops live app connections for up to a minute. Before running it, ask me: "Is now a quiet moment (no SOS or job in progress)?" and wait for my yes.

First the one new variable. It tells the server that the account used by Apple's and Google's reviewers signs in with its password only (the number is the company's own support line; it is not a secret). `--skip-deploys` saves it without starting a deploy; the `railway up` after it picks it up.

```powershell
Set-Location "C:\Users\TS\Downloads\clicks-workspace\clicks-api"
railway variable set "CUSTOMER_PASSWORD_ONLY_PHONES=+97470090118" --service clicks-tech-api --skip-deploys
.\ops\set-release-label.ps1 -Service clicks-tech-api
railway up --service clicks-tech-api --detach
```

Poll the same way with `--service clicks-tech-api` until a new id shows `SUCCESS` (same stop rules). Then:

```powershell
(Invoke-WebRequest "https://clicks-tech-api-production.up.railway.app/api/health" -UseBasicParsing).StatusCode
(Invoke-WebRequest "https://clicks-tech-api-production.up.railway.app/api/config/public" -UseBasicParsing).StatusCode
try { (Invoke-WebRequest "https://clicks-tech-api-production.up.railway.app/api/payment-cards" -UseBasicParsing).StatusCode } catch { $_.Exception.Response.StatusCode.value__ }
try { (Invoke-WebRequest "https://clicks-tech-api-production.up.railway.app/api/customers/login/otp/send" -Method Post -ContentType "application/json" -Body "{}" -UseBasicParsing).StatusCode } catch { $_.Exception.Response.StatusCode.value__ }
try { (Invoke-WebRequest "https://clicks-tech-api-production.up.railway.app/api/customers/login/otp/send" -Method Post -ContentType "application/json" -Body '{"phone_number":"+97470090118"}' -UseBasicParsing).StatusCode } catch { $_.Exception.Response.StatusCode.value__ }
```

Expected, in order: `200`, `200`, `401`, `400`, `403`.

- `401` and `400` prove the new code is live (both routes are new). A `404` on either means the old code is still serving: STOP and report.
- The `400` request carries no phone number, so it sends no text message. Do not put any other number in these requests.
- `403` proves the reviewers' account is password-only. If it answers `200` instead, the variable was not picked up and one text message went to the support line: do not repeat the request; report it.

## Step 5: deploy the two websites

```powershell
Set-Location "C:\Users\TS\Downloads\clicks-workspace\clicks-interface"
Test-Path .vercel\project.json
vercel --prod --yes
(Invoke-WebRequest "https://admin.clicks.qa" -UseBasicParsing).StatusCode

Set-Location "C:\Users\TS\Downloads\clicks-workspace\clicks-finance-web"
Test-Path .vercel\project.json
vercel --prod --yes
(Invoke-WebRequest "https://finance.clicks.qa" -UseBasicParsing).StatusCode
```

Each `Test-Path` must print `True` (otherwise STOP, do not link). Each `vercel` run must end with a Production URL and no error. Each status code must be `200`.

## Step 6: watch for two minutes

```powershell
Set-Location "C:\Users\TS\Downloads\clicks-workspace\clicks-api"
railway deployment list --service clicks-admin-api | Select-Object -First 2
railway deployment list --service clicks-tech-api | Select-Object -First 2
```

Both top rows must still be `SUCCESS` two minutes after step 4 finished, and both health addresses must still answer `200`.

## If something is wrong after a deploy

Do not fix code and do not redeploy. STOP and tell me which service is unhealthy and the rollback id you wrote down in step 2. I roll back myself in the Railway dashboard (Deployments, the previous deployment, Redeploy).

## Report back

One short list: the result of step 1; the old and new deployment id for each Railway service; the eight status codes; the two Vercel Production URLs; anything unexpected. Say plainly if a step was skipped or failed.
