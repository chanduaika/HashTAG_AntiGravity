alter table public.orders
  add column if not exists confirmed_tax numeric(12,2),
  add column if not exists delivery_charge numeric(12,2);

alter table public.orders drop constraint if exists orders_confirmed_tax_check;
alter table public.orders add constraint orders_confirmed_tax_check check (confirmed_tax is null or confirmed_tax >= 0);
alter table public.orders drop constraint if exists orders_delivery_charge_check;
alter table public.orders add constraint orders_delivery_charge_check check (delivery_charge is null or delivery_charge >= 0);

create or replace function public.record_order_status_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_status_events(order_id, actor_id, event_type, to_status, message)
    values (new.id, auth.uid(), 'order_received', new.order_status, 'Your order request was received. Payment has not been collected.');
    return new;
  end if;

  if new.order_status is distinct from old.order_status then
    insert into public.order_status_events(order_id, actor_id, event_type, from_status, to_status, message)
    values (new.id, auth.uid(), 'status_changed', old.order_status, new.order_status,
      'Order status updated to ' || replace(new.order_status, '_', ' ') || '.');
  end if;

  if (new.confirmed_total is distinct from old.confirmed_total
      or new.confirmed_tax is distinct from old.confirmed_tax
      or new.delivery_charge is distinct from old.delivery_charge)
     and new.confirmed_total is not null
     and new.confirmed_tax is not null
     and new.delivery_charge is not null then
    insert into public.order_status_events(order_id, actor_id, event_type, message)
    values (new.id, auth.uid(), 'quote_confirmed',
      'Final quote confirmed: ₹' || to_char(new.confirmed_total + new.confirmed_tax + new.delivery_charge, 'FM999,999,999,990.00') || ' including tax and delivery.');
  end if;

  if new.payment_status is distinct from old.payment_status and new.payment_status = 'paid' then
    insert into public.order_status_events(order_id, actor_id, event_type, message)
    values (new.id, auth.uid(), 'payment_recorded', 'Payment was recorded as collected at delivery.');
  end if;

  return new;
end;
$$;
revoke all on function public.record_order_status_event() from public, anon, authenticated;
drop trigger if exists orders_status_event_after_update on public.orders;
create trigger orders_status_event_after_update
  after update of order_status, payment_status, confirmed_total, confirmed_tax, delivery_charge on public.orders
  for each row execute function public.record_order_status_event();

drop function if exists public.admin_update_store_order(uuid, text, numeric, boolean);
create function public.admin_update_store_order(
  p_order_id uuid,
  p_new_status text,
  p_confirmed_total numeric default null,
  p_confirmed_tax numeric default null,
  p_delivery_charge numeric default null,
  p_mark_paid boolean default false
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare v_order public.orders%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from public.hashtag_admins a
    where a.user_id = auth.uid() and a.role in ('owner', 'admin')
  ) then raise exception 'Administrator access required' using errcode = '42501'; end if;

  if p_new_status not in ('received', 'confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled') then raise exception 'Invalid order status' using errcode = '22023'; end if;
  if p_confirmed_total is not null and p_confirmed_total <= 0 then raise exception 'Item subtotal must be greater than zero' using errcode = '22023'; end if;
  if p_confirmed_tax is not null and p_confirmed_tax < 0 then raise exception 'Tax cannot be negative' using errcode = '22023'; end if;
  if p_delivery_charge is not null and p_delivery_charge < 0 then raise exception 'Delivery charge cannot be negative' using errcode = '22023'; end if;
  if p_mark_paid and p_new_status <> 'delivered' then raise exception 'Payment can only be recorded when the order is delivered' using errcode = '22023'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found' using errcode = 'P0002'; end if;
  if p_new_status in ('confirmed', 'packed', 'out_for_delivery', 'delivered')
     and (coalesce(p_confirmed_total, v_order.confirmed_total) is null
       or coalesce(p_confirmed_tax, v_order.confirmed_tax) is null
       or coalesce(p_delivery_charge, v_order.delivery_charge) is null) then
    raise exception 'Enter the item subtotal, tax and delivery charge before confirming the order' using errcode = '22023';
  end if;
  if v_order.order_status in ('delivered','cancelled') and p_new_status <> v_order.order_status then raise exception 'Delivered or cancelled orders cannot be reopened' using errcode = '22023'; end if;
  if v_order.order_status = 'received' and p_new_status in ('packed','out_for_delivery','delivered') then raise exception 'Confirm the order and quote before packing' using errcode = '22023'; end if;
  if v_order.order_status = 'confirmed' and p_new_status in ('out_for_delivery','delivered') then raise exception 'Mark the order packed before dispatch' using errcode = '22023'; end if;
  if v_order.order_status = 'packed' and p_new_status = 'delivered' then raise exception 'Mark the order out for delivery before delivery completion' using errcode = '22023'; end if;

  update public.orders
  set order_status = p_new_status,
      confirmed_total = coalesce(p_confirmed_total, confirmed_total),
      confirmed_tax = coalesce(p_confirmed_tax, confirmed_tax),
      delivery_charge = coalesce(p_delivery_charge, delivery_charge),
      payment_status = case when p_mark_paid then 'paid' else payment_status end,
      paid_at = case when p_mark_paid then coalesce(paid_at, now()) else paid_at end,
      updated_at = now()
  where id = p_order_id;
end;
$$;
revoke all on function public.admin_update_store_order(uuid, text, numeric, numeric, numeric, boolean) from public, anon;
grant execute on function public.admin_update_store_order(uuid, text, numeric, numeric, numeric, boolean) to authenticated;
grant update (confirmed_tax, delivery_charge) on public.orders to authenticated;
