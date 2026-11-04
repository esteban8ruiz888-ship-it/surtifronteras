// PROYECTO (SURTIFRONTERAS): la capa de datos de lib/db.ts contra libSQL real (SQLite en un archivo temporal). El cliente se crea
// con getDb() desde el entorno, igual que en producción: aquí TURSO_DATABASE_URL apunta al archivo.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { crearDbDePrueba, type DbDePrueba } from "./libsql-test-db";
import { COLUMNAS } from "../db/tablas";
import { migrar } from "../db/setup";
import { SEED_PRODUCTS } from "./seed-data";
import {
  createProduct,
  DEFAULT_PRESENTATIONS,
  deleteProduct,
  getAboutImageUrl,
  getAdminPasswordHash,
  getPresentations,
  getProduct,
  getProducts,
  isDbConfigured,
  setAboutImageUrl,
  setAdminPasswordHash,
  setPresentations,
  updateProduct,
  type ProductInput,
} from "./db";

let db: DbDePrueba;
before(async () => {
  db = await crearDbDePrueba({ archivo: true, columnas: COLUMNAS });
  await migrar(db);
  process.env.TURSO_DATABASE_URL = db.url;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.DATOS_ESTRICTO;
});
after(() => db.cerrar());

const base: ProductInput = {
  name: "ARROZ",
  category: "viveres",
  price: 4500,
  unit: "unidad",
  imageUrl: null,
  brand: "",
  flavor: "",
  presentation: "",
  grams: null,
  milliliters: null,
  weightUnit: "g",
  volumeUnit: "ml",
  unitsPerBox: null,
  allowHalfBox: true,
  soldByWeight: false,
  availability: "available",
  featured: false,
  isNew: false,
  promoThreshold: null,
  promoDiscount: null,
};
const ids = async () => (await getProducts()).map((p) => p.id);

test("isDbConfigured: solo cuenta TURSO_DATABASE_URL (las variables de Neon ya no)", () => {
  assert.equal(isDbConfigured(), true);
  const guardada = process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_DATABASE_URL;
  process.env.DATABASE_URL = "postgres://x";
  try {
    assert.equal(isDbConfigured(), false);
  } finally {
    delete process.env.DATABASE_URL;
    process.env.TURSO_DATABASE_URL = guardada;
  }
});

test("una base vacía devuelve [] / null (no el catálogo de ejemplo: ese solo sale cuando NO hay base)", async () => {
  assert.deepEqual(await getProducts(), []);
  assert.equal(await getProduct(1), null);
  assert.equal(await getAboutImageUrl(), null);
  assert.equal(await getAdminPasswordHash(), null);
});

test("createProduct + getProduct: tipos reales (boolean, number, null) y todos los campos", async () => {
  await createProduct({
    ...base,
    name: "JUGO NÉCTAR",
    category: "bebidas",
    price: 13000,
    imageUrl: "https://x.public.blob.vercel-storage.com/a.jpg",
    brand: "FRICA",
    flavor: "DURAZNO",
    milliliters: 1000,
    volumeUnit: "l",
    unitsPerBox: 12,
    allowHalfBox: false,
    featured: true,
    isNew: true,
    promoThreshold: 6,
    promoDiscount: 10,
  });
  const [p] = await getProducts();
  assert.deepEqual(p, {
    id: p.id,
    name: "JUGO NÉCTAR",
    category: "bebidas",
    price: 13000,
    unit: "unidad",
    imageUrl: "https://x.public.blob.vercel-storage.com/a.jpg",
    brand: "FRICA",
    flavor: "DURAZNO",
    presentation: "",
    grams: null,
    milliliters: 1000,
    weightUnit: "g",
    volumeUnit: "l",
    unitsPerBox: 12,
    allowHalfBox: false,
    soldByWeight: false,
    availability: "available",
    featured: true,
    isNew: true,
    promoThreshold: 6,
    promoDiscount: 10,
  });
  assert.deepEqual(await getProduct(p.id), p);
  assert.equal(await getProduct(p.id + 1000), null);
  const [{ created_at }] = await db.query<{ created_at: string }>("SELECT created_at FROM products WHERE id = ?1", [p.id]);
  assert.match(created_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, "created_at nace con la fecha ISO del esquema");
});

