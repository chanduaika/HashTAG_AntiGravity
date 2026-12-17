-- Keep the existing role/ownership checks while avoiding duplicate permissive
-- policies for the same authenticated action.
drop policy if exists "Admins read all storefront orders" on public.orders;
drop policy if exists "Customers can read their orders" on public.orders;
create policy "Customers and admins read storefront orders"
  on public.orders for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );

drop policy if exists "Admins update storefront orders" on public.orders;
drop policy if exists "Customers cancel unprocessed unpaid orders" on public.orders;
create policy "Customers cancel orders and admins manage fulfilment"
  on public.orders for update to authenticated
  using (
    (user_id = (select auth.uid()) and order_status in ('received', 'confirmed') and payment_status = 'unpaid')
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  )
  with check (
    (user_id = (select auth.uid()) and order_status = 'cancelled' and payment_status = 'unpaid' and paid_at is null)
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );

drop policy if exists "Admins read service jobs" on public.repair_requests;
drop policy if exists "Customers and assigned active technicians read repair requests" on public.repair_requests;
create policy "Customers technicians and admins read service jobs"
  on public.repair_requests for select to authenticated
  using (
    customer_id = (select auth.uid())
    or (
      assigned_technician_id = (select auth.uid())
      and exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active)
    )
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );

drop policy if exists "Admins read all technician applications" on public.technician_applications;
drop policy if exists "Applicants read only their own application" on public.technician_applications;
create policy "Applicants and admins read technician applications"
  on public.technician_applications for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );

drop policy if exists "Admins read technician directory" on public.technician_profiles;
drop policy if exists "Technicians can read their own active profile" on public.technician_profiles;
create policy "Technicians and admins read technician profiles"
  on public.technician_profiles for select to authenticated
  using (
    (user_id = (select auth.uid()) and is_active)
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );

create index if not exists admin_audit_log_admin_id_idx on public.admin_audit_log(admin_id);
create index if not exists admin_audit_log_target_user_id_idx on public.admin_audit_log(target_user_id);
create index if not exists order_status_events_actor_id_idx on public.order_status_events(actor_id);
create index if not exists repair_estimates_price_catalog_id_idx on public.repair_estimates(price_catalog_id);
create index if not exists repair_estimates_technician_id_idx on public.repair_estimates(technician_id);
create index if not exists repair_evidence_repair_request_id_idx on public.repair_evidence(repair_request_id);
create index if not exists repair_evidence_uploaded_by_idx on public.repair_evidence(uploaded_by);
create index if not exists repair_internal_notes_repair_request_id_idx on public.repair_internal_notes(repair_request_id);
create index if not exists repair_internal_notes_technician_id_idx on public.repair_internal_notes(technician_id);
create index if not exists repair_messages_author_id_idx on public.repair_messages(author_id);
create index if not exists repair_parts_inventory_updated_by_idx on public.repair_parts_inventory(updated_by);
create index if not exists repair_payments_customer_id_idx on public.repair_payments(customer_id);
create index if not exists repair_payments_technician_id_idx on public.repair_payments(technician_id);
create index if not exists repair_ratings_customer_id_idx on public.repair_ratings(customer_id);
create index if not exists repair_ratings_technician_id_idx on public.repair_ratings(technician_id);
create index if not exists repair_updates_repair_request_id_idx on public.repair_updates(repair_request_id);
create index if not exists repair_visit_preferences_customer_id_idx on public.repair_visit_preferences(customer_id);
create index if not exists technician_applications_reviewed_by_idx on public.technician_applications(reviewed_by);
