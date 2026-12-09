# ZeitMit website

The public website: Home, How it works, Safety, Become a companion, About, Careers, Contact & help, the legal pages and a 404 page.
German at `/`, English at `/en/`. Plain HTML and CSS with a little JavaScript; no cookies, no tracking, fonts served from the site itself.

- **Live:** https://zeitmit.pages.dev (Cloudflare Pages, free)
- **Deploys:** every push to `website/` runs `.github/workflows/website.yml` (uses the same `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets as the API and admin panel).
- **Forms:** the contact form and the waitlist send to the API (`/site/contact`, `/site/waitlist`). Messages show in the admin panel under **Website** and are emailed to the `ADMIN_EMAILS` addresses (needs the Brevo key). The waitlist is double opt-in: people confirm by a link in an email before they count.

## Change things

| What | Where |
| --- | --- |
| Texts on a page (German and English side by side) | `src/text/<page>.json` |
| Company details for the Impressum, team e-mail addresses, social links, store links, team members, job openings, the About story | `src/site.json` |
| Page titles, descriptions and addresses | `src/pages.json` |
| Legal texts | `src/legal/de/*.html`, `src/legal/en/*.html` |
| Page layout | `src/pages/*.html`, header and footer in `src/layout.html` |
| Colours and styles | `src/design.css` (from the design), `src/site-extra.css` (additions) |
| Images, icons, link-preview pictures (`og-de.png`, `og-en.png`, 1200×630) | `src/assets/` |

### Pictures

- **People and scenes** (the faces, Lena at the café, Berlin, the café table, the team) are illustrations in `src/assets/people/` and `src/assets/scenes/`, drawn by `tools/people.cjs` and `tools/scenes.cjs` (`node tools/people.cjs src/assets/people` redraws them after a change).
- **"How it works" phones** show screens of the app: `src/assets/app/de/` and `src/assets/app/en/` (460×869 JPEGs).
- To use real photos instead, put them in `src/assets/` and change the `src` of that picture in `src/pages/*.html`. Use only photos you have the rights to, and for photos of people, their written consent.

Empty fields in `site.json` stay hidden on the site (for example the team section or social links), except in the Impressum, where they show as `[placeholders]` until filled in.

Jobs look like this:

```json
"jobs": [{ "title": { "de": "Community Manager*in", "en": "Community manager" }, "place": "Berlin", "type": { "de": "Teilzeit", "en": "Part-time" }, "text": { "de": "…", "en": "…" } }]
```

## Preview on your computer

```
cd website
node build.mjs
npx serve dist
```

`ZEITMIT_API=http://localhost:8787 node build.mjs` points the forms at a local API.

## Before launch

1. Fill in `company` in `src/site.json` (name, legal form, address, who represents it, register, VAT ID, contact e-mail). The Impressum is required by law (§ 5 DDG).
2. Have a lawyer check the Impressum, privacy policy (Datenschutz), terms (AGB) and guidelines.
3. Set the team addresses in `emails` (or leave them empty: the contact form then handles every topic).
4. For a domain of your own: add it in Cloudflare → Workers & Pages → zeitmit → Custom domains, then set `url` in `src/site.json` and `SITE_URL` in `backend/wrangler.toml`.
5. Set `"launched": true` in `src/site.json`. Until then every page tells search engines not to list it; after that the build also writes a sitemap.
6. Once the app is in the stores, set `apps.googlePlay` and `apps.appStore`: the "Coming soon" badges become links.