test("el orden del catálogo: categoría, nombre, marca, id (así un producto nuevo queda junto a sus pares)", async () => {
  await db.query("DELETE FROM products");
  await createProduct({ ...base, name: "ZUMO", category: "bebidas", brand: "B" });
  await createProduct({ ...base, name: "ARROZ", category: "viveres", brand: "B" });
  await createProduct({ ...base, name: "ARROZ", category: "viveres", brand: "A" });
  await createProduct({ ...base, name: "ARROZ", category: "viveres", brand: "A" });
  await createProduct({ ...base, name: "AGUA", category: "bebidas", brand: "Z" });
  const orden = (await getProducts()).map((p) => `${p.category}/${p.name}/${p.brand}`);
  assert.deepEqual(orden, ["bebidas/AGUA/Z", "bebidas/ZUMO/B", "viveres/ARROZ/A", "viveres/ARROZ/A", "viveres/ARROZ/B"]);
  const arroces = (await getProducts()).filter((p) => p.name === "ARROZ" && p.brand === "A").map((p) => p.id);
  assert.ok(arroces[0] < arroces[1], "con todo igual, desempata el id");
});

test("updateProduct cambia todos los campos y solo el producto indicado", async () => {
  await db.query("DELETE FROM products");
  await createProduct({ ...base, name: "UNO" });
  await createProduct({ ...base, name: "DOS" });
  const [uno, dos] = await getProducts().then((l) => [l.find((p) => p.name === "UNO")!, l.find((p) => p.name === "DOS")!]);
  await updateProduct(uno.id, { ...base, name: "UNO B", category: "licores", price: 99000, featured: true, soldByWeight: true, allowHalfBox: false, grams: 250.5, availability: "out_of_stock", promoThreshold: 3, promoDiscount: 5 });
  const nuevo = (await getProduct(uno.id))!;
  assert.equal(nuevo.name, "UNO B");
  assert.equal(nuevo.category, "licores");
  assert.equal(nuevo.price, 99000);
  assert.equal(nuevo.featured, true);
  assert.equal(nuevo.soldByWeight, true);
  assert.equal(nuevo.allowHalfBox, false);
  assert.equal(nuevo.grams, 250.5, "los decimales se conservan");
  assert.equal(nuevo.availability, "out_of_stock");
  assert.deepEqual(await getProduct(dos.id), dos, "el otro no cambió");
});

test("deleteProduct borra solo ese; los ids NO se reutilizan (como el SERIAL de Postgres: un carrito viejo no apunta a otro producto)", async () => {
  await db.query("DELETE FROM products");
  await createProduct({ ...base, name: "A" });
  await createProduct({ ...base, name: "B" });
  const [a, b] = (await getProducts()).sort((x, y) => x.id - y.id);
  await deleteProduct(b.id);
  assert.deepEqual(await ids(), [a.id]);
  await createProduct({ ...base, name: "C" });
  const c = (await getProducts()).find((p) => p.name === "C")!;
  assert.ok(c.id > b.id, `el id nuevo (${c.id}) es mayor que el borrado (${b.id})`);
});

test("lo que se guarda con comillas, tildes, emoji y punto y coma sale igual (SQL con parámetros)", async () => {
  await db.query("DELETE FROM products");
  const nombre = `Ñandú "extra"; DROP TABLE products; -- 'x' 🇨🇴 100%_`;
  await createProduct({ ...base, name: nombre });
  assert.equal((await getProducts())[0].name, nombre);
  assert.equal((await db.query<{ n: number }>("SELECT COUNT(*) AS n FROM products"))[0].n, 1);
});

test("settings: imagen de «Sobre nosotros» (guardar, cambiar y quitar) sin duplicar la fila", async () => {
  assert.equal(await getAboutImageUrl(), null);
  await setAboutImageUrl("https://x/1.jpg");
  assert.equal(await getAboutImageUrl(), "https://x/1.jpg");
  await setAboutImageUrl("https://x/2.jpg");
  assert.equal(await getAboutImageUrl(), "https://x/2.jpg");
  await setAboutImageUrl(null);
  assert.equal(await getAboutImageUrl(), null);
  assert.equal((await db.query<{ n: number }>("SELECT COUNT(*) AS n FROM settings WHERE key = 'about_image_url'"))[0].n, 1);
});

