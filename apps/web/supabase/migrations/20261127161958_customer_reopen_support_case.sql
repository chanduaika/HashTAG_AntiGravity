-- Let the case owner continue a resolved or closed support thread without losing its history.
create or replace function public.reopen_support_case(p_case_id uuid,p_message text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_case_id uuid;
begin
  if v_customer_id is null then
    raise exception 'Sign in to reopen this support case' using errcode='42501';
  end if;
  if length(trim(coalesce(p_message,''))) not between 1 and 3000 then
    raise exception 'Add a follow-up message of 1 to 3000 characters';
  end if;

  update public.support_cases
    set status='open',response_due_at=now()+interval '24 hours',updated_at=now()
    where id=p_case_id and customer_id=v_customer_id and status in ('resolved','closed')
    returning id into v_case_id;
  if v_case_id is null then
    raise exception 'Only your resolved or closed cases can be reopened' using errcode='42501';
  end if;

  insert into public.support_case_messages(case_id,author_id,author_role,body)
    values(v_case_id,v_customer_id,'customer',trim(p_message));
  return true;
end;
$$;

revoke all on function public.reopen_support_case(uuid,text) from public,anon;
grant execute on function public.reopen_support_case(uuid,text) to authenticated;
