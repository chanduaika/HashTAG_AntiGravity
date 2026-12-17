-- Set the approved technician commission rate to 30%.
-- Earlier 1% rows were explicitly provisional, so recalculate those recorded receipts.
alter table public.repair_payments
  alter column commission_rate set default 0.30;

alter table public.repair_payments
  drop constraint if exists repair_payments_commission_rate_check;

update public.repair_payments
set commission_rate = 0.30,
    commission_amount = round(amount * 0.30, 2)
where commission_rate <> 0.30
   or commission_amount <> round(amount * 0.30, 2);

alter table public.repair_payments
  add constraint repair_payments_commission_rate_check
  check (commission_rate = 0.30);

create or replace function public.record_repair_payment(p_request_id uuid, p_amount numeric, p_method text)
returns table (receipt_code text, commission_amount numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare v_req public.repair_requests%rowtype; v_receipt text; v_commission numeric;
begin
  select * into v_req
  from public.repair_requests r
  where r.id = p_request_id and r.assigned_technician_id = auth.uid()
  for update;
  if not found or v_req.status <> 'completed' then
    raise exception 'Only the assigned technician can record payment for a completed job';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter a positive collected amount'; end if;
  if p_method not in ('upi','cash') then raise exception 'Choose UPI or cash'; end if;

  v_commission := round(p_amount * 0.30, 2);
  insert into public.repair_payments
    (repair_request_id,customer_id,technician_id,amount,method,commission_rate,commission_amount)
  values
    (p_request_id,v_req.customer_id,auth.uid(),p_amount,p_method,0.30,v_commission)
  returning public.repair_payments.receipt_code into v_receipt;

  insert into public.repair_updates (repair_request_id,owner_id,event_type,message)
  values (p_request_id,v_req.customer_id,'payment_recorded','The technician recorded a service payment. Your receipt is available in your account.');
  return query select v_receipt,v_commission;
end;
$$;

revoke all on function public.record_repair_payment(uuid,numeric,text) from public, anon;
grant execute on function public.record_repair_payment(uuid,numeric,text) to authenticated;
