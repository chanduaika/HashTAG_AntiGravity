-- Admins need a read-only view of estimates, inventory and recorded parts for service oversight.
drop policy if exists "Admins review repair estimates" on public.repair_estimates;
create policy "Admins review repair estimates" on public.repair_estimates for select to authenticated
  using(exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));
drop policy if exists "Admins read service-base parts inventory" on public.repair_parts_inventory;
create policy "Admins read service-base parts inventory" on public.repair_parts_inventory for select to authenticated
  using(exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')));
create index if not exists delivery_pin_coverage_updated_by_idx on public.delivery_pin_coverage(updated_by);
create index if not exists operations_audit_log_actor_id_idx on public.operations_audit_log(actor_id);
create index if not exists repair_part_usage_inventory_id_idx on public.repair_part_usage(inventory_id);
create index if not exists repair_part_usage_technician_id_idx on public.repair_part_usage(technician_id);
create index if not exists service_base_capacity_updated_by_idx on public.service_base_capacity(updated_by);
create index if not exists store_product_stock_updated_by_idx on public.store_product_stock(updated_by);
create index if not exists support_case_attachments_case_id_idx on public.support_case_attachments(case_id);
create index if not exists support_case_attachments_uploaded_by_idx on public.support_case_attachments(uploaded_by);
create index if not exists support_case_messages_author_id_idx on public.support_case_messages(author_id);
create index if not exists support_cases_assigned_admin_id_idx on public.support_cases(assigned_admin_id);
create index if not exists support_cases_order_id_idx on public.support_cases(order_id);
create index if not exists support_cases_repair_request_id_idx on public.support_cases(repair_request_id);
