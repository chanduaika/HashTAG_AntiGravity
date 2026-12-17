-- Verify and reserve real catalog quantities exactly once when an order is confirmed.
create or replace function public.admin_update_order_details_v2(
  p_order_id uuid,p_new_status text,p_confirmed_total numeric,p_confirmed_tax numeric,p_delivery_charge numeric,
  p_mark_paid boolean,p_payment_method text,p_shipping_address jsonb,p_customer_note text
) returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_item jsonb; v_product public.store_products%rowtype; v_stock public.store_product_stock%rowtype; v_city text;
begin
  if auth.uid() is null or not exists(select 1 from public.hashtag_admins a where a.user_id=auth.uid() and a.role in ('owner','admin')) then raise exception 'Administrator access required' using errcode='42501'; end if;
  if p_new_status not in ('received','confirmed','packed','out_for_delivery','delivered','cancelled') then raise exception 'Invalid order status' using errcode='22023'; end if;
  if p_payment_method not in ('upi_on_delivery','cash_on_delivery') then raise exception 'Invalid payment method' using errcode='22023'; end if;
  if p_confirmed_total is not null and p_confirmed_total<=0 then raise exception 'Item subtotal must be greater than zero' using errcode='22023'; end if;
  if p_confirmed_tax is not null and p_confirmed_tax<0 then raise exception 'Tax rate cannot be negative' using errcode='22023'; end if;
  if p_delivery_charge is not null and p_delivery_charge<0 then raise exception 'Delivery charge cannot be negative' using errcode='22023'; end if;
  if p_mark_paid and p_new_status<>'delivered' then raise exception 'Payment can only be recorded when the order is delivered' using errcode='22023'; end if;
  if jsonb_typeof(p_shipping_address)<>'object' or coalesce(length(trim(p_shipping_address->>'recipient_name')),0)<2 or coalesce(length(trim(p_shipping_address->>'phone')),0)<8 or coalesce(length(trim(p_shipping_address->>'address_line1')),0)<5 or coalesce(p_shipping_address->>'postal_code','') !~ '^[0-9]{6}$' or not ((p_shipping_address->>'city'='Hyderabad' and p_shipping_address->>'state'='Telangana') or (p_shipping_address->>'city'='Visakhapatnam' and p_shipping_address->>'state'='Andhra Pradesh')) then raise exception 'Enter a valid delivery address in a supported city' using errcode='22023'; end if;
  if length(coalesce(p_customer_note,''))>1200 then raise exception 'Customer note is too long' using errcode='22023'; end if;
  select * into v_order from public.orders where id=p_order_id and archived_at is null for update;
  if not found then raise exception 'Active order not found' using errcode='P0002'; end if;
  if p_new_status in ('confirmed','packed','out_for_delivery','delivered') and (coalesce(p_confirmed_total,v_order.confirmed_total) is null or coalesce(p_confirmed_tax,v_order.confirmed_tax) is null or coalesce(p_delivery_charge,v_order.delivery_charge) is null) then raise exception 'Enter item subtotal, tax and delivery charge before confirming the order' using errcode='22023'; end if;
  if p_new_status='confirmed' and v_order.order_status='received' then
    v_city:=p_shipping_address->>'city';
    if jsonb_array_length(v_order.items)=0 then raise exception 'This order has no items to verify'; end if;
    for v_item in select value from jsonb_array_elements(v_order.items) loop
      select * into v_product from public.store_products p where p.catalog_key=v_item->>'product_id' or p.slug=v_item->>'product_id' or p.id::text=v_item->>'product_id' limit 1;
      if not found then raise exception 'A product in this order is no longer in the verified catalog. Review stock before confirming.'; end if;
      select * into v_stock from public.store_product_stock s where s.product_id=v_product.id and s.city=v_city and s.verified for update;
      if not found then raise exception 'Stock is not verified for % in %. Update Stock & suppliers before confirming.',v_product.name,v_city; end if;
      if v_stock.quantity<coalesce((v_item->>'quantity')::integer,1) then raise exception 'Insufficient verified stock for % in %.',v_product.name,v_city; end if;
      update public.store_product_stock set quantity=quantity-coalesce((v_item->>'quantity')::integer,1),updated_by=auth.uid(),updated_at=now() where id=v_stock.id;
    end loop;
  elsif p_new_status in ('packed','out_for_delivery','delivered') and not v_order.stock_verified then
    raise exception 'This order has no verified stock reservation. Review stock before advancing it.';
  elsif p_new_status='cancelled' and v_order.stock_verified and v_order.order_status in ('confirmed','packed','out_for_delivery') then
    v_city:=coalesce(v_order.shipping_address->>'city',p_shipping_address->>'city');
    for v_item in select value from jsonb_array_elements(v_order.items) loop
      select * into v_product from public.store_products p where p.catalog_key=v_item->>'product_id' or p.slug=v_item->>'product_id' or p.id::text=v_item->>'product_id' limit 1;
      if found then update public.store_product_stock set quantity=quantity+coalesce((v_item->>'quantity')::integer,1),updated_by=auth.uid(),updated_at=now() where product_id=v_product.id and city=v_city; end if;
    end loop;
  end if;
  if v_order.order_status in ('delivered','cancelled') and p_new_status<>v_order.order_status then raise exception 'Delivered or cancelled orders cannot be reopened'; end if;
  if v_order.order_status='received' and p_new_status in ('packed','out_for_delivery','delivered') then raise exception 'Confirm the order and quote before packing'; end if;
  if v_order.order_status='confirmed' and p_new_status in ('out_for_delivery','delivered') then raise exception 'Mark the order packed before dispatch'; end if;
  if v_order.order_status='packed' and p_new_status='delivered' then raise exception 'Mark the order out for delivery before delivery completion'; end if;
  update public.orders set order_status=p_new_status,confirmed_total=coalesce(p_confirmed_total,confirmed_total),confirmed_tax=coalesce(p_confirmed_tax,confirmed_tax),delivery_charge=coalesce(p_delivery_charge,delivery_charge),payment_method=p_payment_method,shipping_address=p_shipping_address,customer_note=coalesce(p_customer_note,''),payment_status=case when p_mark_paid then 'paid' else payment_status end,paid_at=case when p_mark_paid then coalesce(paid_at,now()) else paid_at end,stock_verified=(p_new_status in ('confirmed','packed','out_for_delivery','delivered')),stock_verified_at=case when p_new_status in ('confirmed','packed','out_for_delivery','delivered') then coalesce(stock_verified_at,now()) else null end,updated_at=now() where id=p_order_id;
  insert into public.store_admin_audit(actor_id,action,target_type,target_id,details) values(auth.uid(),'order_updated','order',p_order_id,jsonb_build_object('status',p_new_status,'payment_method',p_payment_method,'stock_verified',p_new_status in ('confirmed','packed','out_for_delivery','delivered')));
end; $$;
revoke all on function public.admin_update_order_details_v2(uuid,text,numeric,numeric,numeric,boolean,text,jsonb,text) from public,anon;
grant execute on function public.admin_update_order_details_v2(uuid,text,numeric,numeric,numeric,boolean,text,jsonb,text) to authenticated;
