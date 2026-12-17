-- Restore only the fields used by technicians to manage their assigned base's
-- inventory. RLS policies restrict rows by the active technician's base.
grant select (id, service_base, sku, part_name, quantity, low_stock_threshold, updated_at)
  on public.repair_parts_inventory to authenticated;
grant insert (service_base, sku, part_name, quantity, low_stock_threshold, updated_by)
  on public.repair_parts_inventory to authenticated;
grant update (sku, part_name, quantity, low_stock_threshold, updated_by, updated_at)
  on public.repair_parts_inventory to authenticated;
grant delete on public.repair_parts_inventory to authenticated;
