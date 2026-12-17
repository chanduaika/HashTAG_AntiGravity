-- Consolidate overlapping SELECT policies without changing which users can
-- read each row. Separate anonymous catalog/PIN reads from authenticated
-- role-aware reads, and keep admin write privileges operation-specific.

-- Delivery PIN coverage
drop policy if exists "Admins manage delivery PIN coverage" on public.delivery_pin_coverage;
drop policy if exists "Public can check active delivery PIN coverage" on public.delivery_pin_coverage;
create policy "Public can check active delivery PIN coverage"
  on public.delivery_pin_coverage for select to anon
  using (delivery_enabled);
create policy "Authenticated can read delivery PIN coverage"
  on public.delivery_pin_coverage for select to authenticated
  using (
    delivery_enabled
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );
create policy "Admins add delivery PIN coverage"
  on public.delivery_pin_coverage for insert to authenticated
  with check (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );
create policy "Admins update delivery PIN coverage"
  on public.delivery_pin_coverage for update to authenticated
  using (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  )
  with check (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );
create policy "Admins delete delivery PIN coverage"
  on public.delivery_pin_coverage for delete to authenticated
  using (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );

-- Repair estimates: customers, assigned technicians, and admins share one
-- role-aware SELECT rule, avoiding overlapping permissive policies.
drop policy if exists "Admins review repair estimates" on public.repair_estimates;
drop policy if exists "Customers and assigned technicians can read repair estimates" on public.repair_estimates;
create policy "Customers assigned technicians and admins read repair estimates"
  on public.repair_estimates for select to authenticated
  using (
    exists (
      select 1 from public.repair_requests r
      where r.id = repair_estimates.repair_request_id
        and (r.customer_id = (select auth.uid()) or r.assigned_technician_id = (select auth.uid()))
    )
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );

-- Inventory: assigned-base technicians and admins can read, with write access
-- remaining scoped to the existing technician/admin write policies.
drop policy if exists "Admins read service-base parts inventory" on public.repair_parts_inventory;
drop policy if exists "Technicians can read inventory at their base" on public.repair_parts_inventory;
create policy "Admins and base technicians read parts inventory"
  on public.repair_parts_inventory for select to authenticated
  using (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
    or exists (
      select 1 from public.technician_profiles tp
      where tp.user_id = (select auth.uid()) and tp.is_active
        and tp.service_base = repair_parts_inventory.service_base
    )
  );

-- Products: anonymous users see active catalog items; signed-in users see
-- active items, while admins can also see archived/inactive items.
drop policy if exists "Admins manage store products" on public.store_products;
drop policy if exists "Anyone can read active store products" on public.store_products;
create policy "Anyone can read active store products"
  on public.store_products for select to anon
  using (is_active);
create policy "Authenticated read active products or admin catalog"
  on public.store_products for select to authenticated
  using (
    is_active
    or exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );
create policy "Admins add store products"
  on public.store_products for insert to authenticated
  with check (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );
create policy "Admins update store products"
  on public.store_products for update to authenticated
  using (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  )
  with check (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );
create policy "Admins delete store products"
  on public.store_products for delete to authenticated
  using (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );
