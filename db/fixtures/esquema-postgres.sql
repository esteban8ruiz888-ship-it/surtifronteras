-- PROYECTO (SURTIFRONTERAS). Esquema de Postgres (Neon) de ANTES de pasar a Turso: el que creaba lib/db.ts (ensureSchema) en tiempo de
-- ejecución, con sus ALTER TABLE ... ADD COLUMN IF NOT EXISTS en el mismo orden.
-- Solo lo usan las pruebas de db/pasar.test.ts: es el origen simulado (PGlite). Nada de esto es de la base real.

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS brand TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS flavor TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS presentation TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS grams NUMERIC;
ALTER TABLE products ADD COLUMN IF NOT EXISTS milliliters NUMERIC;
ALTER TABLE products ADD COLUMN IF NOT EXISTS weight_unit TEXT DEFAULT 'g';
ALTER TABLE products ADD COLUMN IF NOT EXISTS volume_unit TEXT DEFAULT 'ml';
ALTER TABLE products ADD COLUMN IF NOT EXISTS units_per_box INTEGER;
ALTER TABLE products ADD COLUMN IF NOT EXISTS allow_half_box BOOLEAN DEFAULT true;
ALTER TABLE products ADD COLUMN IF NOT EXISTS sold_by_weight BOOLEAN DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS availability TEXT DEFAULT 'available';
ALTER TABLE products ADD COLUMN IF NOT EXISTS featured BOOLEAN DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS is_new BOOLEAN DEFAULT false;
ALTER TABLE products ADD COLUMN IF NOT EXISTS promo_threshold NUMERIC;
ALTER TABLE products ADD COLUMN IF NOT EXISTS promo_discount NUMERIC;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
