create or replace function public.submit_repair_estimate(p_request_id uuid, p_fixed_price_id uuid, p_labor_amount numeric, p_parts_amount numeric, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_req public.repair_requests%rowtype; v_price public.repair_price_catalog%rowtype; v_labor numeric; v_parts numeric; v_total numeric; v_mode text; v_id uuid;
begin
  select * into v_req from public.repair_requests r where r.id = p_request_id and r.assigned_technician_id = v_uid for update;
  if not found or v_req.status not in ('inspected','estimate_declined') then raise exception 'The assigned technician must inspect the laptop or revise a declined estimate'; end if;
  if p_fixed_price_id is not null then
    select * into v_price from public.repair_price_catalog c where c.id = p_fixed_price_id and c.active and c.service_base = v_req.service_base and c.issue_type = v_req.issue_type;
    if not found then raise exception 'That fixed price is unavailable for this request'; end if;
    v_labor := v_price.fixed_amount; v_parts := 0; v_total := v_price.fixed_amount; v_mode := 'fixed';
  else
    v_labor := coalesce(p_labor_amount,0); v_parts := coalesce(p_parts_amount,0); v_total := v_labor + v_parts; v_mode := 'custom';
    if v_labor < 0 or v_parts < 0 or v_total <= 0 then raise exception 'Enter a valid positive estimate'; end if;
  end if;
  update public.repair_estimates e set status = 'superseded' where e.repair_request_id = p_request_id and e.status = 'awaiting_customer';
  insert into public.repair_estimates (repair_request_id,price_catalog_id,technician_id,pricing_mode,labor_amount,parts_amount,total_amount,note)
  values (p_request_id,p_fixed_price_id,v_uid,v_mode,v_labor,v_parts,v_total,coalesce(p_note,'')) returning id into v_id;
  update public.repair_requests r set status = 'awaiting_customer_approval', updated_at = now() where r.id = p_request_id;
  return v_id;
end;
$$;
revoke all on function public.submit_repair_estimate(uuid,uuid,numeric,numeric,text) from public, anon;
grant execute on function public.submit_repair_estimate(uuid,uuid,numeric,numeric,text) to authenticated;
