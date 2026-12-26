# Releasing ZeitMit

How changes reach users, how to undo a bad one, and what Google Play needs.

## How a change goes live

Every push to `claude/awesome-knuth-6avmg9` or `main` runs the GitHub Actions workflows:

| Workflow | What it does | Gate |
|---|---|---|
| Deploy backend | Type check, **all backend test suites against a local copy** (`backend/scripts/ci-test.sh`); then the **test server** (its own Worker and database with demo data: migrations, deploy, a test login); then production: a restore point, database migrations, the Worker deploy and checks (speed, Stripe Connect) | The test server only updates if every suite passes; production only if the test server came up and answers |
| Code checks | The code checker (ESLint) and the click-through tests of the app and admin panel with an accessibility scan | Shown on every push |
| Backup test | Monthly (and by hand): copies the test server's database into a temporary one, checks every table, proves Time Travel restore on the copy, deletes it | Shown on its run |
| Stripe Connect check | When the payout code changes (and by hand): tries the Stripe payout calls with the sandbox key | Shown on its run |
| Deploy admin panel | Builds and publishes `admin/` to Cloudflare Pages | Type check and build |
| Deploy website | Builds and publishes `website/` | Build |
| Android build check | Builds the release APK (arm64) for test phones | Build and manifest checks |

The backend deploy also refuses to publish **test-mode login** (codes shown in the app) unless email login is set up
(`BREVO_API_KEY` secret and `EMAIL_FROM_ADDRESS` variable) or the `ALLOW_TEST_LOGIN` variable is `true` on purpose.

Optional: to require a click before each production deploy, create a GitHub environment called `production` with
yourself as a required reviewer (Settings → Environments) and add `environment: production` to the deploy job.

## The test server

`zeitmit-api-staging` (address in the "Check the test server answers" step of each Deploy backend run) is a private
copy of the API with its own database `zeitmit-staging`: demo companions only, login codes shown on screen (anyone with
the address can log in, so never put real data there), payments simulated, no emails, no scheduled jobs. Every deploy
updates it first, including database migrations, so a migration that fails on a real D1 database stops before
production. To point a test build of the app at it, build with `EXPO_PUBLIC_API_URL` set to its address.

## Rolling back

**The Worker (code):** in the Cloudflare dashboard, Workers & Pages → zeitmit-api → Deployments → pick the previous
version → Rollback. Or from a computer with wrangler logged in:

```
cd backend
npx wrangler deployments list
npx wrangler rollback <version-id>
```

**The database:** every deploy prints a restore point (“Restore point before this deploy: …”) in the
“Restore point before database changes” step of the Deploy backend run. To go back to it:

```
cd backend
npx wrangler d1 time-travel restore zeitmit --bookmark=<bookmark from the log>
```

This puts the whole database back to that moment: anything written after it (bookings, messages) is lost, so only do it
for a migration that damaged data. D1 keeps these restore points for a limited time (check the plan’s retention in the
Cloudflare docs). Never upload database exports to GitHub: the repository is public. The monthly **Backup test** practises the export/import/Time Travel steps on the test server's database only, never the live one.

**Admin panel / website:** Cloudflare dashboard → Workers & Pages → zeitmit-admin (or zeitmit) → Deployments →
pick an earlier one → Rollback.

## Secrets the backend creates itself

- `JWT_SECRET` signs login sessions.
- `DATA_KEY` encrypts bank details and admin two-step secrets. **Never delete or replace it**: data encrypted with it
  could not be read any more, and companions would have to enter their bank details again.

## Two-step login for the admin panel

The admin panel asks for a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis…)
after the email code. On the first login it shows a setup page with a key for the app and then 8 one-time recovery
codes: keep them in a password manager. Lost the phone and the codes? Clear the two-step setup from a computer with
wrangler logged in, then log in again to set it up anew:

```
cd backend
npx wrangler d1 execute zeitmit --remote --command "DELETE FROM admin_2fa WHERE user_id = (SELECT id FROM users WHERE email = 'you@example.com')"
```

## Google Play

### 1. Upload key (once)

Play needs every update signed with the same key. Make one on your computer (Java’s `keytool`, part of any JDK or
Android Studio), and keep the `.jks` file and both passwords in a password manager:

```
keytool -genkeypair -v -keystore zeitmit-upload.jks -alias zeitmit -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 zeitmit-upload.jks > zeitmit-upload.b64     # macOS: base64 -i zeitmit-upload.jks -o zeitmit-upload.b64
```

Add these repository secrets (Settings → Secrets and variables → Actions → New repository secret):

| Secret | Value |
|---|---|
| `ANDROID_UPLOAD_KEYSTORE_BASE64` | the contents of `zeitmit-upload.b64` |
| `ANDROID_UPLOAD_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_UPLOAD_KEY_ALIAS` | `zeitmit` |
| `ANDROID_UPLOAD_KEY_PASSWORD` | the key password (if different) |

In Play Console, turn on **Play App Signing** when you create the app (Google then holds the app signing key and your
key is only the upload key, which Google can reset if it is ever lost).

### 2. Build the bundle

Actions → Android build check → Run workflow. The `play-bundle` job builds `app-release.aab` for every phone type,
checks it isn’t signed with the debug key, and attaches it as the `zeitmit-play-bundle` artifact. Raise
`expo.android.versionCode` in `mobile/app.json` before each upload.

### 3. Permission declarations (Play Console → App content)

ZeitMit uses these sensitive permissions; Play asks why:

| Permission | Why ZeitMit needs it (text for the declaration) |
|---|---|
| `USE_FULL_SCREEN_INTENT` | ZeitMit has video dates: an incoming date request rings full screen with Accept / Decline, like a phone call, so a companion can answer within the 2 minutes the customer waits. |
| `FOREGROUND_SERVICE_CAMERA`, `FOREGROUND_SERVICE_MICROPHONE` | Keeps a video date’s camera and microphone running while the person briefly switches apps during the call. Record a short video of a video date with the app switched away for the declaration. |
| `SYSTEM_ALERT_WINDOW` | Shows the incoming video date request over other apps on phones where full-screen notifications are restricted. |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Companions who offer video dates are asked (once, with an explanation) to let ZeitMit ring while the phone sleeps, so time-critical requests aren’t delayed by battery saving. |
| `ACCESS_FINE_LOCATION` (foreground only) | Safety check-ins during meet-ups: the person can share their live location with someone they trust, and save where they were when they tapped “I’m here”. |

### 4. Data safety form

Must match the privacy policy (website → Privacy policy): email address, name, photos, messages, approximate and
precise location (optional, safety features), payment info (handled by Stripe), app activity (bookings), crash logs
(app error reports, 30 days), device identifiers (push token). Data is encrypted in transit; users can request deletion
in the app and through the website’s account deletion page (`/en/delete-account/`).

### 5. Store listing and content

See `docs/STORE_LISTING.md`.
