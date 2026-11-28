Deploy one Railway service, `clicks-tech-api`, from `C:\Users\TS\Downloads\clicks-workspace\clicks-api`. Run the steps in order and report. Do not write or fix code.

Why: paying for a package fails with "end date should not be more than 10 years of start date". The fix (renewal plans end 9 years out) is tested and sits in the working tree.

Rules
- Use PowerShell for every command; the Railway CLI matches the folder path by exact letter case.
- Do not edit, create or delete any file, except the one move in step 2.
- No git commands that change anything. No `railway link`, `railway login`, `railway variable set`, migrations or database scripts.
- Deploy `clicks-tech-api` only. Do not touch `clicks-admin-api`, Vercel, replicas, `numReplicas`, `overlapSeconds`, `SINGLE_INSTANCE` or any `railway.*.toml`.
- Never print `.env` files, variables, tokens or keys.
- If anything differs from what is expected below: STOP and report. Never retry a deploy more than once.

1. Check the code is what was tested:
   ```powershell
   Set-Location "C:\Users\TS\Downloads\clicks-workspace"
   python -I docs\investigations\deploy-2026-11-25\verify_release.py
   ```
   Expected: `OK: all 599 files are as tested`.

2. Park the stray `clicks-api\railway.toml` (untracked, created 25 Nov 14:48, points at the ADMIN Dockerfile; `clicks-api\RAILWAY_DEPLOY.md` forbids this file because it can make the tech service build the admin API):
   ```powershell
   Move-Item "C:\Users\TS\Downloads\clicks-workspace\clicks-api\railway.toml" "C:\Users\TS\Downloads\clicks-workspace\docs\investigations\deploy-2026-11-25\railway.toml.parked"
   ```
   If the file is not there, carry on.

3. Ask me: "Is now a quiet moment (no SOS or job in progress)?" Wait for my yes. The restart drops live app connections for up to a minute.

4. Confirm the target and note the rollback point:
   ```powershell
   Set-Location "C:\Users\TS\Downloads\clicks-workspace\clicks-api"
   railway status
   railway deployment list --service clicks-tech-api | Select-Object -First 3
   ```
   `railway status` must show project `melodious-achievement`, environment `production`. Write down the top `SUCCESS` id (expected `7538f02a…`): it is the rollback point.

5. Deploy:
   ```powershell
   .\ops\set-release-label.ps1 -Service clicks-tech-api
   railway up --service clicks-tech-api --detach
   ```
   Check `railway deployment list --service clicks-tech-api | Select-Object -First 3` every 30 seconds for up to 15 minutes until a new id shows `SUCCESS`. `FAILED`, `CRASHED` or 15 minutes: STOP (the old deployment keeps serving).

6. Check:
   ```powershell
   $b = "https://clicks-tech-api-production.up.railway.app"
   (Invoke-WebRequest "$b/api/health" -UseBasicParsing).StatusCode
   ((Invoke-WebRequest "$b/api/config/public" -UseBasicParsing).Content | ConvertFrom-Json).flags.membership_auto_renew
   try { (Invoke-WebRequest "$b/api/customers/login/otp/send" -Method Post -ContentType "application/json" -Body "{}" -UseBasicParsing).StatusCode } catch { $_.Exception.Response.StatusCode.value__ }
   ```
   Expected, in order: `200`, `True`, `400`.
   - `True` proves the new code is live (the field is new).
   - `400` proves it is the tech API, not the admin API. A `404` here means the wrong app was built: STOP and tell me the rollback id.
   - The empty request sends no text message. Do not put a phone number in it.

7. Two minutes later, run step 6 again and the deployment list once more; the top row must still be `SUCCESS`.

If something is wrong after the deploy, do not redeploy or fix anything: tell me the rollback id, and I redeploy it in the Railway dashboard.

Report: step 1 result, whether step 2 moved the file, old and new deployment ids, the three answers from step 6 (both times), anything unexpected.
