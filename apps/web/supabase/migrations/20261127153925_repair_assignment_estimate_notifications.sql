-- Notify customers when a technician claims their request and when an estimate
-- is sent or decided. These are in-app alerts; email delivery needs a provider.

create or replace function public.notify_repair_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_type text; v_title text; v_message text;
begin
  if tg_op = 'INSERT' then
    v_type := 'repair_received';
    v_title := 'Repair request received';
    v_message := 'Your repair request ' || new.ticket_number || ' is waiting for a technician at the selected base.';
  elsif new.assigned_technician_id is distinct from old.assigned_technician_id and new.assigned_technician_id is not null then
    v_type := 'repair_assigned';
    v_title := 'Technician assigned';
    v_message := 'A HASHTAG technician accepted repair ' || new.ticket_number || '. They will contact you to arrange the next step.';
  elsif new.status is distinct from old.status then
    v_type := 'repair_status';
    v_title := 'Repair request updated';
    v_message := 'Repair ' || new.ticket_number || ' is now ' || replace(new.status, '_', ' ') || '.';
  elsif new.visit_at is distinct from old.visit_at and new.visit_at is not null then
    v_type := 'repair_visit';
    v_title := 'Repair visit scheduled';
    v_message := 'A technician scheduled a visit for ' || new.ticket_number || '.';
  else
    return new;
  end if;

  insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
  values (new.customer_id,v_type,v_title,v_message,'/account.html#account-repairs','repair',new.id);
  return new;
end;
$$;
revoke all on function public.notify_repair_customer() from public, anon, authenticated;
drop trigger if exists repair_customer_notification on public.repair_requests;
create trigger repair_customer_notification
  after insert or update of status, visit_at, assigned_technician_id
  on public.repair_requests for each row execute function public.notify_repair_customer();

create or replace function public.notify_repair_estimate_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_customer_id uuid;
  v_ticket_number text;
  v_event text;
  v_title text;
  v_message text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'awaiting_customer' then return new; end if;
    v_event := 'repair_estimate';
    v_title := 'Repair estimate ready';
    v_message := 'An itemized estimate of ₹' || to_char(new.total_amount, 'FM99,99,99,990.00') ||
      ' is ready for review. Please respond by ' || to_char(new.decision_due_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || ' IST.';
  elsif new.status is distinct from old.status and new.status in ('approved','declined','expired') then
    v_event := 'repair_estimate_' || new.status;
    v_title := case new.status when 'approved' then 'Estimate approved' when 'declined' then 'Estimate declined' else 'Estimate decision window ended' end;
    v_message := case new.status
      when 'approved' then 'Your approval is recorded. Repair work can proceed under this estimate.'
      when 'declined' then 'Your estimate decision is recorded. Contact HASHTAG support if you need a revised quote.'
      else 'This estimate is no longer waiting for a decision. Contact HASHTAG support if you still want service.'
    end;
  else
    return new;
  end if;

  select r.customer_id, r.ticket_number into v_customer_id, v_ticket_number
  from public.repair_requests r where r.id = new.repair_request_id;
  if v_customer_id is null then return new; end if;
  if tg_op = 'INSERT' then
    v_message := v_message || ' Repair ' || v_ticket_number || '.';
  else
    v_message := v_message || ' Repair ' || v_ticket_number || '.';
  end if;
  insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
  values (v_customer_id,v_event,v_title,v_message,'/account.html#account-repairs','repair',new.repair_request_id);
  return new;
end;
$$;
revoke all on function public.notify_repair_estimate_customer() from public, anon, authenticated;
drop trigger if exists repair_estimate_customer_notification on public.repair_estimates;
create trigger repair_estimate_customer_notification
  after insert or update of status on public.repair_estimates
  for each row execute function public.notify_repair_estimate_customer();
