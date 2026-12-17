create table if not exists public.saved_laptops (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null check (product_id in ('basic', 'median', 'codeone', 'power', 'ultrapower', 'workline')),
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

alter table public.saved_laptops enable row level security;
revoke all on public.saved_laptops from anon, authenticated;
grant select, insert, delete on public.saved_laptops to authenticated;

drop policy if exists "Customers manage their saved laptops" on public.saved_laptops;
create policy "Customers manage their saved laptops"
  on public.saved_laptops for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
