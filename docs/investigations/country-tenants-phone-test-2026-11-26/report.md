# Country tenants on a phone, 26 Nov 2026

Both apps were run on the Galaxy A16 against a local server with Qatar,
Egypt and Abu Dhabi open. Nothing touched production. The phone was put back
afterwards: customer app 1.3.0 (20) and technician app 1.2.3 (16) restored
from `Downloads\SanadRSA-phone-backup-2026-11-26`, test position removed,
screen setting restored. Both apps need signing in to again.

Pictures are in `screens/` (c = customer app, t = technician app). The rig
is in `rig/`.

## What ran, and what happened

| Step | Result | Picture |
| --- | --- | --- |
| First launch | Asks "Use Sanad RSA? You look like you are in Qatar." | c01 |
| "Choose another country" | Lists Sanad Abu Dhabi, Sanad Egypt, Sanad RSA | c02 |
| Sign in with a Qatar number | Works | c06 |
| Settings, Country row, choose Egypt | Switches; the row reads Sanad Egypt | c07 to c09 |
| Open a booking while set to Egypt, phone in Doha | Asks "Switch to Sanad RSA? This pin is in Qatar." | c12 |
| Move the pin to New Cairo and book | Booking is filed under Egypt | c20 to c22 |
| Egypt technician signs in | Home shows EGP | t03 |
| Egypt dispatch makes the job | Arrives on the technician app: "New job assigned, EGP 900" | t04 |
| Accept, en route, arrive, start | Works (the phone was given a test position in New Cairo to start) | t05 to t08 |
| Customer sees the job | Egypt technician, "EGP 900.00", no card button | c23 |
| Cash, signature, complete | Completed, paid, receipt "Sanad Egypt", EGP | t10 to t14, c28 |
| Technician earnings | 900 EGP, filed under Egypt | t15 |
| Activity while set to Qatar | "No activity yet": the Egypt job is not shown | c29 |
| Packages in Qatar | "Weekly Wash, QAR 120 / month" | c30 |
| SOS pressed in Doha while set to Egypt | Sent at once, filed under Qatar, no question | c37 to c39 |
| Qatar job | QAR, technician has cash, card, wallet and Fawran, customer has "Pay now" | t21, c40 |

## Faults found, all fixed and seen fixed on the phone

1. **Packages in Egypt.** Packages still opened in Egypt and showed the
   built-in sample packages priced "EGP 39" (c11). Cause: the server's
   switches answer did not follow the country, and the app did not ask again
   after a country change. Now Packages is hidden in a country that sells
   none (c31, c32).
2. **Payment wording.** An Egypt customer was told about a card machine and
   a Fawran transfer (c23). Now: "Pay the technician in cash." (c34)
3. **Technician payment choices.** Collect Payment offered Card, Wallet,
   Fawran and the two SkipCash rows in Egypt (t09), and the server accepted
   them. Now Cash alone (t20), and the server refuses the others there.
4. **Support number.** With no number set for Egypt the app showed Qatar's
   (c26). Not a fault in the app: a country shows its own number once head
   office sets one (c35, after one was set).

## Noted, not changed

- An Egypt technician signs in by typing the number with its country code
  (201055550001). The phone box has no country picker and its hint is a
  Qatar-length number.
- On the day, the country list named "Sanad Egypt" and "Sanad Abu Dhabi", as
  the plan said. Changed afterwards on the owner's word: the brand is Sanad
  RSA everywhere and countries are listed by the country's name (not run on
  the phone again; drawn by the picture harness).
- The technician sign-in screen on this branch still carries the old "By
  Clicks" logo; the newer logo files are in another branch.
- Abu Dhabi was open but not walked through.
- Arabic was not walked through on the phone (it was drawn by the harness).
- The receipt PDF was not opened on the phone (checked by the server tests).

## Rig

- `rig/stack-countries.js <clicks-api dir>`: customer and technician API on
  5098, admin API on 5099, control on 5094 (`/state`, `/job?country=EG`,
  `/dispatch`, `/country?code=EG&active=0`, `/admin`). Accounts (password
  Sanad@2026): customer +97455560001; technicians +97455550001 (Qatar) and
  +201055550001 (Egypt).
- `rig/build_app.sh user|tech <app dir> <log>`: debug build pointed at
  127.0.0.1:5098; lends the Firebase file and Maps key for the build and
  removes them.
- Test position: `adb shell cmd location providers add-test-provider` for
  gps, network and fused, with the position set every second; the shell
  needs `appops set com.android.shell android:mock_location allow`, put back
  to `default` afterwards.
