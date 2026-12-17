alter table public.repair_requests
  add column if not exists customer_phone text not null default '';

grant select (customer_phone) on public.repair_requests to authenticated;
grant insert (customer_phone) on public.repair_requests to authenticated;

drop policy if exists "Customers can read their repair requests and technicians their base queue" on public.repair_requests;
create policy "Customers and assigned active technicians read repair requests"
  on public.repair_requests for select to authenticated
  using (
    customer_id = (select auth.uid())
    or (
      assigned_technician_id = (select auth.uid())
      and exists (select 1 from public.technician_profiles tp where tp.user_id = (select auth.uid()) and tp.is_active)
    )
  );

create or replace function public.list_technician_queue()
returns table (
  id uuid,
  ticket_number text,
  laptop_model text,
  serial_number text,
  issue_type text,
  description text,
  service_base text,
  customer_phone text,
  city text,
  postal_code text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare v_base text;
begin
  select tp.service_base into v_base
  from public.technician_profiles tp
  where tp.user_id = auth.uid() and tp.is_active;
  if v_base is null then raise exception 'Active technician account required'; end if;

  return query
  select r.id,r.ticket_number,r.laptop_model,r.serial_number,r.issue_type,r.description,
         r.service_base,r.customer_phone,r.city,r.postal_code,r.created_at
  from public.repair_requests r
  where r.service_base=v_base and r.status='new' and r.assigned_technician_id is null
  order by r.created_at asc;
end;
$$;
revoke all on function public.list_technician_queue() from public, anon;
grant execute on function public.list_technician_queue() to authenticated;

drop function if exists public.update_repair_request(uuid,text,text,text,text,text,text,text,text,text,text,text);
create function public.update_repair_request(
  p_request_id uuid, p_laptop_model text, p_serial_number text, p_issue_type text, p_description text,
  p_service_base text, p_address_line1 text, p_address_line2 text, p_landmark text,
  p_city text, p_state text, p_postal_code text, p_customer_phone text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  update public.repair_requests r set
    laptop_model=p_laptop_model, serial_number=coalesce(p_serial_number,''), issue_type=p_issue_type,
    description=p_description, service_base=p_service_base, address_line1=p_address_line1,
    address_line2=coalesce(p_address_line2,''), landmark=coalesce(p_landmark,''), city=p_city,
    state=p_state, postal_code=p_postal_code, customer_phone=coalesce(p_customer_phone,''), updated_at=now()
  where r.id=p_request_id and r.customer_id=auth.uid() and r.status='new' and r.editable_until>now();
  get diagnostics v_count = row_count;
  return v_count=1;
end;
$$;
revoke all on function public.update_repair_request(uuid,text,text,text,text,text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.update_repair_request(uuid,text,text,text,text,text,text,text,text,text,text,text,text) to authenticated;
