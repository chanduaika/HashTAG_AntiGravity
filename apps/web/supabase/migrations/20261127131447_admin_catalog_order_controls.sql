create table if not exists public.store_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (length(trim(slug)) between 2 and 180),
  name text not null check (length(trim(name)) between 2 and 120),
  title text not null default '' check (length(title) <= 180),
  use_case text not null default 'Everyday',
  category text not null check (category in ('student','professional','programming','gaming')),
  badge text not null default 'HASHTAG',
  price numeric(12,2) not null check (price > 0),
  compare_at_price numeric(12,2) check (compare_at_price is null or compare_at_price >= price),
  specifications jsonb not null default '{}'::jsonb check (jsonb_typeof(specifications) = 'object'),
  features jsonb not null default '[]'::jsonb check (jsonb_typeof(features) = 'array'),
  image_path text,
  image_alt text not null default '' check (length(image_alt) <= 240),
  accent text not null default '#b9f66a' check (accent ~ '^#[0-9a-fA-F]{6}$'),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists store_products_active_category_idx on public.store_products(category, created_at desc) where is_active;
alter table public.store_products enable row level security;
grant select on public.store_products to anon, authenticated;
grant insert, update, delete on public.store_products to authenticated;
drop policy if exists "Anyone can read active store products" on public.store_products;
create policy "Anyone can read active store products" on public.store_products for select to anon, authenticated using (is_active);
drop policy if exists "Admins manage store products" on public.store_products;
create policy "Admins manage store products" on public.store_products for all to authenticated
using (exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin')))
with check (exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin')));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hashtag-product-images','hashtag-product-images',true,10485760,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 10485760, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists "Public can view HASHTAG product images" on storage.objects;
create policy "Public can view HASHTAG product images" on storage.objects for select to public using (bucket_id = 'hashtag-product-images');
drop policy if exists "Admins upload HASHTAG product images" on storage.objects;
create policy "Admins upload HASHTAG product images" on storage.objects for insert to authenticated
with check (bucket_id = 'hashtag-product-images' and exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin')));
drop policy if exists "Admins update HASHTAG product images" on storage.objects;
create policy "Admins update HASHTAG product images" on storage.objects for update to authenticated
using (bucket_id = 'hashtag-product-images' and exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin')))
with check (bucket_id = 'hashtag-product-images' and exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin')));
drop policy if exists "Admins delete HASHTAG product images" on storage.objects;
create policy "Admins delete HASHTAG product images" on storage.objects for delete to authenticated
using (bucket_id = 'hashtag-product-images' and exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin')));

alter table public.saved_laptops drop constraint if exists saved_laptops_product_id_check;
alter table public.saved_laptops add constraint saved_laptops_product_id_check check (
  product_id in ('basic','median','codeone','power','ultrapower','workline')
  or product_id ~ '^guide-(00[1-9]|0[1-9][0-9]|100)$'
  or product_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
);

alter table public.orders add column if not exists archived_at timestamptz;
alter table public.orders add column if not exists archived_by uuid references auth.users(id) on delete set null;

create table if not exists public.store_admin_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users(id),
  action text not null check (action in ('product_created','product_updated','product_archived','order_updated','order_archived','order_restored')),
  target_type text not null check (target_type in ('product','order')),
  target_id uuid not null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists store_admin_audit_created_idx on public.store_admin_audit(created_at desc);
alter table public.store_admin_audit enable row level security;
grant select, insert on public.store_admin_audit to authenticated;
drop policy if exists "Admins read store operations audit" on public.store_admin_audit;
create policy "Admins read store operations audit" on public.store_admin_audit for select to authenticated using (exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin')));
drop policy if exists "Admins add store operations audit" on public.store_admin_audit;
create policy "Admins add store operations audit" on public.store_admin_audit for insert to authenticated with check (actor_id = (select auth.uid()) and exists (select 1 from public.hashtag_admins a where a.user_id = (select auth.uid()) and a.role in ('owner','admin')));

create or replace function public.admin_update_order_details(
  p_order_id uuid,
  p_new_status text,
  p_confirmed_total numeric,
  p_confirmed_tax numeric,
  p_delivery_charge numeric,
  p_mark_paid boolean,
  p_payment_method text,
  p_shipping_address jsonb,
  p_customer_note text
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype;
begin
  if auth.uid() is null or not exists (select 1 from public.hashtag_admins a where a.user_id = auth.uid() and a.role in ('owner','admin')) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_new_status not in ('received','confirmed','packed','out_for_delivery','delivered','cancelled') then raise exception 'Invalid order status' using errcode = '22023'; end if;
  if p_payment_method not in ('upi_on_delivery','cash_on_delivery') then raise exception 'Invalid payment method' using errcode = '22023'; end if;
  if p_confirmed_total is not null and p_confirmed_total <= 0 then raise exception 'Item subtotal must be greater than zero' using errcode = '22023'; end if;
  if p_confirmed_tax is not null and p_confirmed_tax < 0 then raise exception 'Tax cannot be negative' using errcode = '22023'; end if;
  if p_delivery_charge is not null and p_delivery_charge < 0 then raise exception 'Delivery charge cannot be negative' using errcode = '22023'; end if;
  if p_mark_paid and p_new_status <> 'delivered' then raise exception 'Payment can only be recorded when the order is delivered' using errcode = '22023'; end if;
  if jsonb_typeof(p_shipping_address) <> 'object'
    or coalesce(length(trim(p_shipping_address->>'recipient_name')),0) < 2
    or coalesce(length(trim(p_shipping_address->>'phone')),0) < 8
    or coalesce(length(trim(p_shipping_address->>'address_line1')),0) < 5
    or coalesce(p_shipping_address->>'postal_code','') !~ '^[0-9]{6}$'
    or not ((p_shipping_address->>'city' = 'Hyderabad' and p_shipping_address->>'state' = 'Telangana') or (p_shipping_address->>'city' = 'Visakhapatnam' and p_shipping_address->>'state' = 'Andhra Pradesh')) then
    raise exception 'Enter a valid delivery address in a supported city' using errcode = '22023';
  end if;
  if length(coalesce(p_customer_note,'')) > 1200 then raise exception 'Customer note is too long' using errcode = '22023'; end if;
  select * into v_order from public.orders where id = p_order_id and archived_at is null for update;
  if not found then raise exception 'Active order not found' using errcode = 'P0002'; end if;
  if p_new_status in ('confirmed','packed','out_for_delivery','delivered') and (coalesce(p_confirmed_total,v_order.confirmed_total) is null or coalesce(p_confirmed_tax,v_order.confirmed_tax) is null or coalesce(p_delivery_charge,v_order.delivery_charge) is null) then
    raise exception 'Enter the item subtotal, tax and delivery charge before confirming the order' using errcode = '22023';
  end if;
  if v_order.order_status in ('delivered','cancelled') and p_new_status <> v_order.order_status then raise exception 'Delivered or cancelled orders cannot be reopened' using errcode = '22023'; end if;
  if v_order.order_status = 'received' and p_new_status in ('packed','out_for_delivery','delivered') then raise exception 'Confirm the order and quote before packing' using errcode = '22023'; end if;
  if v_order.order_status = 'confirmed' and p_new_status in ('out_for_delivery','delivered') then raise exception 'Mark the order packed before dispatch' using errcode = '22023'; end if;
  if v_order.order_status = 'packed' and p_new_status = 'delivered' then raise exception 'Mark the order out for delivery before delivery completion' using errcode = '22023'; end if;
  update public.orders set order_status = p_new_status, confirmed_total = coalesce(p_confirmed_total,confirmed_total), confirmed_tax = coalesce(p_confirmed_tax,confirmed_tax), delivery_charge = coalesce(p_delivery_charge,delivery_charge), payment_method = p_payment_method, shipping_address = p_shipping_address, customer_note = coalesce(p_customer_note,''), payment_status = case when p_mark_paid then 'paid' else payment_status end, paid_at = case when p_mark_paid then coalesce(paid_at,now()) else paid_at end, updated_at = now() where id = p_order_id;
  insert into public.store_admin_audit(actor_id,action,target_type,target_id,details) values (auth.uid(),'order_updated','order',p_order_id,jsonb_build_object('status',p_new_status,'payment_method',p_payment_method));
end;
$$;
revoke all on function public.admin_update_order_details(uuid,text,numeric,numeric,numeric,boolean,text,jsonb,text) from public, anon;
grant execute on function public.admin_update_order_details(uuid,text,numeric,numeric,numeric,boolean,text,jsonb,text) to authenticated;

create or replace function public.admin_archive_store_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.hashtag_admins a where a.user_id = auth.uid() and a.role in ('owner','admin')) then raise exception 'Administrator access required' using errcode = '42501'; end if;
  update public.orders set archived_at = now(), archived_by = auth.uid(), updated_at = now() where id = p_order_id and archived_at is null;
  if not found then raise exception 'Active order not found' using errcode = 'P0002'; end if;
  insert into public.store_admin_audit(actor_id,action,target_type,target_id) values (auth.uid(),'order_archived','order',p_order_id);
end;
$$;
revoke all on function public.admin_archive_store_order(uuid) from public, anon;
grant execute on function public.admin_archive_store_order(uuid) to authenticated;

create or replace function public.admin_restore_store_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.hashtag_admins a where a.user_id = auth.uid() and a.role in ('owner','admin')) then raise exception 'Administrator access required' using errcode = '42501'; end if;
  update public.orders set archived_at = null, archived_by = null, updated_at = now() where id = p_order_id and archived_at is not null;
  if not found then raise exception 'Archived order not found' using errcode = 'P0002'; end if;
  insert into public.store_admin_audit(actor_id,action,target_type,target_id) values (auth.uid(),'order_restored','order',p_order_id);
end;
$$;
revoke all on function public.admin_restore_store_order(uuid) from public, anon;
grant execute on function public.admin_restore_store_order(uuid) to authenticated;
