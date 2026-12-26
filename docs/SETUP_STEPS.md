# Your setup steps

The things only you can do: they need your accounts, not code. Do them in this order. Stripe comes last, once
everything else is ready (see "Last: real payments").

Never paste a key or password into a chat, an issue or a file in this repo. Keys go into
GitHub → Settings → Secrets and variables → Actions, and nowhere else.

| # | Step | Time | Cost |
|---|---|---|---|
| 1 | Two-step login for the admin panel | 5 min | free |
| 2 | Video call relay (TURN) key | 10 min | free allowance (check Cloudflare's current limits) |
| 3 | Restrict the Firebase key | 10 min | free |
| 4 | Google Play: account, upload key, closed test | 1 h + 14 days of testing | one-time Play registration fee |
| 5 | Your own domain and email sending | 30 min | the domain (yearly) |
| 6 | Photos in R2 (optional) | 5 min | free allowance (check Cloudflare's current limits) |
| 7 | Advice on the terms and privacy policy | — | free first advice is often available (IHK) |
| 8 | Phone checks: TalkBack, large text, start time | 20 min | free |

---

## 1. Two-step login for the admin panel

1. Install an authenticator app on your phone: Google Authenticator, Microsoft Authenticator, 2FAS or Aegis.
2. Open the admin panel and log in with the email code. A setup page opens.
3. Add the key to the app (scan the QR code or type the key), then type the 6-digit code from the app.
4. You get **8 recovery codes**. Save them in a password manager or on paper, away from your phone.

From now on the admin panel asks for the app's code after the email code. Lost the phone? Use a recovery code.
Lost both? See "Two-step login" in `docs/RELEASE.md`.

## 2. Video call relay (TURN) key

Without it, some video dates can't connect (mobile networks often block direct connections).

1. Cloudflare dashboard → **Realtime** → **TURN** → create a TURN key (name it `zeitmit`).
2. Copy the **Key ID** and the **API token** (the token is shown only once).
3. Add two repository secrets: `TURN_KEY_ID` and `TURN_KEY_API_TOKEN`.
4. GitHub → Actions → **Deploy backend** → Run workflow.

Check: the deploy log says "Video call relay: the Cloudflare TURN key works".

## 3. Restrict the Firebase key

The app contains a Firebase key (that's normal for Android apps), so anyone can read it from the app. Restricting it
means it only works for ZeitMit's push notifications.

1. Google Cloud console → pick the Firebase project → **APIs & Services → Credentials**.
2. Open the Android key that Firebase created.
3. **API restrictions** → Restrict key → allow only **Firebase Installations API** and **FCM Registration API**.
4. Save, wait 5 minutes, then check that push notifications still arrive on your phone (send yourself a message
   from a second account). If they stop, set the restriction back to "Don't restrict key" and tell me.

Later, once the Play upload key exists (step 4), you can also add **Application restrictions → Android apps** with
the package name `com.nari7978.zeitmit` and the SHA-1 fingerprints shown in Play Console → App integrity.

## 4. Google Play

1. **Developer account:** register at play.google.com/console (one-time fee). New personal accounts must run a
   **closed test with at least 12 testers for 14 days** before they can publish. Check the current rule in Play
   Console, and start looking for testers early (friends, family, first companions).
2. **Upload key:** follow "Google Play → 1. Upload key" in `docs/RELEASE.md`. Install a free JDK first
   (Eclipse Temurin) if `keytool` isn't found. On Windows, make the base64 text with PowerShell:
   ```
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("zeitmit-upload.jks")) | Set-Clipboard
   ```
   then paste it into the `ANDROID_UPLOAD_KEYSTORE_BASE64` secret. Keep the `.jks` file and its passwords in a
   password manager.
3. **Bundle:** Actions → **Android build check** → Run workflow. Download the `zeitmit-play-bundle` artifact and
   upload it to the closed testing track.
4. **App content** in Play Console: privacy policy link (the website's privacy page), the permission declarations and
   the Data safety answers from `docs/RELEASE.md`, content rating, target audience 18+.
5. **Store listing:** texts and wording advice in `docs/STORE_LISTING.md`.

## 5. Your own domain and email sending

Login codes sent from a free-mail address often land in spam. Your own domain fixes that and also turns on the
companion list's speed cache (it only works on a custom domain).

1. Buy a domain at any registrar.
2. Brevo → **Senders, domains & dedicated IPs → Domains** → add the domain. Brevo shows DNS records (SPF, DKIM,
   DMARC): add them at your registrar (or in Cloudflare DNS) and click Verify.
3. Change the GitHub variable `EMAIL_FROM_ADDRESS` to an address on the new domain (for example `hello@…`).
4. Tell me the domain. I'll move the API, admin panel and website onto it (`api.…`, `admin.…`, the main site) and
   point the app at it.

Check: send a login code to a Gmail address and look at "Show original": SPF, DKIM and DMARC all say PASS.

## 6. Photos in R2 (optional)

Moves photos out of the database into Cloudflare's file storage. Worth it once there are many companions.

1. Cloudflare dashboard → **R2 Object Storage** → switch it on (it may ask for a payment method even for the free
   allowance).
2. Add the repository **variable** (not secret) `PHOTOS_R2` = `true`.
3. Actions → **Deploy backend** → Run workflow.

Check: the deploy log says "Photos: Cloudflare R2 (zeitmit-photos, EU)". Older photos move over by themselves,
25 an hour.

## 7. Advice on the terms and privacy policy

The website now has full terms (with the withdrawal rules) and a privacy policy for the app, but they were written
without a lawyer. Before taking real money, have someone qualified read them, together with the "lawyer pack". A
free first stop: the founder advice of your local IHK (Chamber of Industry and Commerce).

## 8. Phone checks (on your Android phone)

- **TalkBack:** Settings → Accessibility → TalkBack on. Swipe right through Discover, a profile, the booking flow and
  the companion overview. Every button should say what it does; the heart should say "Save" or "Unsave".
- **Large text:** Settings → Display → font size to the largest. Open the main screens and look for cut-off text.
- **Start time:** close the app fully, then time from the tap to the first screen. Under 5 seconds is good.

Tell me anything that sounds wrong or gets cut off, with a screenshot.

---

## Last: real payments (Stripe)

Parked until everything above is done. What's needed then: Stripe activates your account (business details, ID,
bank account), you put the live key into the `STRIPE_SECRET_KEY` secret, switch on Stripe Connect for companion
payouts (already `on` in `backend/wrangler.toml`; it needs Connect switched on in the Stripe dashboard), and decide the
booking window (card holds last at most 7 days).
