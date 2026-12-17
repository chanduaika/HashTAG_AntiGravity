drop policy if exists "Customers cancel unprocessed unpaid orders" on public.orders;
create policy "Customers cancel unprocessed unpaid orders"
  on public.orders for update to authenticated
  using (
    user_id = (select auth.uid())
    and order_status in ('received', 'confirmed')
    and payment_status = 'unpaid'
  )
  with check (
    user_id = (select auth.uid())
    and order_status = 'cancelled'
    and payment_status = 'unpaid'
    and paid_at is null
  );

create or replace function public.protect_store_order_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.hashtag_admins a
    where a.user_id = auth.uid() and a.role in ('owner', 'admin')
  ) then
    if auth.uid() is null
       or old.user_id <> auth.uid()
       or old.order_status not in ('received', 'confirmed')
       or new.order_status <> 'cancelled'
       or (pg_catalog.to_jsonb(new) - 'order_status' - 'updated_at')
          is distinct from (pg_catalog.to_jsonb(old) - 'order_status' - 'updated_at') then
      raise exception 'Customers may only cancel their own unpaid orders before packing' using errcode = '42501';
    end if;
    new.updated_at := pg_catalog.now();
  end if;
  return new;
end;
$$;
revoke all on function public.protect_store_order_update() from public, anon, authenticated;
drop trigger if exists protect_store_order_update_before_update on public.orders;
create trigger protect_store_order_update_before_update
  before update on public.orders
  for each row execute function public.protect_store_order_update();
