create table if not exists public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  recipient_name text not null check (length(trim(recipient_name)) between 2 and 120),
  phone text not null check (length(trim(phone)) between 8 and 20),
  address_line1 text not null check (length(trim(address_line1)) between 5 and 240),
  address_line2 text not null default '',
  landmark text not null default '',
  city text not null check (length(trim(city)) between 2 and 100),
  state text not null check (length(trim(state)) between 2 and 100),
  postal_code text not null check (postal_code ~ '^[0-9]{6}$'),
  label text not null default 'Home' check (label in ('Home', 'Work', 'Other')),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_addresses_user_default_idx
  on public.customer_addresses (user_id, is_default desc, created_at desc);

alter table public.customer_addresses enable row level security;
revoke all on public.customer_addresses from anon;
grant select, insert, update, delete on public.customer_addresses to authenticated;

drop policy if exists "Customers can read their addresses" on public.customer_addresses;
create policy "Customers can read their addresses"
  on public.customer_addresses for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Customers can add their addresses" on public.customer_addresses;
create policy "Customers can add their addresses"
  on public.customer_addresses for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Customers can update their addresses" on public.customer_addresses;
create policy "Customers can update their addresses"
  on public.customer_addresses for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Customers can delete their addresses" on public.customer_addresses;
create policy "Customers can delete their addresses"
  on public.customer_addresses for delete to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default (
    'HT-' || to_char(now() at time zone 'Asia/Kolkata', 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  ),
  user_id uuid not null references auth.users(id) on delete cascade,
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  shipping_address jsonb not null check (jsonb_typeof(shipping_address) = 'object'),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  payment_method text not null check (payment_method in ('upi_on_delivery', 'cash_on_delivery')),
  payment_status text not null default 'unpaid' check (payment_status = 'unpaid'),
  order_status text not null default 'received' check (order_status in ('received', 'confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled')),
  price_basis text not null default 'estimate' check (price_basis = 'estimate'),
  customer_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_user_created_idx
  on public.orders (user_id, created_at desc);

alter table public.orders enable row level security;
revoke all on public.orders from anon;
grant select, insert on public.orders to authenticated;

drop policy if exists "Customers can read their orders" on public.orders;
create policy "Customers can read their orders"
  on public.orders for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Customers can place unpaid orders for themselves" on public.orders;
create policy "Customers can place unpaid orders for themselves"
  on public.orders for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and order_status = 'received'
    and payment_status = 'unpaid'
    and price_basis = 'estimate'
  );
