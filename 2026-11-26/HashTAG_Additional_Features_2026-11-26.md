# HASHTAG — Additional Feature Proposal

**Date:** 2026-11-26  
**Prepared for:** Founder review  
**Status:** Suggestions only — nothing in this document has been implemented or pushed.

## What this proposal is for

These are additions to consider after the current customer, technician, and admin flows are stable. They build on the decisions already made: laptops first; Hyderabad and Visakhapatnam pilot coverage; order requests with payment on delivery for now; and repair jobs handled through assigned service bases.

## Customer website and app

1. **Order and repair notifications** — in-app and email alerts for order-stage changes, technician assignment, visit scheduling, estimate decisions, and completed work. Each alert links to the matching order or repair ticket.
2. **Delivery coverage checker** — validate the PIN code before checkout, show whether the location is serviceable, and show that the team still confirms stock, delivery charge, and final quote.
3. **Saved devices and warranty timeline** — register a purchased laptop against its order, then show warranty dates, repair history, receipts, and open support actions in one place.
4. **Repair estimate comparison** — show the technician’s itemized labour and parts, the reason for each item, the total, and the approve/decline deadline or current status. Only approved estimates can move to paid repair work.
5. **Support case tracker** — let a customer raise an issue about an order, delivery, warranty, or repair, add evidence, and follow the reply history without losing context.
6. **Product comparison and “find my laptop” guide** — compare verified specifications and explain trade-offs for student, work, programming, and gaming needs. Use confirmed product facts only; mark proposed models and estimated prices clearly until finalized.

## Technician workspace

1. **Work queue with response timers** — sort assigned-base requests by age and urgency, show time remaining against the 24–48-hour contact target, and alert the technician before a request becomes overdue.
2. **Job checklist and evidence prompts** — capture inspection, customer approval, parts used, testing, and completion evidence as structured steps. Block completion when required steps or the receipt are missing.
3. **Parts reservation and usage** — check base stock before quoting, reserve a part when the customer approves, and record the part actually used. Flag a shortage for admin review.
4. **Visit and route planner** — group confirmed visits by day and area, show customer time preferences, and provide an optional map route. Keep the full address visible only to the assigned technician.
5. **Earnings and commission statement** — show recorded receipts, commission rate, amount due, adjustments, and exportable period summaries. Mark the agreed 1% rate as provisional until the business confirms it.
6. **Offline-safe job notes** — preserve unsent notes and checklist updates if a technician temporarily loses connectivity; clearly show which updates are still pending upload.

## Admin dashboard

1. **Live order and service control tower** — show new orders, overdue confirmations, repair requests nearing the contact target, pending estimates, delayed visits, and unresolved customer cases in one prioritized inbox.
2. **Stock and supplier operations** — manage approved models, verified specs, stock by location, supplier lead times, and low-stock alerts. Prevent staff from confirming availability when stock is not verified.
3. **Service-base capacity** — compare open jobs, available technicians, parts, response time, and coverage by Hyderabad or Visakhapatnam; pause or limit new repair requests if capacity is exceeded.
4. **Quote and payment reconciliation** — track estimates sent/approved, order quotes confirmed, COD/UPI-at-delivery amounts recorded, receipts, refunds/cancellations, and commission settlement. Never count an estimate as revenue or a payment as collected before it is recorded.
5. **Customer support and grievance inbox** — assign each case, set a response deadline, attach it to the relevant order or repair, and keep a complete resolution trail.
6. **Change history and access review** — log sensitive actions such as price edits, order-stage changes, payment recording, technician approval/suspension, address access, and refund decisions. Provide an admin-only review screen.
7. **Operational reports** — compare delivery success, order cancellations, first technician response, repair turnaround, repeat repairs, first-visit fixes, customer feedback, stock accuracy, and commission reconciliation by city/base.

## How the features connect

```mermaid
flowchart TD
    C[Customer website / Android app] -->|Order request, address, PIN, chosen delivery payment| O[Order record]
    O -->|Availability and final quote needed| A[Admin order and stock workspace]
    A -->|Confirmed status, itemized quote, delivery progress| C
    O -->|Verified laptop and order history| W[Warranty and saved-device timeline]
    C -->|Repair ticket, issue evidence, time preferences| R[Repair request]
    R -->|Base queue, laptop, PIN and response timer| T[Assigned-base technician]
    T -->|Accept once; full address unlocks only after claim| R
    T -->|Inspection, estimate, visit, parts request| A
    A -->|Price/parts oversight and escalation| T
    T -->|Estimate and status updates| C
    C -->|Approve or decline estimate; customer updates| R
    T -->|Completion checklist and receipt| R
    R -->|Timeline, receipt, rating request| C
    O -->|Order events, collected payment, timestamps| D[Admin metrics and audit history]
    R -->|Repair events, SLA, parts, ratings and receipts| D
    D -->|Capacity, delays, stock and support alerts| A
```

### Shared records and access rules

- **One customer account:** the same login and profile is used on the website and Android app. Orders, saved addresses, devices, support cases, and repair history remain attached to that account.
- **One order timeline:** customer and admin see the same authoritative order status and quote. A payment is recorded as received only after collection is confirmed.
- **One repair ticket:** customer, assigned technician, and admin see role-appropriate parts of the same ticket. Before acceptance, technicians see only the approved queue details; the assigned technician gets the full address after accepting.
- **One estimate decision:** the technician submits an estimate, the customer approves or declines it, and the resulting decision updates the repair status and both dashboards.
- **Audited admin actions:** admin corrections and operational decisions are recorded so support can explain what happened later.

## Suggested implementation order

### Stage A — Reliability and trust

1. Make every page resolve loading into data, a useful empty state, or a recoverable error.
2. Add order/repair notifications and customer support case tracking.
3. Complete policy, contact, grievance, and privacy details before public launch.

### Stage B — Pilot operations

1. Add the admin control tower with response timers and delayed-case alerts.
2. Add technician checklists, parts usage, receipts, and commission statements.
3. Add base capacity controls and PIN-code coverage decisions.

### Stage C — Growth

1. Add customer device/warranty timeline and verified feedback.
2. Add stock/supplier forecasting and route planning based on pilot data.
3. Improve product discovery and comparisons after actual catalog specifications and inventory are confirmed.

## Decisions for tomorrow

- Which three features should be first after the current bugs are cleared?
- Should notifications start in-app only, or in-app plus email?
- Who will confirm serviceable PIN codes, stock, final prices, and the provisional commission rate?
- Should repair capacity limits stop new requests automatically or only alert an admin?
- Which actions should require a second admin confirmation (for example, recording a refund or changing a confirmed quote)?

## Guardrails

- Treat every feature above as a proposal, not an existing capability.
- Do not publish invented laptop specifications, stock, delivery promises, repair prices, or customer reviews as facts.
- Do not expose full customer addresses to unassigned technicians.
- Do not count uncollected COD/UPI-on-delivery orders as revenue.
- Keep email, SMS, online payment, refunds, and push alerts clearly marked unavailable until their providers and business processes are configured.
