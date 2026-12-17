-- Emit the useful scheduled-visit alert when a technician sets the visit time
-- and advances the repair status in the same database update.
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
  elsif new.visit_at is distinct from old.visit_at and new.visit_at is not null then
    v_type := 'repair_visit';
    v_title := 'Repair visit scheduled';
    v_message := 'A technician scheduled a visit for ' || new.ticket_number || ' on ' || to_char(new.visit_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || ' IST.';
  elsif new.status is distinct from old.status then
    v_type := 'repair_status';
    v_title := 'Repair request updated';
    v_message := 'Repair ' || new.ticket_number || ' is now ' || replace(new.status, '_', ' ') || '.';
  else
    return new;
  end if;
  insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
  values (new.customer_id,v_type,v_title,v_message,'/account.html?repair=' || new.id::text || '#account-repairs','repair',new.id);
  return new;
end; $$;
revoke all on function public.notify_repair_customer() from public, anon, authenticated;
