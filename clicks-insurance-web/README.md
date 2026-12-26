# Sanad RSA insurance portal

The website an insurer's own staff use: check a car's cover, open a case,
follow cases live on a map, keep the list of covered cars, and read the
response report and the monthly statement.

It is its own site with its own sign-in (suggested address:
`insurance.clicks.qa`). Logins are made by Sanad RSA in the admin portal,
under Insurers. It talks to the admin API under `/api/insurer`.

## Run it

```
npm install
npm run dev        # http://127.0.0.1:3005, calls a local admin API on port 5000
```

To point the development site at another admin API, set
`VITE_DEV_ADMIN_PROXY`. For a build, set `VITE_API_BASE_URL` to the admin
API's address followed by `/api`, and add this site's address to the admin
API's `CORS_ORIGINS`.

## What an insurer never sees

The technician's name, phone and photo, what a customer paid, and Sanad's
costs. While a case is open it sees the technician's position and the
minutes to arrival.

## Maps

The maps are Google Maps in a light grey style (`src/maps.js`), in the page's
language. A build needs `VITE_GOOGLE_MAPS_API_KEY`, the same browser key as the
admin site; never commit it. Without a key, or if Google does not load or
refuses the key, `BackupMap.jsx` shows OpenStreetMap instead.
