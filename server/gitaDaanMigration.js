const DEFAULT_GITA_ITEMS = [
  // Bhagavad Gita Editions (Bengali, Hindi, English, Odia)
  {
    code: 'bg-bengali',
    title: 'Bhagavad Gita (Bengali)',
    subtitle: 'Bhagavad-gita As It Is — Bengali Hardcover Edition',
    category: 'single',
    language: 'Bengali',
    gita_count: 1,
    amount: 260,
    badge: 'Most Popular',
    sort_order: 10,
  },
  {
    code: 'bg-hindi',
    title: 'Bhagavad Gita (Hindi)',
    subtitle: 'Bhagavad-gita As It Is — Hindi Hardcover Edition',
    category: 'single',
    language: 'Hindi',
    gita_count: 1,
    amount: 230,
    badge: null,
    sort_order: 20,
  },
  {
    code: 'bg-english',
    title: 'Bhagavad Gita (English)',
    subtitle: 'Bhagavad-gita As It Is — English Hardcover Edition',
    category: 'single',
    language: 'English',
    gita_count: 1,
    amount: 300,
    badge: null,
    sort_order: 30,
  },
  {
    code: 'bg-odia',
    title: 'Bhagavad Gita (Odia)',
    subtitle: 'Bhagavad-gita As It Is — Odia Edition',
    category: 'single',
    language: 'Odia',
    gita_count: 1,
    amount: 330,
    badge: null,
    sort_order: 40,
  },

  // Krishna Book Editions (Bengali, Hindi, English, Odia)
  {
    code: 'kb-bengali',
    title: 'Krishna Book (Bengali)',
    subtitle: 'KRSNA, The Supreme Personality of Godhead — Bengali',
    category: 'single',
    language: 'Bengali',
    gita_count: 1,
    amount: 290,
    badge: null,
    sort_order: 50,
  },
  {
    code: 'kb-hindi',
    title: 'Krishna Book (Hindi)',
    subtitle: 'KRSNA, The Supreme Personality of Godhead — Hindi',
    category: 'single',
    language: 'Hindi',
    gita_count: 1,
    amount: 290,
    badge: null,
    sort_order: 60,
  },
  {
    code: 'kb-english',
    title: 'Krishna Book (English)',
    subtitle: 'KRSNA, The Supreme Personality of Godhead — English',
    category: 'single',
    language: 'English',
    gita_count: 1,
    amount: 340,
    badge: null,
    sort_order: 70,
  },
  {
    code: 'kb-odia',
    title: 'Krishna Book (Odia)',
    subtitle: 'KRSNA, The Supreme Personality of Godhead — Odia',
    category: 'single',
    language: 'Odia',
    gita_count: 1,
    amount: 320,
    badge: null,
    sort_order: 80,
  },

  // Gita Daan Bundle Seva Packs (11, 21, 51, 108)
  {
    code: 'pack-11',
    title: 'Ekadasha Gita Daan (11 Gitas)',
    subtitle: 'Auspicious family Sankalpa — sponsor 11 Bhagavad-gitas',
    category: 'pack',
    language: 'Bengali / Hindi / English / Odia',
    gita_count: 11,
    amount: 2860,
    badge: '11 Gitas',
    sort_order: 210,
  },
  {
    code: 'pack-21',
    title: '21 Bhagavad Gitas Seva',
    subtitle: 'Distribute 21 Gitas to schools, colleges & youth centres',
    category: 'pack',
    language: 'Bengali / Hindi / English / Odia',
    gita_count: 21,
    amount: 5460,
    badge: '21 Gitas',
    sort_order: 220,
  },
  {
    code: 'pack-51',
    title: '51 Bhagavad Gitas Seva',
    subtitle: 'Support rural & public library Gita distribution outreach',
    category: 'pack',
    language: 'Bengali / Hindi / English / Odia',
    gita_count: 51,
    amount: 13260,
    badge: '51 Gitas',
    sort_order: 230,
  },
  {
    code: 'pack-108',
    title: 'Maha Gita Daan (108 Gitas)',
    subtitle: 'Grand Gita Marathon sponsorship of 108 sacred Bhagavad-gitas',
    category: 'pack',
    language: 'Bengali / Hindi / English / Odia',
    gita_count: 108,
    amount: 28080,
    badge: 'Auspicious 108',
    sort_order: 240,
  },
];

const REMOVED_LEGACY_CODES = [
  'pack-5',
  'bg-telugu',
  'bg-punjabi',
  'bg-gujarati',
  'bg-nepali',
  'bg-kannada',
  'bg-tamil',
  'bg-malayalam',
  'bg-marathi',
];

const DEFAULT_GITA_DAAN_CONFIG = {
  templeName: 'ISKCON Durgapur (Radhapur)',
  campaignTitle: 'Bhagavad-gita Daan',
  campaignSubtitle:
    'Share the timeless wisdom of Bhagavad-gita As It Is with seekers, students, hospitals & public libraries.',
  eventDate: '20 December, 2026',
  heroHighlight1: 'Gift the Light of Spiritual Wisdom',
  heroHighlight2: '100% Dedicated to Bhagavad-gita Distribution Seva',
  upiId: '',
  upiPayeeName: 'ISKCON Durgapur',
  bankName: '',
  bankAccountNo: '',
  bankIfsc: '',
  urn80g: '',
  contactPhone: '',
  contactWhatsApp: '',
  allowCustomAmount: true,
  publicEnabled: true,
};

