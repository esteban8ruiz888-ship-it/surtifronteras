// PROYECTO (SURTIFRONTERAS): capa de datos del catálogo sobre Turso (libSQL = SQLite). La conexión, la traducción de booleanos/JSON/fechas
// y el cliente perezoso son genéricos (lib/turso.ts); las tablas y columnas propias están en db/tablas.ts y db/schema.sql.
// El esquema ya NO se crea aquí al vuelo: lo crea `npm run db:setup` (o `npm run db:pasar` al migrar desde Neon).
import type { Availability, CategoryId, Product } from "./store-data";
import { SEED_PRODUCTS } from "./seed-data";
import { COLUMNAS } from "../db/tablas";
import { esEstricto } from "./entorno";
import { dbPerezoso, isDbConfigured } from "./turso";

export { isDbConfigured };

// Dos clientes (los dos perezosos). `getDb` es el FRESCO (fetch con cache: "no-store"): lo usan las escrituras, la clave del panel y
// las lecturas del panel. `getDbTienda` NO fuerza no-store: la portada es ISR (app/page.tsx: revalidate = 300; el panel purga con
// revalidatePath al guardar) y un no-store sacaría a Next de la generación estática: la portada leería Turso (filas leídas del
// plan gratuito compartido) en CADA visita. Las páginas del panel son force-dynamic, así que nunca sirven datos cacheados.
const getDb = dbPerezoso(COLUMNAS);
const getDbTienda = dbPerezoso(COLUMNAS, { fresco: false });

/** Opciones de lectura: `fresco: true` (el panel) fuerza no-store; por defecto es la lectura de la tienda, cacheable por ISR. */
export type OpcionesLectura = { fresco?: boolean };
const leer = (o?: OpcionesLectura) => (o?.fresco ? getDb() : getDbTienda());

// Sin base (TURSO_DATABASE_URL) el storefront sigue andando con el catálogo semilla... salvo EN VERCEL (o con DATOS_ESTRICTO=1):
// ahí, si faltaran las llaves de Turso, la tienda saldría con productos y precios de ejemplo y nadie lo notaría hasta que un
// cliente pida con un precio falso. Entonces se lanza un error.
function sinBase(): boolean {
  if (isDbConfigured()) return false;
  if (esEstricto()) throw new Error("Falta TURSO_DATABASE_URL: no se publica la tienda con datos de ejemplo.");
  return true;
}

type ProductRow = {
  id: number;
  name: string;
  category: string;
  price: number;
  unit: string;
  image_url: string | null;
  brand: string | null;
  flavor: string | null;
  presentation: string | null;
  grams: number | null;
  milliliters: number | null;
  weight_unit: string | null;
  volume_unit: string | null;
  units_per_box: number | null;
  allow_half_box: boolean | null;
  sold_by_weight: boolean | null;
  availability: string | null;
  featured: boolean | null;
  is_new: boolean | null;
  promo_threshold: number | null;
  promo_discount: number | null;
};

function numOrNull(v: number | null): number | null {
  return v == null ? null : Number(v);
}

function toProduct(r: ProductRow): Product {
  return {
    id: Number(r.id),
    name: r.name,
    category: r.category as CategoryId,
    price: Number(r.price),
    unit: r.unit ?? "",
    imageUrl: r.image_url ?? null,
    brand: r.brand ?? "",
    flavor: r.flavor ?? "",
    presentation: r.presentation ?? "",
    grams: numOrNull(r.grams),
    milliliters: numOrNull(r.milliliters),
    weightUnit: r.weight_unit ?? "g",
    volumeUnit: r.volume_unit ?? "ml",
    unitsPerBox: r.units_per_box == null ? null : Number(r.units_per_box),
    allowHalfBox: r.allow_half_box ?? true,
    soldByWeight: r.sold_by_weight ?? false,
    availability: (r.availability as Availability) ?? "available",
    featured: r.featured ?? false,
    isNew: r.is_new ?? false,
    promoThreshold: numOrNull(r.promo_threshold),
    promoDiscount: numOrNull(r.promo_discount),
  };
}

export type ProductInput = {
  name: string;
  category: CategoryId;
  price: number;
  unit: string;
  imageUrl: string | null;
  brand: string;
  flavor: string;
  presentation: string;
  grams: number | null;
  milliliters: number | null;
  weightUnit: string;
  volumeUnit: string;
  unitsPerBox: number | null;
  allowHalfBox: boolean;
  soldByWeight: boolean;
  availability: Availability;
  featured: boolean;
  isNew: boolean;
  promoThreshold: number | null;
  promoDiscount: number | null;
};

export async function getProducts(o?: OpcionesLectura): Promise<Product[]> {
  if (sinBase()) return SEED_PRODUCTS;
  // Agrupa productos iguales/parecidos: por categoría, luego nombre y marca.
  // Así un producto nuevo aparece junto a sus pares y no al final de todo.
  // OJO: SQLite ordena el texto por bytes (mayúsculas antes que minúsculas, «É» después de la «Z»); Postgres usaba su colación.
  const rows = await leer(o).query<ProductRow>("SELECT * FROM products ORDER BY category ASC, name ASC, brand ASC, id ASC");
  return rows.map(toProduct);
}

