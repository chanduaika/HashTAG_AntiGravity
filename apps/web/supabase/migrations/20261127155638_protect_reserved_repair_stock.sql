-- Keep on-hand quantity at or above stock already promised to approved repairs.
create index if not exists repair_part_reservations_technician_idx
  on public.repair_part_reservations(technician_id);

create or replace function public.guard_reserved_repair_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_reserved integer;
begin
  if new.quantity is distinct from old.quantity then
    select coalesce(sum(r.reserved_quantity),0)::integer into v_reserved
    from public.repair_part_reservations r
    where r.inventory_id=old.id and r.status='reserved';
    if new.quantity < v_reserved then
      raise exception 'On-hand count cannot be lower than % units reserved for approved repairs',v_reserved;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_reserved_repair_stock() from public,anon,authenticated;
drop trigger if exists repair_parts_inventory_reservation_guard on public.repair_parts_inventory;
create trigger repair_parts_inventory_reservation_guard
  before update of quantity on public.repair_parts_inventory
  for each row execute function public.guard_reserved_repair_stock();

create or replace function public.record_repair_part_usage(p_request_id uuid,p_inventory_id uuid,p_quantity integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req public.repair_requests%rowtype; v_inv public.repair_parts_inventory%rowtype; v_res public.repair_part_reservations%rowtype; v_available integer;
begin
  select * into v_req from public.repair_requests where id=p_request_id and assigned_technician_id=auth.uid() for update;
  if not found or v_req.status<>'repair_in_progress' then raise exception 'Parts can be recorded only for your approved repair in progress'; end if;
  if not exists(select 1 from public.repair_estimates e where e.repair_request_id=p_request_id and e.status='approved') then raise exception 'Wait for customer estimate approval'; end if;
  if p_quantity is null or p_quantity<1 then raise exception 'Choose a positive part quantity'; end if;
  select * into v_inv from public.repair_parts_inventory where id=p_inventory_id and service_base=v_req.service_base for update;
  if not found then raise exception 'Choose an inventory item at your service base'; end if;
  select * into v_res from public.repair_part_reservations where repair_request_id=p_request_id and inventory_id=p_inventory_id and status='reserved' order by created_at desc limit 1 for update;
  if found then
    if p_quantity>v_res.reserved_quantity then raise exception 'Usage cannot exceed the quantity reserved for this repair'; end if;
    update public.repair_part_reservations set status='used',used_quantity=p_quantity,updated_at=now() where id=v_res.id;
    update public.repair_parts_inventory set quantity=quantity-p_quantity,updated_by=auth.uid(),updated_at=now() where id=p_inventory_id and quantity>=p_quantity;
    if not found then raise exception 'The recorded stock is lower than the part reservation. Ask admin to reconcile inventory.'; end if;
  else
    select v_inv.quantity-coalesce(sum(r.reserved_quantity),0) into v_available from public.repair_part_reservations r where r.inventory_id=p_inventory_id and r.status='reserved';
    if v_available<p_quantity then raise exception 'Not enough unreserved stock at this base'; end if;
    update public.repair_parts_inventory set quantity=quantity-p_quantity,updated_by=auth.uid(),updated_at=now() where id=p_inventory_id;
  end if;
  insert into public.repair_part_usage(repair_request_id,inventory_id,technician_id,quantity)
  values(p_request_id,p_inventory_id,auth.uid(),p_quantity);
  return true;
end;
$$;
revoke all on function public.record_repair_part_usage(uuid,uuid,integer) from public,anon;
grant execute on function public.record_repair_part_usage(uuid,uuid,integer) to authenticated;
