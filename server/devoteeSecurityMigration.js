/**
 * Additive, idempotent database security & Supabase Row Level Security (RLS)
 * migration for devotee profiles and user accounts.
 *
 * Ensures that via Supabase PostgREST (`authenticated` / `anon` roles), normal
 * users can only SELECT devotee_data and can NEVER INSERT, UPDATE, or DELETE
 * devotee_data, users, or temple_devotees unless verified as an active admin
 * in public.users.
 */
async function ensureDevoteeSecuritySchema(db) {
  const check = await db
    .query(
      `SELECT EXISTS (
         SELECT 1 FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname = 'is_cms_admin'
       ) AS has_fn`
    )
    .catch(() => ({ rows: [{ has_fn: false }] }));

  if (check.rows[0]?.has_fn) {
    return;
  }

  await db
    .query(`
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
    `)
    .catch((err) => {
      // Fallback for non-Supabase vanilla PostgreSQL where auth.jwt() does not exist
      if (String(err?.message || '').includes('auth.jwt')) {
        return db.query(`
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
                 AND NULLIF(current_setting('app.current_user_id', true), '') IS NOT NULL
                 AND u.id = NULLIF(current_setting('app.current_user_id', true), '')::integer
            );
          $$;
        `);
      }
      throw err;
    });

  await db
    .query(`
      DO $$
      BEGIN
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

        IF to_regclass('public.temple_devotees') IS NOT NULL THEN
          ALTER TABLE temple_devotees ENABLE ROW LEVEL SECURITY;
          DROP POLICY IF EXISTS temple_devotees_admin_all ON temple_devotees;
          CREATE POLICY temple_devotees_admin_all
            ON temple_devotees FOR ALL TO authenticated
            USING (public.is_cms_admin()) WITH CHECK (public.is_cms_admin());
        END IF;
      END $$;
    `)
    .catch((err) => console.error('Devotee RLS migration warning:', err?.message));
}

module.exports = { ensureDevoteeSecuritySchema };
