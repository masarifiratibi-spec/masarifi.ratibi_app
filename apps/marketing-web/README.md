# Masarifi marketing website

The static Astro site serves Gulf Arabic at `/` and English at `/en/`. The
interactive walkthrough uses illustrative figures and local images. It never
contacts the financial API or creates a transaction.

From this directory, use Node.js 24, run `npm ci`, then `npm run dev`.
Run `npx playwright install chromium` once and `npm test` to build and check both
languages at desktop and phone widths. Run `npm run preview` to inspect the build
in `dist/` locally.

The iPhone link and QR code use App Store ID 6834811274. Set
`PUBLIC_GOOGLE_PLAY_AVAILABLE=true` at build time only after the public listing
for `com.masarifi.mobile` has been verified. Both buttons use fixed store URLs.

The bundled IBM Plex Sans Arabic, DM Sans and DM Serif Display font licenses
are in `public/fonts/`. Keep those notices with the font files.
