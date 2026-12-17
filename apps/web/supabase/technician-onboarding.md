# Review a HASHTAG technician application

Technicians can create an account and submit an application from `/technician-signup.html`. They may also sign in with an existing HASHTAG customer account to apply. Applicants can read their own application; the owner admin role can review all applications. Creating an account or application does not grant technician access: an active `public.technician_profiles` row is required, and browser clients cannot write to that role table.

In Supabase SQL Editor, review pending applications:

```sql
select user_id, display_name, contact_phone, service_base, created_at
from public.technician_applications
where status = 'pending'
order by created_at;
```

Review applications in `/admin.html`. Approval uses the authorization-checked `public.admin_review_technician_application` RPC, which creates or activates the profile, marks the application, and records the action in `public.admin_audit_log` atomically. The Auth account must use the approved email/password sign-in; there is no shared admin password.

For database-owner recovery only, the equivalent manual transaction is:

```sql
begin;

insert into public.technician_profiles (user_id, display_name, service_base, contact_phone, is_active)
select user_id, display_name, service_base, contact_phone, true
from public.technician_applications
where user_id = 'REPLACE_WITH_AUTH_USER_UUID' and status = 'pending';

update public.technician_applications
set status = 'approved', reviewed_at = now()
where user_id = 'REPLACE_WITH_AUTH_USER_UUID' and status = 'pending';

commit;
```

Use `Visakhapatnam` for the other supported service base. To reject an application, set its status to `rejected` and set `reviewed_at = now()`. To suspend an approved technician, set `is_active = false` on the profile. Never add a technician role to user-editable auth metadata.

Technicians use the separate `/technician-signin.html` page with Supabase email/password authentication. After sign-in, the site checks the protected technician profile before opening `/technician.html`; a customer account may submit an application, but cannot access technician tools unless operations activates a technician profile. The open queue uses a restricted RPC that returns only laptop/issue details, customer call number and PIN. Direct table reads are limited to jobs assigned to that technician; only then can the technician read the full address and call number. Customer names and emails are never included in the technician workspace. Coordinator/reassignment requests are saved as internal job notes and update the customer repair timeline.

## Initial admin account

The production owner account is provisioned separately from schema migrations. After creating and confirming the owner's Supabase Auth account, add its UUID through the SQL Editor:

```sql
insert into public.hashtag_admins (user_id, role)
select id, 'owner'
from auth.users
where lower(email) = lower('REPLACE_WITH_OWNER_EMAIL')
on conflict (user_id) do update set role = 'owner';
```

Do not grant admin access from browser forms or user-editable auth metadata. Admin sign-in uses the account's existing Supabase password; this project does not store or expose a second shared password.

Technician sign-in remains separate from customer sign-in. A pending or rejected application cannot open the dashboard; only operations can activate a profile.

## Set fixed repair prices

No repair amounts were supplied, so the fixed-price catalog starts empty. Until HASHTAG adds approved rates, technicians can submit a custom estimate for customer approval. Add a rate only after deciding the customer-facing amount and service base, for example:

```sql
insert into public.repair_price_catalog (service_base, issue_type, label, fixed_amount, active)
values ('Hyderabad', 'Battery fault', 'Battery replacement labour', REPLACE_WITH_APPROVED_AMOUNT, true);
```

This is a template, not runnable SQL until you replace `REPLACE_WITH_APPROVED_AMOUNT` with the amount HASHTAG approved. Changes are made by the database owner in SQL Editor; technician clients have read-only access to applicable published rates.

The approved technician commission rate is 30% of recorded repair collections. Commission is accrued when a technician records the collected payment and creates its receipt; completing a job without recording a collection does not add commission.
