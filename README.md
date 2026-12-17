# HASHTAG

HASHTAG is a proposed Indian laptop brand focused on repairability, accessible pricing, premium design, and transparent after-sales service.

This repository is the planning and implementation home for the HASHTAG ecommerce website and Android app. Both platforms are intended to share customer accounts, product catalog, orders, wishlist, warranty details, and repair records.

## Product direction

- **Customer groups:** Students, working professionals, programmers, and gamers.
- **Draft product tiers:** `#basic`, `#median`, `#power`, and `#ultraPower`.
- **Website:** Responsive ecommerce experience for India.
- **App:** Android first; the website serves iPhone users initially.
- **Initial order cities:** Hyderabad and Visakhapatnam.
- **Repair rollout:** Begin with one major-city base (Hyderabad assumed), then add other cities as trained technicians and operations are ready.
- **Design:** Youthful and premium, using a dark graphite/navy palette with electric teal accents. Logo concept is pending.

## Implementation direction

The planned system includes customer registration with email and phone verification, password login, product browsing, ready-made configurations, checkout, order tracking, repair requests, estimates and approvals, warranty information, and an administrative dashboard for staff.

Checkout remains a non-payment preview. Website signup/sign-in is wired to Supabase Auth but stays disabled until a dedicated HASHTAG project and email/SMS delivery providers are configured. No account details are submitted while the project keys are missing. The customer-facing payment plan is 20% UPI advance and the remaining 80% at delivery by UPI or cash.

## Local website and account setup

The website is in [`apps/web`](./apps/web). Follow [AUTH_SETUP.md](./apps/web/AUTH_SETUP.md) to connect a dedicated Supabase project, configure email and phone verification, and run the local preview. The flow verifies email and phone on one Auth user before password setup; later sign-in accepts either verified contact plus the password.

## Planning document

See [HASHTAG Product Brief and Sitemap](./HASHTAG_Product_Brief_and_Sitemap.md) for the detailed product requirements, pages, customer journeys, service model, open decisions, and implementation scope.

## Important planning note

Laptop names and specifications in the brief are examples, not final manufacturing commitments. Final processors, graphics, prices, supplier choices, delivery rules, and service pricing must be validated before a live sales launch.
