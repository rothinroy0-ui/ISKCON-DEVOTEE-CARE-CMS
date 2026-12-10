const DEFAULT_GITA_ITEMS = [
  // Language Editions (inspired by ISKCON Vrindavan Gita Jayanti catalog)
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
    code: 'kb-hindi',
    title: 'Krishna Book (Hindi)',
    subtitle: 'KRSNA, The Supreme Personality of Godhead — Hindi',
    category: 'single',
    language: 'Hindi',
    gita_count: 1,
    amount: 290,
    badge: null,
    sort_order: 40,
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
    sort_order: 50,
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
    sort_order: 60,
  },
  {
    code: 'bg-telugu',
    title: 'Bhagavad Gita (Telugu)',
    subtitle: 'Bhagavad-gita As It Is — Telugu Edition',
    category: 'single',
    language: 'Telugu',
    gita_count: 1,
    amount: 280,
    badge: null,
    sort_order: 70,
  },
  {
    code: 'bg-punjabi',
    title: 'Bhagavad Gita (Punjabi)',
    subtitle: 'Bhagavad-gita As It Is — Punjabi Edition',
    category: 'single',
    language: 'Punjabi',
    gita_count: 1,
    amount: 310,
    badge: null,
    sort_order: 80,
  },
  {
    code: 'bg-gujarati',
    title: 'Bhagavad Gita (Gujarati)',
    subtitle: 'Bhagavad-gita As It Is — Gujarati Edition',
    category: 'single',
    language: 'Gujarati',
    gita_count: 1,
    amount: 290,
    badge: null,
    sort_order: 90,
  },
  {
    code: 'bg-nepali',
    title: 'Bhagavad Gita (Nepali)',
    subtitle: 'Bhagavad-gita As It Is — Nepali Edition',
    category: 'single',
    language: 'Nepali',
    gita_count: 1,
    amount: 260,
    badge: null,
    sort_order: 100,
  },
  {
    code: 'bg-kannada',
    title: 'Bhagavad Gita (Kannada)',
    subtitle: 'Bhagavad-gita As It Is — Kannada Edition',
    category: 'single',
    language: 'Kannada',
    gita_count: 1,
    amount: 320,
    badge: null,
    sort_order: 110,
  },
  {
    code: 'bg-tamil',
    title: 'Bhagavad Gita (Tamil)',
    subtitle: 'Bhagavad-gita As It Is — Tamil Edition',
    category: 'single',
    language: 'Tamil',
    gita_count: 1,
    amount: 300,
    badge: null,
    sort_order: 120,
  },
  {
    code: 'bg-malayalam',
    title: 'Bhagavad Gita (Malayalam)',
    subtitle: 'Bhagavad-gita As It Is — Malayalam Edition',
    category: 'single',
    language: 'Malayalam',
    gita_count: 1,
    amount: 350,
    badge: null,
    sort_order: 130,
  },
  {
    code: 'bg-marathi',
    title: 'Bhagavad Gita (Marathi)',
    subtitle: 'Bhagavad-gita As It Is — Marathi Edition',
    category: 'single',
    language: 'Marathi',
    gita_count: 1,
    amount: 230,
    badge: null,
    sort_order: 140,
  },
  // Bundle Seva Packs
  {
    code: 'pack-5',
    title: 'Pancha Gita Daan (5 Gitas)',
    subtitle: 'Sponsor 5 Bhagavad-gita copies for students & seekers',
    category: 'pack',
    language: 'Bengali / Hindi / English',
    gita_count: 5,
    amount: 1300,
    badge: 'Starter Pack',
    sort_order: 210,
  },
  {
    code: 'pack-11',
    title: 'Ekadasha Gita Daan (11 Gitas)',
    subtitle: 'Auspicious family Sankalpa — sponsor 11 Bhagavad-gitas',
    category: 'pack',
    language: 'Bengali / Hindi / English',
    gita_count: 11,
    amount: 2860,
    badge: 'Family Seva',
    sort_order: 220,
  },
  {
    code: 'pack-21',
    title: '21 Bhagavad Gitas Seva',
    subtitle: 'Distribute 21 Gitas to schools, colleges & youth centres',
    category: 'pack',
    language: 'Multi-Language',
    gita_count: 21,
    amount: 5460,
    badge: null,
    sort_order: 230,
  },
  {
    code: 'pack-51',
    title: '51 Bhagavad Gitas Seva',
    subtitle: 'Support rural & public library Gita distribution outreach',
    category: 'pack',
    language: 'Multi-Language',
    gita_count: 51,
    amount: 13260,
    badge: 'Library Seva',
    sort_order: 240,
  },
  {
    code: 'pack-108',
    title: 'Maha Gita Daan (108 Gitas)',
    subtitle: 'Grand Gita Marathon sponsorship of 108 sacred Bhagavad-gitas',
    category: 'pack',
    language: 'Multi-Language',
    gita_count: 108,
    amount: 28080,
    badge: 'Auspicious 108',
    sort_order: 250,
  },
];

const DEFAULT_GITA_DAAN_CONFIG = {
  templeName: 'ISKCON Durgapur (Radhapur)',
  campaignTitle: 'Gita Jayanti & Gita Daan Mahotsav',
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
  `);

  const countRes = await db.query('SELECT COUNT(*)::int AS cnt FROM gita_daan_items');
  if ((countRes.rows[0]?.cnt || 0) === 0) {
    for (const item of DEFAULT_GITA_ITEMS) {
      await db.query(
        `INSERT INTO gita_daan_items
           (code, title, subtitle, category, language, gita_count, amount, badge, sort_order, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
         ON CONFLICT (code) DO NOTHING`,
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

  await db.query(
    `INSERT INTO portal_settings (key, value, updated_by, updated_at)
     VALUES ('gita_daan_config', $1, 'System', NOW())
     ON CONFLICT (key) DO NOTHING`,
    [JSON.stringify(DEFAULT_GITA_DAAN_CONFIG)]
  );
}

module.exports = {
  ensureGitaDaanSchema,
  DEFAULT_GITA_DAAN_CONFIG,
};
