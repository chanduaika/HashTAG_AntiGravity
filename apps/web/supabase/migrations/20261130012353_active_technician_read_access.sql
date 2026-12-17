-- Enforce technician suspension at the database read boundary.
-- The app signs suspended technicians out, but an existing JWT remains valid;
-- every repair-data policy therefore checks the active technician profile.

create or replace function private.can_access_repair_evidence_object(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1 from public.repair_requests r
      where r.id::text = (storage.foldername(p_object_name))[1]
        and r.customer_id = (select auth.uid())
    )
    or exists (
      select 1 from public.repair_requests r
      join public.technician_profiles tp on tp.user_id = (select auth.uid()) and tp.is_active
      where r.id::text = (storage.foldername(p_object_name))[1]
        and r.assigned_technician_id = tp.user_id
    )
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner','admin')
    );
$$;

drop policy if exists "Customers assigned technicians and admins read repair estimates" on public.repair_estimates;
create policy "Customers assigned technicians and admins read repair estimates"
on public.repair_estimates for select to authenticated
using (
  exists (
    select 1 from public.repair_requests r
    where r.id = repair_estimates.repair_request_id
      and (
        r.customer_id = (select auth.uid())
        or (r.assigned_technician_id = (select auth.uid()) and exists (
          select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active
        ))
      )
  )
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Customers and assigned technicians read repair evidence" on public.repair_evidence;
create policy "Customers and assigned technicians read repair evidence"
on public.repair_evidence for select to authenticated
using (
  exists (select 1 from public.repair_requests r where r.id = repair_evidence.repair_request_id and r.customer_id = (select auth.uid()))
  or exists (
    select 1 from public.repair_requests r
    join public.technician_profiles tp on tp.user_id = (select auth.uid()) and tp.is_active
    where r.id = repair_evidence.repair_request_id and r.assigned_technician_id = tp.user_id
  )
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Only the assigned technician reads internal notes" on public.repair_internal_notes;
create policy "Only the assigned technician reads internal notes"
on public.repair_internal_notes for select to authenticated
using (
  (technician_id = (select auth.uid()) and exists (
    select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active
  ))
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Repair participants read chat messages" on public.repair_messages;
create policy "Repair participants read chat messages"
on public.repair_messages for select to authenticated
using (
  exists (
    select 1 from public.repair_requests r
    where r.id = repair_messages.repair_request_id and r.customer_id = (select auth.uid())
  )
  or exists (
    select 1 from public.repair_requests r
    join public.technician_profiles tp on tp.user_id = (select auth.uid()) and tp.is_active
    where r.id = repair_messages.repair_request_id and r.assigned_technician_id = tp.user_id
  )
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Assigned technicians and admins read repair reservations" on public.repair_part_reservations;
create policy "Assigned technicians and admins read repair reservations"
on public.repair_part_reservations for select to authenticated
using (
  (technician_id = (select auth.uid()) and exists (
    select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active
  ))
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Assigned technicians and admins read part usage" on public.repair_part_usage;
create policy "Assigned technicians and admins read part usage"
on public.repair_part_usage for select to authenticated
using (
  (technician_id = (select auth.uid()) and exists (
    select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active
  ))
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Customers, assigned technicians, and admins read repair receipt" on public.repair_payments;
create policy "Customers, assigned technicians, and admins read repair receipt"
on public.repair_payments for select to authenticated
using (
  customer_id = (select auth.uid())
  or (technician_id = (select auth.uid()) and exists (
    select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active
  ))
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Technicians can read active prices for their base" on public.repair_price_catalog;
create policy "Technicians can read active prices for their base"
on public.repair_price_catalog for select to authenticated
using (
  (active and exists (
    select 1 from public.technician_profiles tp
    where tp.user_id = (select auth.uid()) and tp.is_active and tp.service_base = repair_price_catalog.service_base
  ))
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Customers and assigned technicians can read ratings" on public.repair_ratings;
create policy "Customers and assigned technicians can read ratings"
on public.repair_ratings for select to authenticated
using (
  customer_id = (select auth.uid())
  or (technician_id = (select auth.uid()) and exists (
    select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active
  ))
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Customers read their own repair updates" on public.repair_updates;
create policy "Customers read their own repair updates"
on public.repair_updates for select to authenticated
using (
  owner_id = (select auth.uid())
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Repair participants read visit preferences" on public.repair_visit_preferences;
create policy "Repair participants read visit preferences"
on public.repair_visit_preferences for select to authenticated
using (
  exists (
    select 1 from public.repair_requests r
    where r.id = repair_visit_preferences.repair_request_id and r.customer_id = (select auth.uid())
  )
  or exists (
    select 1 from public.repair_requests r
    join public.technician_profiles tp on tp.user_id = (select auth.uid()) and tp.is_active
    where r.id = repair_visit_preferences.repair_request_id and r.assigned_technician_id = tp.user_id
  )
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Assigned technicians and admins read visit records" on public.repair_visit_records;
create policy "Assigned technicians and admins read visit records"
on public.repair_visit_records for select to authenticated
using (
  (technician_id = (select auth.uid()) and exists (
    select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active
  ))
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Technicians and admins read commission adjustments" on public.technician_commission_adjustments;
create policy "Technicians and admins read commission adjustments"
on public.technician_commission_adjustments for select to authenticated
using (
  (technician_id = (select auth.uid()) and exists (
    select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active
  ))
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);

drop policy if exists "Technicians and admins read commission settlements" on public.technician_commission_settlements;
create policy "Technicians and admins read commission settlements"
on public.technician_commission_settlements for select to authenticated
using (
  (technician_id = (select auth.uid()) and exists (
    select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active
  ))
  or exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin'))
);
