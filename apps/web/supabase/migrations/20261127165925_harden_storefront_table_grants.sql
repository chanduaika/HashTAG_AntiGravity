-- Remove default broad table grants and re-apply only the privileges used by
-- the customer storefront and admin UI. RLS continues to enforce row access.

revoke all privileges on table public.customer_addresses from anon, authenticated;
grant select, insert, update, delete on table public.customer_addresses to authenticated;

revoke all privileges on table public.orders from anon, authenticated;
grant select, insert, update on table public.orders to authenticated;

revoke all privileges on table public.store_products from anon, authenticated;
grant select on table public.store_products to anon;
grant select, insert, update, delete on table public.store_products to authenticated;

revoke all privileges on table public.store_admin_audit from anon, authenticated;
grant select, insert on table public.store_admin_audit to authenticated;