test("presentaciones: por defecto, guardadas (sin vacías ni repetidas) y un valor corrupto cae al defecto", async () => {
  assert.deepEqual(await getPresentations(), DEFAULT_PRESENTATIONS);
  await setPresentations(["  Lata ", "Lata", "", "Frasco", "  "]);
  assert.deepEqual(await getPresentations(), ["Lata", "Frasco"]);
  await db.query("UPDATE settings SET value = 'no es json' WHERE key = 'presentations'");
  assert.deepEqual(await getPresentations(), DEFAULT_PRESENTATIONS);
  await db.query("UPDATE settings SET value = '[1,2]' WHERE key = 'presentations'");
  assert.deepEqual(await getPresentations(), DEFAULT_PRESENTATIONS);
});

test("hash de la clave del panel: se guarda, se cambia (upsert) y no toca las otras claves", async () => {
  await setAboutImageUrl("https://x/3.jpg");
  assert.equal(await getAdminPasswordHash(), null);
  await setAdminPasswordHash("scrypt$aa$bb");
  assert.equal(await getAdminPasswordHash(), "scrypt$aa$bb");
  await setAdminPasswordHash("scrypt$cc$dd");
  assert.equal(await getAdminPasswordHash(), "scrypt$cc$dd");
  assert.equal(await getAboutImageUrl(), "https://x/3.jpg");
});

test("sin base de datos, FUERA de Vercel: la tienda muestra el catálogo de ejemplo y el panel no guarda", async () => {
  const guardada = process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_DATABASE_URL;
  try {
    assert.equal((await getProducts()).length, SEED_PRODUCTS.length);
    assert.deepEqual(await getProducts(), SEED_PRODUCTS);
    assert.deepEqual(await getProduct(1), SEED_PRODUCTS.find((p) => p.id === 1) ?? null);
    assert.equal(await getProduct(-1), null);
    assert.equal(await getAboutImageUrl(), null);
    assert.equal(await getAdminPasswordHash(), null);
    assert.deepEqual(await getPresentations(), DEFAULT_PRESENTATIONS);
    await assert.rejects(createProduct(base), /TURSO_DATABASE_URL/);
    await assert.rejects(setAdminPasswordHash("x"), /TURSO_DATABASE_URL/);
  } finally {
    process.env.TURSO_DATABASE_URL = guardada;
  }
});

test("sin base de datos, EN VERCEL: falla en vez de publicar el catálogo de ejemplo", async () => {
  const guardada = process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_DATABASE_URL;
  process.env.VERCEL = "1";
  try {
    await assert.rejects(getProducts(), /TURSO_DATABASE_URL/);
    await assert.rejects(getProduct(1), /TURSO_DATABASE_URL/);
    await assert.rejects(getAboutImageUrl(), /TURSO_DATABASE_URL/);
    await assert.rejects(getAdminPasswordHash(), /TURSO_DATABASE_URL/);
    await assert.rejects(getPresentations(), /TURSO_DATABASE_URL/);
  } finally {
    delete process.env.VERCEL;
    process.env.TURSO_DATABASE_URL = guardada;
  }
});

test("el SQL del proyecto no usa LIKE/lower/upper ni nada de Postgres (SQLite no ignora tildes con ellos)", () => {
  // SQLite solo pasa a minúsculas el ASCII: lower('Á') sigue siendo 'Á' y LIKE tampoco ignora tildes. Si algún día se
  // agrega una búsqueda al SQL hay que resolverlo a propósito.
  for (const archivo of ["lib/db.ts", "db/sembrar.ts", "db/setup.ts", "db/schema.sql"]) {
    const sql = readFileSync(join(process.cwd(), archivo), "utf8").replace(/--.*$/gm, "").replace(/\/\/.*$/gm, "");
    assert.ok(!/\bI?LIKE\b|\blower\s*\(|\bupper\s*\(/i.test(sql), `${archivo} usa LIKE/lower/upper`);
    assert.ok(!/\$\d|::\w|\bnow\(\)|\bILIKE\b|\bserial\b|\bunnest\b|\bANY\s*\(/i.test(sql), `${archivo} conserva sintaxis de Postgres`);
  }
});

test("no queda nada de Neon en el código de la app (pg solo vive en db/pasar*)", () => {
  const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
  assert.ok(!("@neondatabase/serverless" in { ...pkg.dependencies, ...pkg.devDependencies }));
  for (const archivo of ["lib/db.ts", "lib/auth.ts", "lib/turso.ts", "app/admin/actions.ts", "app/page.tsx"]) {
    assert.ok(!/neondatabase|DATABASE_URL|POSTGRES_URL/.test(readFileSync(join(process.cwd(), archivo), "utf8").replace(/TURSO_DATABASE_URL/g, "")), archivo);
  }
});