async function upsertDefaultItems(db) {
  for (const item of DEFAULT_GITA_ITEMS) {
    await db.query(
      `INSERT INTO gita_daan_items
         (code, title, subtitle, category, language, gita_count, amount, badge, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
       ON CONFLICT (code) DO UPDATE SET
         title = EXCLUDED.title,
         subtitle = EXCLUDED.subtitle,
         category = EXCLUDED.category,
         language = EXCLUDED.language,
         gita_count = EXCLUDED.gita_count,
         badge = EXCLUDED.badge,
         sort_order = EXCLUDED.sort_order`,
      [
        item.code,
        item.title,
        item.subtitle,
        item.category,
        item.language,
        item.gita_count,
        item.amount,
        item.badge,
        item.sort_order,
      ]
    );
  }
}

async function ensureGitaDaanSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS gita_daan_items (
      id SERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT,
      category TEXT NOT NULL DEFAULT 'single' CHECK (category IN ('single', 'pack')),
      language TEXT,
      gita_count INTEGER NOT NULL DEFAULT 1,
      amount INTEGER NOT NULL CHECK (amount > 0),
      badge TEXT,
      sort_order INTEGER NOT NULL DEFAULT 100,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS gita_daan_donations (
      id SERIAL PRIMARY KEY,
      receipt_no TEXT UNIQUE,
      devotee_id INTEGER REFERENCES devotee_data(id) ON DELETE SET NULL,
      donor_name TEXT NOT NULL,
      donor_phone TEXT NOT NULL,
      donor_email TEXT,
      donor_city TEXT,
      donor_pan TEXT,
      gotra TEXT,
      preferred_language TEXT,
      sankalpa_purpose TEXT,
      items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      custom_amount INTEGER NOT NULL DEFAULT 0,
      total_gitas INTEGER NOT NULL DEFAULT 0,
      total_amount INTEGER NOT NULL CHECK (total_amount > 0),
      payment_mode TEXT NOT NULL DEFAULT 'UPI',
      payment_status TEXT NOT NULL DEFAULT 'Pending Verification'
        CHECK (payment_status IN ('Pending Verification', 'Verified', 'Cancelled')),
      transaction_ref TEXT,
      upi_id_used TEXT,
      source TEXT NOT NULL DEFAULT 'cms' CHECK (source IN ('cms', 'public')),
      receipt_sent BOOLEAN NOT NULL DEFAULT FALSE,
      notes TEXT,
      collected_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      collected_by_name TEXT,
      verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      verified_by_name TEXT,
      verified_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_gita_daan_donations_created
      ON gita_daan_donations (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_gita_daan_donations_status
      ON gita_daan_donations (payment_status);
    CREATE INDEX IF NOT EXISTS idx_gita_daan_donations_phone
      ON gita_daan_donations (donor_phone);

    ALTER TABLE gita_daan_donations
      ADD COLUMN IF NOT EXISTS preferred_language TEXT;

    UPDATE gita_daan_donations
       SET receipt_no = 'GD-' || TO_CHAR(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY') || '-' || LPAD(id::text, 4, '0')
     WHERE receipt_no IS NULL;
  `);

  const countRes = await db.query('SELECT COUNT(*)::int AS cnt FROM gita_daan_items');
  if ((countRes.rows[0]?.cnt || 0) === 0) {
    await upsertDefaultItems(db);
    await db.query(
      `INSERT INTO portal_settings (key, value, updated_by, updated_at)
       VALUES ('gita_daan_catalog_v2_synced', 'true', 'System', NOW())
       ON CONFLICT (key) DO NOTHING`
    );
  } else {
    const syncCheck = await db
      .query("SELECT value FROM portal_settings WHERE key = 'gita_daan_catalog_v2_synced'")
      .catch(() => ({ rows: [] }));
    if (syncCheck.rows.length === 0) {
      await db.query('DELETE FROM gita_daan_items WHERE code = ANY($1::text[])', [
        REMOVED_LEGACY_CODES,
      ]);
      await upsertDefaultItems(db);
      await db.query(
        `INSERT INTO portal_settings (key, value, updated_by, updated_at)
         VALUES ('gita_daan_catalog_v2_synced', 'true', 'System', NOW())
         ON CONFLICT (key) DO UPDATE SET value = 'true', updated_at = NOW()`
      );
    }
  }

  await db.query(
    `INSERT INTO portal_settings (key, value, updated_by, updated_at)
     VALUES ('gita_daan_config', $1, 'System', NOW())
     ON CONFLICT (key) DO NOTHING`,
    [JSON.stringify(DEFAULT_GITA_DAAN_CONFIG)]
  );

  // Upgrade default campaignTitle on existing DBs if still set to the old default
  const cfgRow = await db
    .query("SELECT value FROM portal_settings WHERE key = 'gita_daan_config'")
    .catch(() => ({ rows: [] }));
  if (cfgRow.rows[0]?.value) {
    try {
      const parsed = JSON.parse(cfgRow.rows[0].value);
      if (parsed.campaignTitle === 'Gita Jayanti & Gita Daan Mahotsav') {
        parsed.campaignTitle = 'Bhagavad-gita Daan';
        await db.query(
          "UPDATE portal_settings SET value = $1, updated_at = NOW() WHERE key = 'gita_daan_config'",
          [JSON.stringify(parsed)]
        );
      }
    } catch {
      // ignore invalid json
    }
  }
}

module.exports = {
  ensureGitaDaanSchema,
  DEFAULT_GITA_DAAN_CONFIG,
};
