// db:setup (esquema + siembra única). La parte de PROYECTO son los conteos y la siembra; el resto es genérico.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { crearDbDePrueba } from "../lib/libsql-test-db";
import { COLUMNAS, TABLAS, TABLAS_SOLO_DESTINO } from "./tablas";
import { exigirClavesForaneas, migrar, setup, sentenciasEsquema } from "./setup";
import { sembrar } from "./sembrar";
import { SEED_PRODUCTS } from "../lib/seed-data";
import type { Product } from "../lib/store-data";

let db: Awaited<ReturnType<typeof crearDbDePrueba>>;
before(async () => {
  db = await crearDbDePrueba({ columnas: COLUMNAS });
});
after(() => db.cerrar());
const conBase = async <T,>(fn: (d: typeof db) => Promise<T>): Promise<T> => {
  const d = await crearDbDePrueba({ columnas: COLUMNAS });
  try {
    return await fn(d);
  } finally {
    await d.cerrar();
  }
};

// El catálogo de Surtifronteras está vacío a propósito (se carga desde /admin): la lógica de siembra se prueba con una muestra.
const producto = (id: number, extra: Partial<Product> = {}): Product => ({
  id, name: `Producto ${id}`, category: "viveres", price: 1000 * id, unit: "unidad", imageUrl: null, brand: "", flavor: "", presentation: "",
  grams: null, milliliters: null, weightUnit: "g", volumeUnit: "ml", unitsPerBox: null, allowHalfBox: true, soldByWeight: false,
  availability: "available", featured: false, isNew: false, promoThreshold: null, promoDiscount: null, ...extra,
});
const MUESTRA = [producto(1, { name: "Arroz", price: 4500 }), producto(2, { category: "bebidas", featured: true, allowHalfBox: false, grams: 250.5 })];

