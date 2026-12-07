-- Supabase Row Level Security (RLS) for Devotee Profiles & User Accounts
-- Enforces Admin-only INSERT, UPDATE, and DELETE on devotee_data, users, and temple_devotees.

CREATE OR REPLACE FUNCTION public.is_cms_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.users u
     WHERE u.is_active = TRUE
       AND u.role = 'admin'
       AND (
         (
           NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
           AND u.id = NULLIF(current_setting('app.current_user_id', true), '')::integer
         )
         OR (
           COALESCE(auth.jwt() ->> 'email', '') <> ''
           AND LOWER(COALESCE(u.email, '')) = LOWER(auth.jwt() ->> 'email')
         )
         OR (
           COALESCE(auth.jwt() -> 'user_metadata' ->> 'username', '') <> ''
           AND LOWER(u.username) = LOWER(auth.jwt() -> 'user_metadata' ->> 'username')
         )
       )
  );
$$;

ALTER TABLE devotee_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE devotee_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS devotee_data_all_access ON devotee_data;
DROP POLICY IF EXISTS devotee_data_staff_access ON devotee_data;
DROP POLICY IF EXISTS devotee_data_select_authenticated ON devotee_data;
DROP POLICY IF EXISTS devotee_data_admin_insert ON devotee_data;
DROP POLICY IF EXISTS devotee_data_admin_update ON devotee_data;
DROP POLICY IF EXISTS devotee_data_admin_delete ON devotee_data;

CREATE POLICY devotee_data_select_authenticated
  ON devotee_data FOR SELECT TO authenticated USING (true);
CREATE POLICY devotee_data_admin_insert
  ON devotee_data FOR INSERT TO authenticated WITH CHECK (public.is_cms_admin());
CREATE POLICY devotee_data_admin_update
  ON devotee_data FOR UPDATE TO authenticated
  USING (public.is_cms_admin()) WITH CHECK (public.is_cms_admin());
CREATE POLICY devotee_data_admin_delete
  ON devotee_data FOR DELETE TO authenticated USING (public.is_cms_admin());

DROP POLICY IF EXISTS users_all_access ON users;
DROP POLICY IF EXISTS users_select_authenticated ON users;
DROP POLICY IF EXISTS users_admin_insert ON users;
DROP POLICY IF EXISTS users_admin_update ON users;
DROP POLICY IF EXISTS users_admin_delete ON users;

CREATE POLICY users_select_authenticated
  ON users FOR SELECT TO authenticated USING (true);
CREATE POLICY users_admin_insert
  ON users FOR INSERT TO authenticated WITH CHECK (public.is_cms_admin());
CREATE POLICY users_admin_update
  ON users FOR UPDATE TO authenticated
  USING (public.is_cms_admin()) WITH CHECK (public.is_cms_admin());
CREATE POLICY users_admin_delete
  ON users FOR DELETE TO authenticated USING (public.is_cms_admin());

DO $$
BEGIN
  IF to_regclass('public.temple_devotees') IS NOT NULL THEN
    ALTER TABLE temple_devotees ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS temple_devotees_admin_all ON temple_devotees;
    CREATE POLICY temple_devotees_admin_all
      ON temple_devotees FOR ALL TO authenticated
      USING (public.is_cms_admin()) WITH CHECK (public.is_cms_admin());
  END IF;
END $$;
