-- This function is invoked only by a database trigger, never by a client RPC.
revoke execute on function public.add_repair_update() from public, anon, authenticated;
