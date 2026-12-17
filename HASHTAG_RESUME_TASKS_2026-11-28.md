# HASHTAG — Remaining Work to Resume

**Saved:** 28 November 2026  
**Project:** `C:\Users\chandu\Desktop\HashTAG\repo_sync\apps\web`  
**Git:** Do not push. Keep the work local until Chandu approves.

## Current verified state

- The Vite production build succeeds; current syntax checks pass for auth, repair, Vite config, and the service worker.
- The service-worker cache is v15, and its precache manifest has 10 assets with no missing files.
- Customer and technician password recovery pages/links are implemented. Their build is verified, but real email delivery and recovery links have not been tested against Supabase sender/redirect settings.
- The live Supabase project had no health-advisor findings at the last audit. Local migrations are reflected in the project’s history through `20261130012353_active_technician_read_access`.
- A suspension-read gap was found and fixed in that migration: active status is now required for technician reads of assigned repair data/storage; admin read access was added to the operational repair tables used by the admin workspace. Database migration application and advisor checks are verified, but role-by-role browser testing remains outstanding.
- The security advisor reports 27 authenticated-callable `SECURITY DEFINER` functions and leaked-password protection disabled. A read-only audit found no public tables with RLS disabled and no anonymous-executable `SECURITY DEFINER` functions. This does not replace a full role-by-role security test.
- The performance advisor reports unused-index information only; do not remove indexes based on the new database’s low traffic.
- No changes have been pushed to Git.

## Ten remaining task groups

1. **Customer end-to-end verification:** test account creation, sign-in/sign-out, profile/contact, saved addresses, cart synchronization, PIN coverage, checkout, order history/status/cancellation, repair request and its one-hour edit limit, visit preferences, evidence, chat, estimate approval, receipts, saved devices/warranty, and support cases using real test accounts.
2. **Technician end-to-end verification:** test application, admin approval, sign-in, base-scoped queue, atomic one-technician claim, address privacy before/after claim, workflow transitions, estimates, customer approval, scheduling, evidence/checklist, parts reservation, payments/receipts, commission, reassignment, and availability.
3. **Admin end-to-end verification:** test overview/revenue calculations, order edits and status updates, product add/edit/archive and discounts, stock verification, technician approvals/suspension, service/support/coverage queues, and audit history.
4. **Cross-page quality pass:** inspect customer, technician, and admin pages at phone/tablet/desktop sizes; check keyboard/focus and contrast; confirm every loading state ends in data, empty state, or recoverable error. Browser-level visual verification remains outstanding.
5. **Security completion:** the suspended-technician read-policy gap is fixed. Continue reviewing the 27 advisor warnings individually against their authorization checks and RLS policies without breaking legitimate RPC workflows. Leaked-password protection remains disabled; change that live Auth setting only after Chandu explicitly approves.
6. **Customer and technician password recovery:** implementation is complete locally. Verify reset email delivery, the Supabase redirect allowlist, expired-link handling, password update, and subsequent customer/technician login using test accounts.
7. **Customer notifications:** in-app notifications are connected; configure and verify email/push notifications only after the sender/provider, consent, and delivery settings are ready.
8. **Real catalog:** verify the 100 guide combinations against actual supplier SKUs, correct specifications/upgradeability and availability, and replace all fictional estimates with approved prices/photos before sales. The current examples/prices must remain clearly marked as estimates.
9. **Launch operations and trust:** confirm serviceable PIN codes, delivery coverage/charges/ETAs, repair staffing/capacity, customer support and grievance contacts, and final cancellation, replacement, warranty, refund, privacy, and terms text; obtain India-specific legal review before live sales.
10. **Android release path:** current deliverable is a responsive website/PWA, not a separately packaged Play Store Android app. Choose and build the production Android distribution path, then verify the shared account and data with the website.

## Decisions / external setup to revisit

- Business approval is still needed before enabling Supabase leaked-password protection.
- Real mail sending may need verified domain/provider configuration; do not promise reset or transactional email until confirmed.
- Actual catalog, pricing, tax treatment, delivery operations, support contacts, and final business policies need founder/supplier confirmation.
- Online payment/deposit and automatic refunds remain unavailable; COD/UPI-on-delivery is recorded only after collection is confirmed.

## Resume instruction

When Chandu says **“resume”**, inspect the current files and Supabase state first, continue this checklist in order, fix verified issues, run appropriate checks, and keep all changes local. Do not start over or push to Git.

## Resume update — 30 November 2026

- Rechecked the live Supabase security policies and table grants. `repair_payments` has `SELECT` for `authenticated`; row-level policy restricts receipts to the customer, the active technician who recorded/owns the job, or an admin. The prior screenshot’s permission denial predates this current database state.
- Rechecked Supabase advisors: health findings are clear. Security advisor still reports 27 authenticated-callable `SECURITY DEFINER` functions. Reviewed their auth/ownership patterns and verified none are executable by `anon`; retain the warning for continued review rather than disabling required RPCs blindly. Leaked-password protection is still disabled and remains unchanged pending the founder’s explicit approval.
- Fixed the default white browser chrome on admin dashboard text-link buttons by resetting button background, border and padding in the shared stylesheet. Bumped the service-worker cache to v16 so the corrected UI replaces cached assets.
- Rebuilt after the UI fix; Vite build and JS syntax checks pass. Precache manifest has 10 assets and all 10 are present.
- Still no browser-role end-to-end sign-in/checkout/repair test has been completed; no claim that the full live journey is verified. Do not push.

## Runtime / security review — 30 November 2026 (continued)

- The Vite dev process on `http://127.0.0.1:4175/` starts and its session remains live, but shell HTTP probes are denied by the environment and the in-app browser reports `ERR_CONNECTION_TIMED_OUT`. No page-level visual or interactive assertions were completed; do not count this as a website E2E pass.
- Live trigger metadata confirms `guard_active_assigned_technician_write` protects technician writes to repair estimates, evidence, internal notes, messages, part reservations, part usage, payments and visit records; repair-request writes also use the active-technician guard. This supplies the active-state check for the SECURITY DEFINER workflows that rely on those table writes.
- Continue with browser role tests once localhost preview access works. Keep the app build and policy-metadata checks separate from end-to-end claims.
