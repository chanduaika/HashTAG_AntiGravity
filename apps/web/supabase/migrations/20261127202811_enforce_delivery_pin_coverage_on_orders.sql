drop policy if exists "Customers can place unpaid orders for themselves" on public.orders;

create policy "Customers can place unpaid orders for themselves"
  on public.orders
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and order_status = 'received'
    and payment_status = 'unpaid'
    and price_basis = 'estimate'
    and jsonb_typeof(shipping_address) = 'object'
    and coalesce(length(trim(shipping_address->>'recipient_name')), 0) >= 2
    and coalesce(shipping_address->>'phone', '') ~ '^[+0-9 ()-]{8,20}$'
    and coalesce(length(trim(shipping_address->>'address_line1')), 0) >= 5
    and coalesce(shipping_address->>'postal_code', '') ~ '^[0-9]{6}$'
    and (
      (shipping_address->>'city' = 'Hyderabad' and shipping_address->>'state' = 'Telangana')
      or (shipping_address->>'city' = 'Visakhapatnam' and shipping_address->>'state' = 'Andhra Pradesh')
    )
    and (
      not exists (
        select 1
        from public.delivery_pin_coverage
        where delivery_enabled
      )
      or exists (
        select 1
        from public.delivery_pin_coverage as coverage
        where coverage.delivery_enabled
          and coverage.postal_code = shipping_address->>'postal_code'
          and coverage.city = shipping_address->>'city'
          and coverage.state = shipping_address->>'state'
      )
    )
  );
