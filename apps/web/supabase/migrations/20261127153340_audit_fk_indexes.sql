-- Cover foreign keys used by admin review and append-only audit histories.
create index if not exists orders_archived_by_idx on public.orders(archived_by);
create index if not exists store_admin_audit_actor_id_idx on public.store_admin_audit(actor_id);
create index if not exists store_products_archived_by_idx on public.store_products(archived_by);
create index if not exists store_products_created_by_idx on public.store_products(created_by);
create index if not exists store_stock_counts_recorded_by_idx on public.store_stock_counts(recorded_by);
create index if not exists technician_commission_adjustments_created_by_idx on public.technician_commission_adjustments(created_by);
create index if not exists technician_commission_settlements_recorded_by_idx on public.technician_commission_settlements(recorded_by);