export async function getProduct(id: number, o?: OpcionesLectura): Promise<Product | null> {
  if (sinBase()) return SEED_PRODUCTS.find((p) => p.id === id) ?? null;
  const rows = await leer(o).query<ProductRow>("SELECT * FROM products WHERE id = ?1", [id]);
  return rows[0] ? toProduct(rows[0]) : null;
}

export async function createProduct(input: ProductInput): Promise<void> {
  await getDb().query(
    `INSERT INTO products
      (name, category, price, unit, image_url, brand, flavor, presentation,
       grams, milliliters, weight_unit, volume_unit, units_per_box, allow_half_box,
       sold_by_weight, availability, featured, is_new, promo_threshold, promo_discount)
     VALUES
      (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)`,
    [
      input.name, input.category, input.price, input.unit, input.imageUrl,
      input.brand, input.flavor, input.presentation,
      input.grams, input.milliliters, input.weightUnit, input.volumeUnit,
      input.unitsPerBox, input.allowHalfBox,
      input.soldByWeight, input.availability, input.featured, input.isNew,
      input.promoThreshold, input.promoDiscount,
    ],
  );
}

export async function updateProduct(id: number, input: ProductInput): Promise<void> {
  await getDb().query(
    `UPDATE products SET
      name = ?2,
      category = ?3,
      price = ?4,
      unit = ?5,
      image_url = ?6,
      brand = ?7,
      flavor = ?8,
      presentation = ?9,
      grams = ?10,
      milliliters = ?11,
      weight_unit = ?12,
      volume_unit = ?13,
      units_per_box = ?14,
      allow_half_box = ?15,
      sold_by_weight = ?16,
      availability = ?17,
      featured = ?18,
      is_new = ?19,
      promo_threshold = ?20,
      promo_discount = ?21
     WHERE id = ?1`,
    [
      id, input.name, input.category, input.price, input.unit, input.imageUrl,
      input.brand, input.flavor, input.presentation,
      input.grams, input.milliliters, input.weightUnit, input.volumeUnit,
      input.unitsPerBox, input.allowHalfBox,
      input.soldByWeight, input.availability, input.featured, input.isNew,
      input.promoThreshold, input.promoDiscount,
    ],
  );
}

export async function deleteProduct(id: number): Promise<void> {
  await getDb().query("DELETE FROM products WHERE id = ?1", [id]);
}

// --- Settings (clave/valor) ---
async function getSetting(key: string, o?: OpcionesLectura): Promise<string | null> {
  if (sinBase()) return null;
  const rows = await leer(o).query<{ value: string | null }>("SELECT value FROM settings WHERE key = ?1", [key]);
  return rows[0]?.value ?? null;
}

async function setSetting(key: string, value: string | null): Promise<void> {
  await getDb().query(
    "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

const ABOUT_IMAGE_KEY = "about_image_url";

export async function getAboutImageUrl(o?: OpcionesLectura): Promise<string | null> {
  return getSetting(ABOUT_IMAGE_KEY, o);
}

export async function setAboutImageUrl(url: string | null): Promise<void> {
  await setSetting(ABOUT_IMAGE_KEY, url);
}

// --- Presentaciones (lista administrable) ---
const PRESENTATIONS_KEY = "presentations";
export const DEFAULT_PRESENTATIONS = [
  "Lata",
  "Botella",
  "Bolsa",
  "Sachet",
  "Caja",
  "Frasco",
  "Paquete",
  "Display",
  "Six-pack",
  "Unidad",
];

export async function getPresentations(o?: OpcionesLectura): Promise<string[]> {
  const raw = await getSetting(PRESENTATIONS_KEY, o);
  if (!raw) return DEFAULT_PRESENTATIONS;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) {
      return parsed;
    }
  } catch {
    // valor corrupto — caemos a los defaults
  }
  return DEFAULT_PRESENTATIONS;
}

export async function setPresentations(list: string[]): Promise<void> {
  const clean = Array.from(
    new Set(list.map((s) => s.trim()).filter(Boolean)),
  );
  await setSetting(PRESENTATIONS_KEY, JSON.stringify(clean));
}

// --- Contraseña del admin (hash guardado en settings) ---
const ADMIN_PASSWORD_HASH_KEY = "admin_password_hash";

/** Hash de la contraseña del admin, o null si nunca se cambió desde el panel. */
export async function getAdminPasswordHash(): Promise<string | null> {
  return getSetting(ADMIN_PASSWORD_HASH_KEY, { fresco: true });
}

export async function setAdminPasswordHash(hash: string): Promise<void> {
  await setSetting(ADMIN_PASSWORD_HASH_KEY, hash);
}
