alter table public.orders
  add column if not exists confirmed_total numeric(12,2),
  add column if not exists paid_at timestamptz;

alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders
  add constraint orders_payment_status_check
  check (payment_status in ('unpaid', 'paid'));
alter table public.orders drop constraint if exists orders_confirmed_total_check;
alter table public.orders
  add constraint orders_confirmed_total_check
  check (confirmed_total is null or confirmed_total > 0);
alter table public.orders drop constraint if exists orders_paid_at_consistent_check;
alter table public.orders
  add constraint orders_paid_at_consistent_check
  check (
    (payment_status = 'unpaid' and paid_at is null)
    or (payment_status = 'paid' and paid_at is not null and order_status = 'delivered')
  );

create table if not exists public.order_status_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('order_received', 'status_changed', 'quote_confirmed', 'payment_recorded')),
  from_status text,
  to_status text,
  message text not null check (length(message) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists order_status_events_order_created_idx
  on public.order_status_events(order_id, created_at desc);
alter table public.order_status_events enable row level security;
revoke all on public.order_status_events from anon, authenticated;
grant select on public.order_status_events to authenticated;
drop policy if exists "Customers and admins read order events" on public.order_status_events;
create policy "Customers and admins read order events"
  on public.order_status_events for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_status_events.order_id
        and (
          o.user_id = (select auth.uid())
          or exists (
            select 1 from public.hashtag_admins a
            where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
          )
        )
    )
  );

drop policy if exists "Admins read all storefront orders" on public.orders;
create policy "Admins read all storefront orders"
  on public.orders for select to authenticated
  using (
    exists (
      select 1 from public.hashtag_admins a
      where a.user_id = (select auth.uid()) and a.role in ('owner', 'admin')
    )
  );
drop policy if exists "Admins update storefront orders" on public.orders;
create policy "Admins update storefront orders"
  on public.orders for update to authenticated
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
grant update (order_status, payment_status, paid_at, confirmed_total, updated_at)
  on public.orders to authenticated;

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
    values (
      new.id,
      auth.uid(),
      'status_changed',
      old.order_status,
      new.order_status,
      'Order status updated to ' || replace(new.order_status, '_', ' ') || '.'
    );
  end if;

  if new.confirmed_total is distinct from old.confirmed_total and new.confirmed_total is not null then
    insert into public.order_status_events(order_id, actor_id, event_type, message)
    values (new.id, auth.uid(), 'quote_confirmed', 'HASHTAG confirmed the order total at ₹' || to_char(new.confirmed_total, 'FM999,999,999,990.00') || '.');
  end if;

  if new.payment_status is distinct from old.payment_status and new.payment_status = 'paid' then
    insert into public.order_status_events(order_id, actor_id, event_type, message)
    values (new.id, auth.uid(), 'payment_recorded', 'Payment was recorded as collected at delivery.');
  end if;

  return new;
end;
$$;
revoke all on function public.record_order_status_event() from public, anon, authenticated;
drop trigger if exists orders_status_event_after_insert on public.orders;
create trigger orders_status_event_after_insert
  after insert on public.orders
  for each row execute function public.record_order_status_event();
drop trigger if exists orders_status_event_after_update on public.orders;
create trigger orders_status_event_after_update
  after update of order_status, payment_status, confirmed_total on public.orders
  for each row execute function public.record_order_status_event();

create or replace function public.admin_update_store_order(
  p_order_id uuid,
  p_new_status text,
  p_confirmed_total numeric default null,
  p_mark_paid boolean default false
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from public.hashtag_admins a
    where a.user_id = auth.uid() and a.role in ('owner', 'admin')
  ) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  if p_new_status not in ('received', 'confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled') then
    raise exception 'Invalid order status' using errcode = '22023';
  end if;
  if p_confirmed_total is not null and p_confirmed_total <= 0 then
    raise exception 'Confirmed total must be greater than zero' using errcode = '22023';
  end if;
  if p_new_status = 'confirmed' and p_confirmed_total is null then
    raise exception 'Enter the confirmed total before confirming the order' using errcode = '22023';
  end if;
  if p_mark_paid and p_new_status <> 'delivered' then
    raise exception 'Payment can only be recorded when the order is delivered' using errcode = '22023';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.order_status in ('delivered', 'cancelled') and p_new_status <> v_order.order_status then
    raise exception 'Delivered or cancelled orders cannot be reopened' using errcode = '22023';
  end if;
  if v_order.order_status = 'received' and p_new_status in ('packed', 'out_for_delivery', 'delivered') then
    raise exception 'Confirm the order and price before packing' using errcode = '22023';
  end if;
  if v_order.order_status = 'confirmed' and p_new_status in ('out_for_delivery', 'delivered') then
    raise exception 'Mark the order packed before dispatch' using errcode = '22023';
  end if;
  if v_order.order_status = 'packed' and p_new_status = 'delivered' then
    raise exception 'Mark the order out for delivery before delivery completion' using errcode = '22023';
  end if;
  if p_new_status in ('packed', 'out_for_delivery', 'delivered')
     and coalesce(p_confirmed_total, v_order.confirmed_total) is null then
    raise exception 'Confirm the final total before fulfilment' using errcode = '22023';
  end if;
  if p_mark_paid and p_confirmed_total is null and v_order.confirmed_total is null then
    raise exception 'Confirm the final total before recording payment' using errcode = '22023';
  end if;

  update public.orders
  set order_status = p_new_status,
      confirmed_total = coalesce(p_confirmed_total, confirmed_total),
      payment_status = case when p_mark_paid then 'paid' else payment_status end,
      paid_at = case when p_mark_paid then coalesce(paid_at, now()) else paid_at end,
      updated_at = now()
  where id = p_order_id;
end;
$$;
revoke all on function public.admin_update_store_order(uuid, text, numeric, boolean) from public, anon;
grant execute on function public.admin_update_store_order(uuid, text, numeric, boolean) to authenticated;
