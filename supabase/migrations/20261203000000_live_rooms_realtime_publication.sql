-- Phase E4B / E-FIX: Enable Supabase Realtime publication for confirmed Live Rooms tables
-- Additive, idempotent local migration (not applied to hosted Supabase yet).
-- Only includes tables confirmed present in the Supabase schema: groupChats, groupMembers, messages.

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['groupChats', 'groupMembers', 'messages'] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
