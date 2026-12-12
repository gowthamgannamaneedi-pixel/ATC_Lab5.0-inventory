-- First-time setup. Run once in Supabase > SQL Editor, after:
--   1. Render has deployed the API, which creates the tables.
--   2. You added the person under Authentication > Users > Add user, with Auto Confirm User ticked.
-- Replace the email and name on the next two lines. Safe to run again: it never adds a second Super Admin.
WITH person (email, full_name) AS (VALUES (
  'you@example.com',
  'Your Name'
))
INSERT INTO public.users (id, email, full_name, role, updated_at)
SELECT a.id, lower(a.email), p.full_name, 'SUPER_ADMIN', now()
FROM auth.users a JOIN person p ON lower(a.email) = lower(p.email)
WHERE NOT EXISTS (SELECT 1 FROM public.users WHERE role = 'SUPER_ADMIN');

INSERT INTO public.component_categories (id, name)
SELECT gen_random_uuid(), n FROM unnest(ARRAY[
  'Microcontrollers', 'Sensors', 'Motors and actuators', 'Communication modules', 'Displays',
  'Power modules', 'Wires and connectors', 'Robotics components', 'Miscellaneous electronics'
]) n
ON CONFLICT (name) DO NOTHING;

-- Should show one row. No row means the email does not match the one under Authentication > Users.
SELECT email, full_name, role FROM public.users WHERE role = 'SUPER_ADMIN';