const contar = async (d: typeof db, tabla: string) => (await d.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${tabla}`))[0].n;

test("el esquema separa sentencias, no deja vacías, no inserta filas y no usa nada de Postgres", () => {
  const s = sentenciasEsquema();
  assert.equal(s.filter((x) => /^CREATE TABLE IF NOT EXISTS/.test(x)).length, TABLAS.length + TABLAS_SOLO_DESTINO.length);
  assert.ok(s.every((x) => x.length > 10));
  assert.ok(!s.some((x) => /^INSERT/i.test(x)), "el esquema no siembra: así db:pasar puede copiar a una base recién creada");
  assert.ok(!s.some((x) => /jsonb|serial|::|now\(\)|timestamptz|\bint\b|numeric\(/i.test(x)), "sin tipos ni funciones de Postgres");
});

test("migrar crea las tablas del proyecto y es idempotente", async () => {
  await migrar(db);
  await migrar(db);
  const reales = (await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).map((f) => f.name);
  assert.deepEqual(reales, [...TABLAS.map((t) => t.nombre), ...TABLAS_SOLO_DESTINO].sort());
});

test("db:setup con el catálogo vacío (el real) crea el esquema, no inserta productos y deja la marca", async () => {
  await conBase(async (d) => {
    const r = await setup(d);
    assert.equal(r.sembrado, true);
    assert.equal(await contar(d, "products"), SEED_PRODUCTS.length);
    assert.equal((await d.query("SELECT * FROM meta WHERE clave = 'sembrado_en'")).length, 1, "queda la marca de siembra");
    assert.equal(await contar(d, "settings"), 0, "settings queda vacía: la siembra no inventa clave ni imagen");
    assert.equal((await setup(d)).sembrado, false);
  });
});

test("la siembra inserta el catálogo en una base vacía: lo que trae el catálogo, y el resto con los valores por defecto del esquema", async () => {
  await conBase(async (d) => {
    await migrar(d);
    assert.equal(await sembrar(d, MUESTRA), true);
    assert.equal(await contar(d, "products"), MUESTRA.length);
    const [p] = await d.query<{ name: string; price: number; featured: boolean; allow_half_box: boolean; sold_by_weight: boolean; availability: string; brand: string; weight_unit: string; grams: number | null }>("SELECT * FROM products WHERE name = 'Arroz'");
    assert.equal(p.price, 4500);
    assert.equal(p.featured, false);
    assert.equal(p.allow_half_box, true, "DEFAULT 1 del esquema = true en Postgres");
    assert.equal(p.sold_by_weight, false);
    assert.equal(p.availability, "available");
    assert.equal(p.brand, "");
    assert.equal(p.weight_unit, "g");
    assert.equal(p.grams, null);
    assert.equal((await d.query("SELECT * FROM meta WHERE clave = 'sembrado_en'")).length, 1);
  });
});

test("la siembra es idempotente: volver a correrla no duplica ni resucita lo que el dueño borró", async () => {
  await conBase(async (d) => {
    await migrar(d);
    await sembrar(d, MUESTRA);
    await d.query("DELETE FROM products WHERE name = 'Arroz'");
    assert.equal(await sembrar(d, MUESTRA), false);
    assert.equal(await contar(d, "products"), MUESTRA.length - 1);
    await d.query("DELETE FROM products");
    await sembrar(d, MUESTRA);
    assert.equal(await contar(d, "products"), 0, "si borra todo a propósito, no se resiembra");
  });
});

test("la siembra es todo o nada: si una fila no cabe, no queda ni producto ni marca", async () => {
  await conBase(async (d) => {
    await migrar(d);
    await assert.rejects(sembrar(d, [producto(1), producto(2, { name: null as unknown as string })]), /NOT NULL constraint failed/);
    assert.equal(await contar(d, "products"), 0);
    assert.equal(await contar(d, "meta"), 0);
  });
});

test("una base con productos propios pero sin marca (copiada de Neon) no se siembra: solo se marca", async () => {
  await conBase(async (d) => {
    await migrar(d);
    await d.query("INSERT INTO products (id, name, category, price) VALUES (7, 'Mío', 'viveres', 1000)");
    assert.equal(await sembrar(d, MUESTRA), false);
    assert.equal(await contar(d, "products"), 1, "no mezcla el catálogo de ejemplo con datos del dueño");
    assert.equal(await contar(d, "meta"), 1, "queda la marca");
    assert.equal(await sembrar(d, MUESTRA), false);
  });
});

test("no pisa la clave del panel ni las otras settings al volver a correr", async () => {
  await conBase(async (d) => {
    await setup(d);
    await d.query("INSERT INTO settings (key, value) VALUES ('admin_password_hash', 'scrypt$aa$bb'), ('about_image_url', 'https://x/a.jpg')");
    await setup(d);
    assert.deepEqual((await d.query<{ key: string; value: string }>("SELECT key, value FROM settings ORDER BY key")).map((s) => [s.key, s.value]), [
      ["about_image_url", "https://x/a.jpg"],
      ["admin_password_hash", "scrypt$aa$bb"],
    ]);
  });
});

test("sin foreign_keys activo no se escribe nada", async () => {
  await conBase(async (d) => {
    const sinFk = { ...d, query: async (t: string, p?: unknown[]) => (t.trim().toUpperCase() === "PRAGMA FOREIGN_KEYS" ? [{ foreign_keys: 0 }] : d.query(t, p)) } as typeof d;
    await assert.rejects(exigirClavesForaneas(sinFk), /foreign_keys/);
    await assert.rejects(setup(sinFk), /foreign_keys/);
    assert.deepEqual(await d.query("SELECT name FROM sqlite_master WHERE type = 'table'"), [], "ni siquiera se creó el esquema");
  });
});

test("las restricciones del esquema se hacen cumplir (booleanos 0/1, ids y claves únicas)", async () => {
  await migrar(db);
  await assert.rejects(db.query("INSERT INTO products (name, category, featured) VALUES ('x', 'viveres', 5)"), /CHECK constraint failed/);
  await assert.rejects(db.query("INSERT INTO products (id, name, category) VALUES (1, 'a', 'viveres'), (1, 'b', 'viveres')"), /UNIQUE constraint failed/);
  await assert.rejects(db.query("INSERT INTO settings (key, value) VALUES ('k', 'a'), ('k', 'b')"), /UNIQUE constraint failed/);
});
