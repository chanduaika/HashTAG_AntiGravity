alter table public.repair_requests
  add constraint repair_requests_customer_phone_format_check
  check (
    customer_phone = ''
    or (
      customer_phone ~ '^[+0-9 ()-]{8,20}$'
      and length(regexp_replace(customer_phone, '[^0-9]', '', 'g')) between 8 and 15
    )
  );

drop policy if exists "Customers can submit their own repair requests" on public.repair_requests;
create policy "Customers can submit their own repair requests"
  on public.repair_requests for insert to authenticated
  with check (
    customer_id = (select auth.uid())
    and status = 'new'
    and assigned_technician_id is null
    and accepted_at is null
    and customer_phone ~ '^[+0-9 ()-]{8,20}$'
    and length(regexp_replace(customer_phone, '[^0-9]', '', 'g')) between 8 and 15
  );
