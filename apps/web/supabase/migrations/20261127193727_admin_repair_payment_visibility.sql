-- Allow authorized admins to view repair receipts for reconciliation and
-- operational reporting. Customers and assigned technicians retain the
-- existing row-level access policy.
create policy "Admins read repair receipts for operations"
  on public.repair_payments
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.hashtag_admins a
      where a.user_id = (select auth.uid())
        and a.role in ('owner', 'admin')
    )
  );
