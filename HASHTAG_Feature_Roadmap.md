# HASHTAG Website & Service Roadmap

**Prepared:** 26 November 2026  
**Purpose:** A practical roadmap for making HASHTAG feel trustworthy, useful, and launch-ready across the customer website, Android app, technician workspace, and admin dashboard.

## The product promise

HASHTAG should be known for laptops that are easy to choose, repair, and keep using. The strongest difference is the combination of transparent laptop details and local repair support, not simply another laptop catalog.

**Launch scope agreed so far:** laptops only; Hyderabad and Visakhapatnam; website and Android app share one account and the same orders/repair history; separate customer, technician, and admin experiences; cash on delivery is available. Keep products, prices, delivery dates, repair promises, and payment behavior truthful. Mark unconfirmed sample models/specs/prices as placeholders until you have real supplier and product information.

## What is already in the project

Based on the current build and our recent fixes, the project already has customer accounts, catalog/category pages, cart and checkout flow, addresses, order history, repair requests and timelines, customer evidence/chat/visit preferences, technician sign-in and repair operations, and an admin workspace for technician approvals and service operations. Recent fixes addressed visit-time forms closing during refresh, technician widgets staying on “Loading…”, and duplicate repair submissions. The inventory permission needed by technician tools was applied with row-level security still enabled.

This is a roadmap, not a claim that every listed feature is fully launch-ready. The current Supabase security review still reports security-definer function warnings and disabled leaked-password protection; review those before inviting real customers or technicians.

## Priorities

### P0 — Do before public launch

