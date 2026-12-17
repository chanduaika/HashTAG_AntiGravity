alter table public.repair_requests
  add column if not exists customer_contact_at timestamptz;

create or replace function public.capture_repair_customer_contact()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.customer_contact_at is null and new.status in ('contacted', 'visit_scheduled') then
    new.customer_contact_at := coalesce(new.updated_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists repair_customer_contact_timestamp on public.repair_requests;
create trigger repair_customer_contact_timestamp
before insert or update of status on public.repair_requests
for each row execute function public.capture_repair_customer_contact();

grant select (customer_contact_at) on public.repair_requests to authenticated;

with first_contact as (
  select repair_request_id, min(created_at) as contacted_at
  from public.repair_updates
  where event_type in ('status_contacted', 'status_visit_scheduled')
  group by repair_request_id
)
update public.repair_requests r
set customer_contact_at = c.contacted_at
from first_contact c
where r.id = c.repair_request_id
  and r.customer_contact_at is null;

create or replace function public.admin_service_capacity_metrics()
returns table(
  service_base text,
  open_requests bigint,
  active_technicians bigint,
  available_technicians bigint,
  parts_on_hand bigint,
  parts_reserved bigint,
  parts_available bigint,
  low_stock_items bigint,
  enabled_delivery_pins bigint,
  avg_first_response_hours numeric,
  response_samples bigint
)
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from public.hashtag_admins a where a.user_id=(select auth.uid()) and a.role in ('owner','admin')) then
    raise exception 'Admin access is required';
  end if;

  return query
  with bases(service_base) as (values ('Hyderabad'::text),('Visakhapatnam'::text)),
  stock as (
    select i.service_base,
      coalesce(sum(i.quantity),0)::bigint as on_hand,
      coalesce(sum(coalesce(r.reserved,0)),0)::bigint as reserved,
      coalesce(sum(greatest(i.quantity-coalesce(r.reserved,0),0)),0)::bigint as available,
      count(*) filter(where greatest(i.quantity-coalesce(r.reserved,0),0)<=i.low_stock_threshold)::bigint as low_items
    from public.repair_parts_inventory i
    left join lateral (
      select sum(p.reserved_quantity)::integer as reserved
      from public.repair_part_reservations p
      where p.inventory_id=i.id and p.status='reserved'
    ) r on true
    group by i.service_base
  ), responses as (
    select r.service_base,
      round(avg(extract(epoch from (r.customer_contact_at-r.created_at))/3600)::numeric,1) as avg_hours,
      count(*)::bigint as sample_count
    from public.repair_requests r
    where r.customer_contact_at is not null and r.customer_contact_at>=now()-interval '30 days'
    group by r.service_base
  )
  select b.service_base,
    (select count(*) from public.repair_requests r where r.service_base=b.service_base and r.status not in ('completed','cancelled'))::bigint,
    (select count(*) from public.technician_profiles t where t.service_base=b.service_base and t.is_active)::bigint,
    (select count(*) from public.technician_profiles t join public.technician_availability a on a.technician_id=t.user_id
      where t.service_base=b.service_base and t.is_active and a.is_available
      and a.weekday=extract(dow from (now() at time zone 'Asia/Kolkata'))::smallint
      and (now() at time zone 'Asia/Kolkata')::time between a.starts_at and a.ends_at)::bigint,
    coalesce(s.on_hand,0),coalesce(s.reserved,0),coalesce(s.available,0),coalesce(s.low_items,0),
    (select count(*) from public.delivery_pin_coverage p where p.city=b.service_base and p.delivery_enabled)::bigint,
    coalesce(x.avg_hours,0),coalesce(x.sample_count,0)
  from bases b left join stock s on s.service_base=b.service_base left join responses x on x.service_base=b.service_base
  order by b.service_base;
end;
$$;
revoke all on function public.admin_service_capacity_metrics() from public,anon;
grant execute on function public.admin_service_capacity_metrics() to authenticated;
