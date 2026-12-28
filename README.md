# Smilogia

A demo dental cabinet. The patient fills in an appointment card (treatment, day, time), adds a name and phone, and sends a request. The cabinet confirms or refuses, sees the day half hour by half hour, and blocks time. French, English and Arabic, light and dark, made for phones first.

![Screens](screenshots/overview.png)

## How booking works

- A request blocks nothing. The time becomes unavailable only when the cabinet confirms.
- The server refuses to confirm two visits that overlap.
- A filling takes an hour, so it never starts in the last half hour before lunch or closing.
- No medical detail is collected: only a name and a phone number. Requests older than 180 days are deleted.
- "In pain?" calls the cabinet directly.

## Adapt it for a real client

Everything about the cabinet is in `site.config.json`: name, contacts, address, opening periods, closing day, treatments and prices. Colours and fonts are at the top of `src/styles.css`. The logo is `public/logo.svg`. Check what the dentist is allowed to advertise before publishing prices.

## Run it

```
npm install
npm test
npm start
```

The cabinet screen is at `/#/owner`. Locally its password comes from a `.dev.vars` file with `OWNER_KEY=...`, which is never committed.

## Put it online (free, Cloudflare)

This demo shares a database with another demo, in its own `smilogia_bookings` table, because the free plan allows 10 databases. For a real client, create their own with `npx wrangler d1 create <name>` and put its name and id in `wrangler.jsonc`.

```
npx wrangler d1 execute nassim-barber --remote --file=schema.sql
npm run deploy
npx wrangler secret put OWNER_KEY
```

## Credits

The cabinet, dentist and prices are invented. Fonts: Sora and Readex Pro (SIL Open Font License).