1. **Real catalog:** final product names, supported configurations, accurate RAM and SSD labels, processor/GPU models, display, ports, battery information, upgrade limits, weight, warranty, and actual price. Confirm the earlier “ROM”/“RAM” and “512GB RAM” wording; the attached guide uses RAM for memory and SSD for storage, but verify HASHTAG's intended specs before publishing.
2. **Real purchase journey:** product page → configuration → delivery PIN-code check → address → order summary → choose cash on delivery or an enabled online payment option → confirmation → order tracking. Display laptop prices exclusive of taxes as previously agreed; show any applicable taxes and delivery charges separately at checkout, then show the final payable total. State cancellation rules and what happens if delivery is unavailable. If a 20% advance is kept, state clearly whether it applies to COD orders or only to online/advance-payment orders, and explain refund conditions before confirmation.
3. **Live COD, honest online-payment status:** cash on delivery can be a real checkout option without a payment gateway. Create a real order in the backend, show “payment due on delivery,” and mark it paid only after collection is recorded. Keep online UPI/deposit disabled or clearly unavailable until a payment provider and business account are ready. Do not claim money was collected or stock was reserved unless those actions actually happened.
4. **Delivery and support operations:** confirm delivery coverage and service capacity in each launch city; give realistic ETAs; provide customer support and grievance contact details before sales begin.
5. **Security and privacy:** verify Supabase RLS policies, role checks, technician address visibility, storage upload rules, admin access, password reset, session logout, rate limits, backups, and audit history. Resolve the current database security warnings and enable leaked-password protection before launch.
6. **Policies and customer trust:** publish clear warranty, replacement-on-arrival evidence window, cancellations, returns/refunds, repair estimates, privacy, and terms. Get India-specific legal review before taking real orders. Official Indian e-commerce rules call for clear entity/contact information and a grievance mechanism; MeitY has published the DPDP Rules and phased commencement notifications, so check the current requirements and timeline with qualified counsel before launch. [Consumer Protection (E-Commerce) Rules, 2020](https://consumeraffairs.nic.in/sites/default/files/E%20commerce%20rules_0.pdf) · [MeitY: DPDP Rules, 2025](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa?pageTitle=Digital-Personal-Data-Protection-Rules-2025)
7. **Responsive quality:** verify phone, tablet, and desktop layouts; keyboard access; readable contrast; form error messages; slow-network behavior; and that loading, empty, error, and success states are all understandable.

### How the attached specification guide should shape the catalog

The PDF is a brand-neutral guide with 100 example combinations, not 100 verified laptop models and not a price list. Use it to choose questions and compare trade-offs; do not copy its sample specs into HASHTAG's live catalog without supplier/model verification.

| Guide profile | Useful direction for HASHTAG | Check against the agreed plan |
|---|---|---|
| Everyday / student | 14-inch, integrated graphics, practical SSD capacity, and a battery/weight trade-off customers can understand. | Preserve the planned affordable 8GB entry option; the PDF's 24GB/1TB examples are not a requirement for the basic tier. Verify whether memory is soldered and what can be upgraded. |
| Programming / development | Prioritize sustained CPU performance, 16GB or more RAM for heavier workloads, SSD capacity, ports, and cooling; integrated graphics can keep cost and power down. | Keep the planned 15.6-inch direction for developer models. Verify RAM slots, supported maximum, and real sustained-load behavior for each model. |
| Work / office | Integrated graphics, comfortable display, webcam, keyboard, ports, security, and portability matter more than a gaming GPU for most office workloads. | Offer the agreed 14-inch or 15.6-inch choices where real inventory supports them; do not imply every professional needs a high-end configuration. |
| Gaming / performance | Dedicated graphics, GPU wattage/TGP, cooling, power adapter, display refresh rate, and upgrade limits all affect performance. | Keep gaming as a separate 15.6-inch family per the agreed direction. Verify exact GPU, VRAM, and TGP; the guide's 17-inch examples do not override that decision. |
| Long battery / travel | Weight, tested battery life under a stated workload, screen brightness, and charging matter. | Publish runtime only from testing on the actual model; do not treat the guide's sample hours as HASHTAG claims. |
| Creator, CAD/3D, local AI, 2-in-1 | These are useful future filters/families with stronger GPU, display, memory, or hinge needs. | Keep them as later research until demand and supply are known. Touchscreen remains optional on selected lower-cost models; the guide's 360-degree convertibles do not replace the agreed 180-degree hinge on every laptop. |

Before a listing goes live, verify exact CPU model/generation, GPU model/VRAM/TGP where applicable, RAM type and upgradeability, SSD interface/slots, display brightness/colour coverage/refresh rate, battery Wh and tested runtime, charger, ports, cooling under sustained load, weight, warranty, and sale price for that specific SKU.

### P1 — Features that earn customer appreciation

- **Laptop finder:** ask what the customer does (classes, office, programming, gaming), budget, preferred screen size, and portability needs; explain why each recommendation fits.
- **Side-by-side comparison:** compare real models with clear “good for / trade-off” summaries, upgradeability, warranty, and repair cost expectations.
- **Transparent ownership view:** show what is upgradeable, which battery is replaceable by the owner, expected support process, and actual repairability evidence. Avoid unsupported battery-life or durability claims.
- **Helpful product pages:** clear photos, ports, display, charger, box contents, compatibility notes, FAQs, and verified customer reviews when available.
- **Trustworthy order tracking:** concise order cards that expand on click; timeline for confirmed, packed, shipped, out for delivery, delivered, and any issue/refund.
- **Proactive updates:** opt-in email first; add SMS/push notifications only after providers and consent flows are configured.
- **Simple service promise:** explain that 24–48 hours is the target for a technician to contact/visit where available, not an unconditional guarantee. Show the estimate and get customer approval before repair work begins.
- **After-sales care:** repair receipt, service history, warranty dates, troubleshooting guides, and a clear path to reopen support.

## Customer website and Android app

1. **Discovery:** separate Student, Work, Programming, and Gaming pages; strong filters for budget, screen size, weight, RAM/storage, graphics, and upgradeability.
2. **Selection:** product comparison, laptop finder, saved items, stock/availability, delivery PIN-code check, and honest product specs.
3. **Checkout:** saved addresses, add/edit address, delivery estimate, itemized total, cash-on-delivery selection, order confirmation, and cancellation/refund terms before placing the order. Add UPI or a deposit flow only when live payment processing is configured.
4. **Account:** profile, shared website/app login, addresses, compact expandable orders, saved laptops, warranty/product registration, repair history, support, and sign out.
5. **Repair:** request within the agreed one-hour edit window; show what details are visible to technicians; allow issue photos/videos; display status, estimate approval, visit scheduling, chat, receipt, and rating.
6. **Trust:** plain-English warranty and replacement rules; troubleshooting FAQs; contact/support and grievance route; no fabricated reviews or scarcity messages.

## Technician workspace

- **Secure onboarding:** application, admin approval, identity/training checks appropriate to the business, assigned service base, active/suspended state, and role-based access.
- **Fair request queue:** only requests for the assigned base; show laptop/issue, PIN code, and broad area while unclaimed. Use a server-side atomic claim so only one technician wins. Reveal full address and customer phone only to the assigned technician after acceptance.
- **Job workflow:** accepted → contacted → visit scheduled → estimate sent → customer approved → repairing → completed. Store timestamps and an audit trail for every change.
- **Service tools:** availability and shifts, visit preferences, fixed-price list, custom estimate with customer approval, job checklist, notes and evidence, private customer chat, repair guides, parts inventory, receipt/payment method, commission calculation, cancellation/reassignment, and route planning.
- **Performance:** jobs completed, first-response time against the 24–48-hour target, first-visit completion, rework rate, ratings, collected payments, and commission due. Let technicians see how each metric is calculated.
- **Resiliency:** protect unsaved forms from refresh, prevent duplicate actions, show offline/retry state, and avoid leaving dashboard cards on an endless loading indicator.

## Admin dashboard

- **People and access:** review technician applications, approve/reject with a reason, assign bases, suspend/reactivate accounts, manage roles, and keep an audit log.
- **Catalog and orders:** manage product specs, prices, images, stock, orders, delivery status, cancellation/refund cases, and replacement claims.
- **Repair operations:** view all requests, SLA alerts, assignment/reassignment, estimates, customer approvals, parts, service bases, fixed prices, completed jobs, receipts, and commission settlement.
- **Customer care:** support cases, return/warranty decisions, feedback, FAQs/troubleshooting content, and grievance tracking with response deadlines.
- **Controls:** restrict sensitive data by role, require stronger protection for admin accounts, review unusual sign-ins/actions, and export only the reports needed for operations.
- **Business view:** sales, delivery success, cancellation/refund rates, repair demand by city/base, response-time performance, first-visit fix rate, stock accuracy, and customer satisfaction.

## Rollout plan

### Stage 1 — Make the current build dependable

- Confirm every core flow with real Supabase accounts: sign up/sign in/sign out, address save, order persistence, repair request/edit, technician application/approval, technician claim, estimate approval, and admin permissions.
- Resolve security advisor findings; verify RLS and storage policies with customer, technician, and admin roles.
- Remove remaining misleading placeholder copy and make all loading/error/empty states recoverable.
- Confirm all product specs, prices, payment terms, service areas, delivery capabilities, and policy text with the founders.

### Stage 2 — Hyderabad + Visakhapatnam pilot

- Launch a limited, accurate catalog and a controlled number of orders.
- Start with a trained technician roster and clearly defined service boundaries.
- Monitor support closely; collect feedback after delivery and completed repairs.
- Pause or limit new orders if stock, delivery, or repair capacity is exceeded.

### Stage 3 — Improve using evidence

- Fix the top checkout and support drop-off points.
- Add verified reviews, better recommendations, parts planning, route improvements, and automated notifications where they measurably help.
- Expand bases/cities only when service quality and technician capacity are stable.
- Consider mobiles only after laptop sales and service operations are consistently working, as planned.

## Metrics to watch

| Area | Useful measure |
|---|---|
| Shopping | Product-page-to-checkout rate; checkout completion; top search/filter with no results |
| Fulfillment | On-time delivery; failed delivery; cancellation/refund rate |
| Support | First response time; time to resolve; customer satisfaction after support |
| Repairs | Time to technician contact; acceptance time; first-visit fix; repeat repair within 30 days |
| Technicians | Jobs per active technician; schedule adherence; evidence/receipt completion; commission reconciliation |
| Trust | Warranty claim resolution time; replacement-case outcome; review score and response rate |

Measure the baseline first. Set targets after you have enough real orders and repairs to avoid inventing impressive-looking but meaningless goals.

## Ideas to shortlist

1. **“Find my laptop” quiz** based on tasks, budget, and portability.
2. **Repairability information card** with measurable details: replaceable parts, upgrade limits, parts availability, and published common repair prices.
3. **HASHTAG Care timeline** that keeps purchase, warranty, and repairs together in the customer account.
4. **Campus/workplace service days** once enough customers in one area request service.
5. **Student-friendly upgrade path** showing the lowest sensible configuration now and compatible upgrades later.
6. **Repair status share link** for a customer to share with a parent/office contact without exposing the full account.
7. **Verified service feedback** only after a completed order or repair, with a company response to low ratings.

## Founder decisions still needed before real launch

- Final actual laptop lineup and verified specifications (especially RAM versus storage wording), supplier/stock process, and sale prices.
- Whether COD is full payment at delivery or requires the previously discussed 20% advance, and whether the 20% advance/refund option is offered separately. Define when a COD order becomes confirmed and whether/when stock is reserved.
- Delivery provider, charges, cutoff times, and serviceable PIN codes in both cities.
- Final cancellation, return, replacement, and warranty policy text.
- Repair pricing, technician pay/commission rules, parts sourcing, and escalation process.
- Customer-support and grievance contact details.
- Whether the first pilot uses a restricted product/order volume while operations are tested.

*This is a product and operations roadmap, not legal advice. Get qualified India-specific review of consumer, privacy, tax, warranty, and payment requirements before accepting live orders.*
