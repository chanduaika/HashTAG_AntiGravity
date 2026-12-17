-- Point each in-app alert at the exact customer order, repair ticket, or support case.

create or replace function public.notify_order_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_type text; v_title text; v_message text;
begin
  if tg_op = 'INSERT' then
    v_type := 'order_received'; v_title := 'Order request received';
    v_message := 'Your order request ' || new.order_number || ' is in the HASHTAG team’s queue.';
  elsif new.order_status is distinct from old.order_status then
    v_type := 'order_status'; v_title := 'Order status updated';
    v_message := 'Order ' || new.order_number || ' is now ' || replace(new.order_status, '_', '.') || '.';
  elsif (new.confirmed_total is distinct from old.confirmed_total or new.confirmed_tax is distinct from old.confirmed_tax or new.delivery_charge is distinct from old.delivery_charge)
    and new.confirmed_total is not null and new.confirmed_tax is not null and new.delivery_charge is not null then
    v_type := 'order_quote'; v_title := 'Your order quote is ready';
    v_message := 'HASHTAG updated the item subtotal, tax and delivery charge for ' || new.order_number || '. Review the total in your account.';
  elsif new.payment_status is distinct from old.payment_status and new.payment_status = 'paid' then
    v_type := 'order_payment'; v_title := 'Payment recorded';
    v_message := 'Payment for order ' || new.order_number || ' was marked as collected.';
  else return new;
  end if;
  insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
  values (new.user_id,v_type,v_title,v_message,'/account.html?order=' || new.id::text || '#account-orders','order',new.id);
  return new;
end; $$;
revoke all on function public.notify_order_customer() from public, anon, authenticated;

create or replace function public.notify_repair_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_type text; v_title text; v_message text;
begin
  if tg_op = 'INSERT' then
    v_type := 'repair_received'; v_title := 'Repair request received';
    v_message := 'Your repair request ' || new.ticket_number || ' is waiting for a technician at the selected base.';
  elsif new.assigned_technician_id is distinct from old.assigned_technician_id and new.assigned_technician_id is not null then
    v_type := 'repair_assigned'; v_title := 'Technician assigned';
    v_message := 'A HASHTAG technician accepted repair ' || new.ticket_number || '. They will contact you to arrange the next step.';
  elsif new.status is distinct from old.status then
    v_type := 'repair_status'; v_title := 'Repair request updated';
    v_message := 'Repair ' || new.ticket_number || ' is now ' || replace(new.status, '_', ' ') || '.';
  elsif new.visit_at is distinct from old.visit_at and new.visit_at is not null then
    v_type := 'repair_visit'; v_title := 'Repair visit scheduled';
    v_message := 'A technician scheduled a visit for ' || new.ticket_number || '.';
  else return new;
  end if;
  insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
  values (new.customer_id,v_type,v_title,v_message,'/account.html?repair=' || new.id::text || '#account-repairs','repair',new.id);
  return new;
end; $$;
revoke all on function public.notify_repair_customer() from public, anon, authenticated;

create or replace function public.notify_repair_estimate_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_customer_id uuid; v_ticket_number text; v_event text; v_title text; v_message text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'awaiting_customer' then return new; end if;
    v_event := 'repair_estimate'; v_title := 'Repair estimate ready';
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
  else return new;
  end if;
  select r.customer_id, r.ticket_number into v_customer_id, v_ticket_number
  from public.repair_requests r where r.id = new.repair_request_id;
  if v_customer_id is null then return new; end if;
  v_message := v_message || ' Repair ' || v_ticket_number || '.';
  insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
  values (v_customer_id,v_event,v_title,v_message,'/account.html?repair=' || new.repair_request_id::text || '#account-repairs','repair',new.repair_request_id);
  return new;
end; $$;
revoke all on function public.notify_repair_estimate_customer() from public, anon, authenticated;

create or replace function public.notify_support_case_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_title text; v_message text;
begin
  if tg_op='INSERT' then return new; end if;
  if new.status is distinct from old.status then
    v_title := 'Support case updated';
    v_message := 'Your support case ' || new.case_number || ' is now ' || replace(new.status,'_',' ') || '.';
    insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
    values(new.customer_id,'support_status',v_title,v_message,'/account.html?case=' || new.id::text || '#account-support','support',new.id);
  end if;
  return new;
end; $$;
revoke all on function public.notify_support_case_change() from public, anon, authenticated;

create or replace function public.notify_support_reply()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_case public.support_cases%rowtype;
begin
  select * into v_case from public.support_cases where id=new.case_id;
  if new.author_role='admin' then
    insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
    values(v_case.customer_id,'support_reply','HASHTAG replied to your case',left(new.body,500),
      '/account.html?case=' || v_case.id::text || '#account-support','support',v_case.id);
  else
    update public.support_cases set status='in_review',updated_at=now() where id=v_case.id and status='waiting_customer';
  end if;
  return new;
end; $$;
revoke all on function public.notify_support_reply() from public, anon, authenticated;

update public.user_notifications
set href = case entity_type
  when 'order' then '/account.html?order=' || entity_id::text || '#account-orders'
  when 'repair' then '/account.html?repair=' || entity_id::text || '#account-repairs'
  when 'support' then '/account.html?case=' || entity_id::text || '#account-support'
  else href
end
where entity_type in ('order','repair','support') and entity_id is not null;
