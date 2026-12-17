-- Combine the customer/technician and admin receipt-read rules into one
-- authenticated SELECT policy so Postgres evaluates one permissive policy.
drop policy if exists "Admins read repair receipts for operations" on public.repair_payments;
drop policy if exists "Customers and assigned technicians read repair receipts" on public.repair_payments;

create policy "Customers, assigned technicians, and admins read repair receipts"
  on public.repair_payments
  for select
  to authenticated
  using (
    customer_id = (select auth.uid())
    or technician_id = (select auth.uid())
    or exists (
      select 1
      from public.hashtag_admins a
      where a.user_id = (select auth.uid())
        and a.role in ('owner', 'admin')
    )
  );
