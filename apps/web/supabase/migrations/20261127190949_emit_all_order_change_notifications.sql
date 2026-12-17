-- Preserve every meaningful event when one admin save changes multiple fields.
create or replace function public.notify_order_customer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
    values (new.user_id,'order_received','Order request received','Your order request ' || new.order_number || ' is in the HASHTAG team’s queue.','/account.html?order=' || new.id::text || '#account-orders','order',new.id);
    return new;
  end if;

  if new.order_status is distinct from old.order_status then
    insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
    values (new.user_id,'order_status','Order status updated','Order ' || new.order_number || ' is now ' || replace(new.order_status, '_', ' ') || '.','/account.html?order=' || new.id::text || '#account-orders','order',new.id);
  end if;

  if (new.confirmed_total is distinct from old.confirmed_total or new.confirmed_tax is distinct from old.confirmed_tax or new.delivery_charge is distinct from old.delivery_charge)
    and new.confirmed_total is not null and new.confirmed_tax is not null and new.delivery_charge is not null then
    insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
    values (new.user_id,'order_quote','Your order quote is ready','HASHTAG updated the item subtotal, tax and delivery charge for ' || new.order_number || '. Review the total in your account.','/account.html?order=' || new.id::text || '#account-orders','order',new.id);
  end if;

  if new.payment_status is distinct from old.payment_status and new.payment_status = 'paid' then
    insert into public.user_notifications(user_id,event_type,title,message,href,entity_type,entity_id)
    values (new.user_id,'order_payment','Payment recorded','Payment for order ' || new.order_number || ' was marked as collected.','/account.html?order=' || new.id::text || '#account-orders','order',new.id);
  end if;
  return new;
end; $$;
revoke all on function public.notify_order_customer() from public, anon, authenticated;
