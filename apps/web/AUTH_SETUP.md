# HASHTAG account setup

## Account behavior

1. Signup saves an email and password in Supabase Auth. The phone number is saved as contact information only.
2. Email confirmation is currently off for testing, so Supabase confirms the account at signup and immediately signs the customer in.
3. Sign-in uses the same email and password. Supabase persists the session in browser storage; the account page's Sign out button clears the current browser session.
4. Customer and technician sign-in pages offer password recovery. The recovery email returns to `/reset-password.html`; the user sets a new password and is sent to the appropriate sign-in page.

Supabase Auth stores passwords securely; this Vite app never writes raw passwords to browser storage or a custom table.

## Supabase settings for this test flow

- In **Authentication → Sign In / Providers → Email**, leave email/password signups enabled and **Confirm email** off.
- Phone authentication is not used. The signup form stores the contact phone in user metadata; it does not send an SMS or allow phone sign-in.
- Email confirmation being off means a person can register an email address they do not own. This is for testing only; turn **Confirm email** back on before public launch and configure a verified email sender.

## Run locally with Vite

This folder is already a Vite multi-page application.

1. Copy `.env.example` to `.env.local` and set the Supabase project URL and publishable key:

   ```text
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

2. From this folder, run:

   ```bash
   npm install
   npm run dev
   ```

3. Open the local address Vite prints (this project's configured address is `http://127.0.0.1:4174/`).

Only the project URL and publishable key belong in `.env.local`. Never put a service-role/secret key or database password in this frontend project.

## Deploy to Vercel

If the Git repository contains this folder at `apps/web`, set Vercel's **Root Directory** to `apps/web`. Use build command `npm run build` and output directory `dist`. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel's project environment variables.

In Supabase **Authentication → URL Configuration**, set the production Site URL and allowed redirect URLs for the deployed site. Add the local development origin and recovery paths to the allowlist, for example:

```text
http://127.0.0.1:4174/**
https://YOUR_DEPLOYED_DOMAIN/**
```

The recovery flow uses the current site's origin and redirects to `/reset-password.html?mode=update`. For custom domains, add that domain to the allowlist too. Password recovery depends on Supabase being able to deliver its recovery email; the built-in sender is limited and is not a production email service.

## Before a public launch

- Re-enable email confirmation and configure production email delivery.
- Test customer, technician, and admin password recovery with the deployed redirect URL and production sender.
- Keep `.env.local` private. Vite embeds `VITE_` values in the built client, so use only the public project URL and publishable key.
- Customer, technician, order, repair, catalog, notification, support, and operations schemas are tracked in `supabase/migrations/`. The current app uses Supabase RLS and role-checked RPCs; apply migrations to any new Supabase environment before deploying there.
- The current Android experience is the installable responsive website/PWA. A separately packaged Android client and Play Store release are not configured in this project.
- Checkout creates real backend order records for the configured pilot flows, but online payment/deposits and automatic refunds are not connected. COD/UPI-on-delivery must not be marked collected until staff records collection.
- Catalog models/specifications/prices are examples until verified against real supplier SKUs; do not publish estimates as confirmed sale offers.
