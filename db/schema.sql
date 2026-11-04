-- PROYECTO (SURTIFRONTERAS). Esquema IDEMPOTENTE para Turso (libSQL = SQLite): se puede correr cuantas veces haga falta (npm run db:setup).
-- Cada sentencia termina en «;» y no lleva «;» dentro (db/setup.ts las separa por ahí). Los comentarios van en líneas propias.
--
-- Tipos (SQLite no tiene boolean, jsonb ni timestamptz; lib/turso.ts los traduce al leer y al escribir):
--   boolean        → entero 0/1 con CHECK. Las columnas booleanas salen de TABLAS (db/tablas.ts).
--   json_text      → texto JSON válido (CHECK json_valid). Reemplaza a jsonb / text[]. (SURTIFRONTERAS no tiene columnas así.)
--   timestamp_text → texto ISO 8601 UTC con milisegundos («2026-10-31T16:04:38.000Z»): ordena y compara como el tiempo.
--   real           → decimal (NUMERIC de Postgres). Los precios son pesos enteros, pero grams y milliliters admiten decimales.
-- Esta base nació vacía en Turso (con los datos copiados de Neon por db/pasar.ts). Antes el esquema se creaba y se alteraba al
-- vuelo en lib/db.ts (ensureSchema); ya no: si hace falta una columna nueva, agrégala aquí Y escribe una migración en
-- db/setup.ts (SQLite no tiene ADD COLUMN IF NOT EXISTS). Este archivo no inserta filas: db:pasar copia a una base recién creada.

-- Catálogo. AUTOINCREMENT = como el SERIAL de Postgres: un id borrado NO se reutiliza (un carrito guardado no apunta a otro producto).
-- Las columnas que Postgres dejaba NULL por defecto siguen aceptando NULL: la app las lee con su valor por defecto (toProduct).
CREATE TABLE IF NOT EXISTS products (
  id integer PRIMARY KEY AUTOINCREMENT,
  name text NOT NULL,
  category text NOT NULL,
  price real NOT NULL DEFAULT 0,
  unit text NOT NULL DEFAULT '',
  image_url text,
  created_at timestamp_text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  brand text DEFAULT '',
  flavor text DEFAULT '',
  presentation text DEFAULT '',
  grams real,
  milliliters real,
  weight_unit text DEFAULT 'g',
  volume_unit text DEFAULT 'ml',
  units_per_box integer,
  allow_half_box boolean DEFAULT 1 CHECK (allow_half_box IN (0, 1)),
  sold_by_weight boolean DEFAULT 0 CHECK (sold_by_weight IN (0, 1)),
  availability text DEFAULT 'available',
  featured boolean DEFAULT 0 CHECK (featured IN (0, 1)),
  is_new boolean DEFAULT 0 CHECK (is_new IN (0, 1)),
  promo_threshold real,
  promo_discount real
);

-- Clave/valor: hash de la clave del panel (admin_password_hash), imagen de «Sobre nosotros» (about_image_url), presentaciones.
CREATE TABLE IF NOT EXISTS settings (
  key text NOT NULL PRIMARY KEY,
  value text
);

-- Marca de la siembra única (clave «sembrado_en»). Vive APARTE de settings a propósito: settings se copia de Neon y se compara
-- con el origen, y esta marca solo existe en Turso. Es genérica: la usan db/setup.ts y db/sembrar.ts en todos los proyectos.
CREATE TABLE IF NOT EXISTS meta (
  clave text NOT NULL PRIMARY KEY,
  valor text NOT NULL
);
