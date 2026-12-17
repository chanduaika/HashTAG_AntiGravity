-- The notification table already has owner-scoped SELECT RLS. Publishing only
-- this table lets signed-in customers receive their own new alerts while the
-- publication continues to rely on that row policy for data visibility.
alter publication supabase_realtime add table public.user_notifications;
