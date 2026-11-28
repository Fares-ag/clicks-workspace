# Task: redirect www.clicks.qa to clicks.qa, then deploy the landing site to production

You are on Windows, in PowerShell 5.1 (no `&&`; use `curl.exe`, not `curl`). The landing site is a static Astro site in `C:\Users\TS\Downloads\clicks-workspace\clicks-landing`. That folder is its own git repo, on branch `feat/site-motion`. It is hosted on Vercel at https://clicks.qa and you deploy it with the Vercel CLI (`vercel`), which is already logged in on this machine.

Rules:
- Do only the steps below, in order.
- Do not edit any source file. Do not run `git checkout`, `git stash`, `git reset`, `git commit` or `git push`. Do not touch any other Vercel project or anything on Railway.
- Never run `vercel link` and never create a project. If the CLI asks to "set up" or link a project, answer no and stop.
- If any check fails, stop and report exactly what you saw. Do not improvise a fix.

Vercel facts:
- Team id `team_l3FoAZLKwVioXSX0uBL1Shoa` (scope `fmahmoud-4980s-projects`)
- Project `clicks-landing`, id `prj_8IHL2gvOuFam7wqJaKHLs1MB8yiC`
- Domains on the project: `clicks.qa`, `www.clicks.qa`, `clicks-landing-pi.vercel.app`

## Step 0: go to the folder and check the target

Use exactly this path, with a capital `C:`. A lower-case `c:\` path once made a CLI create a stray project.

```powershell
Set-Location 'C:\Users\TS\Downloads\clicks-workspace\clicks-landing'
Get-Content .vercel\project.json
```

`projectId` must be `prj_8IHL2gvOuFam7wqJaKHLs1MB8yiC` and `orgId` must be `team_l3FoAZLKwVioXSX0uBL1Shoa`. Otherwise stop.

## Step 1: record what is live now (the rollback target)

```powershell
vercel inspect https://clicks.qa
```

Write down the deployment URL and id it shows. If `inspect` fails, use `vercel ls clicks-landing --prod` and take the newest Ready production deployment.

## Step 2: redirect www.clicks.qa to clicks.qa (308)

Today `www.clicks.qa/about` already redirects, but `www.clicks.qa/` answers 200. The domain itself has no redirect set, so set one on the domain.

Read the current setting. It should show `"redirect": null`:

```powershell
vercel api "/v9/projects/prj_8IHL2gvOuFam7wqJaKHLs1MB8yiC/domains/www.clicks.qa?teamId=team_l3FoAZLKwVioXSX0uBL1Shoa"
```

Set the redirect. The body file is written as ASCII so it has no byte-order mark:

```powershell
'{"redirect":"clicks.qa","redirectStatusCode":308}' | Out-File -Encoding ascii "$env:TEMP\www-redirect.json"
vercel api "/v9/projects/prj_8IHL2gvOuFam7wqJaKHLs1MB8yiC/domains/www.clicks.qa?teamId=team_l3FoAZLKwVioXSX0uBL1Shoa" --method PATCH --input "$env:TEMP\www-redirect.json"
```

Read it again. It must now show `"redirect": "clicks.qa"` and `"redirectStatusCode": 308`. Then:

```powershell
curl.exe -sI https://www.clicks.qa/
```

Expect `HTTP/1.1 308` with `location: https://clicks.qa/`. If the API call fails, do the same in the dashboard: Vercel, project clicks-landing, Settings, Domains, `www.clicks.qa`, Edit, redirect to `clicks.qa` with 308 Permanent Redirect.

To undo, send the same PATCH with the body `{"redirect":null,"redirectStatusCode":null}`.

## Step 3: confirm the working tree has the changes to deploy

Another session sometimes overwrites files in this folder, so check before building:

```powershell
git status -sb
Select-String -Path src\i18n\en.ts -SimpleMatch 'Book an oil change or car wash too.'
Select-String -Path src\components\PhoneFrame.astro -SimpleMatch 'screenAlt'
Select-String -Path src\components\GuideCard.astro -SimpleMatch 'card-cover'
Select-String -Path src\components\JobMock.astro -SimpleMatch 'logoAr'
```

Each `Select-String` must print a match. If any prints nothing, stop and report which one.

## Step 4: build

```powershell
npm run build
```

It must finish with `52 page(s) built` and `Complete!`. If it errors, stop and send the error.

## Step 5: pack and deploy to production

```powershell
node scripts/pack-vercel-output.mjs
vercel deploy --prebuilt --prod
```

The pack script prints `packed vercel output`. It copies `dist` into `.vercel/output/static` and writes the redirects and security headers into `.vercel/output/config.json`. The deploy prints a deployment URL and a `Production:` line. Write down the new deployment URL.

## Step 6: check the live site

```powershell
curl.exe -sI https://clicks.qa/               # HTTP 200
curl.exe -sI https://www.clicks.qa/           # 308, location https://clicks.qa/
curl.exe -sI https://www.clicks.qa/about      # 308, location https://clicks.qa/about
curl.exe -sI https://clicks.qa/privacy        # 307, location https://admin.clicks.qa/privacy-policy.html
curl.exe -sI https://clicks.qa/ar             # HTTP 200
curl.exe -sI https://clicks.qa/services/towing  # HTTP 200

$html = (curl.exe -s https://clicks.qa/) -join "`n"
[regex]::Match($html, '<meta name="description"[^>]*>').Value
# must contain: Flat tyre, dead battery or breakdown in Qatar? Tap SOS in the Sanad RSA app and track your technician on the map. Book an oil change or car wash too.
([regex]::Matches($html, '<img[^>]*>') | Where-Object { $_.Value -notmatch 'alt="[^"]+' }).Count
# images without alt text: must be 0
([regex]::Matches($html, '<h[1-6][\s>]')).Count
# headings: must be 16
```

If the homepage still shows the old description, wait one minute and fetch it again once.

## Step 7: only if something is wrong

- Site: `vercel rollback <deployment URL from Step 1>`. Or use the dashboard: Deployments, that deployment, Instant Rollback.
- Redirect: the undo PATCH from Step 2.

## Report back

1. The Step 1 (old) deployment URL and the new deployment URL.
2. The output of the Step 2 read after the PATCH.
3. The output of every Step 6 check.
4. Anything that failed or looked different from what is written here.
