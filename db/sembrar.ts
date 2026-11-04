// PROYECTO (SURTIFRONTERAS): la siembra única del catálogo inicial (hoy vacío). Antes la hacía lib/db.ts (ensureSchema) en cada arranque con
// la tabla vacía; ahora solo la corre `npm run db:setup`, y una sola vez (marca «sembrado_en» en meta).
// Contrato con db/setup.ts: `sembrar(db)` devuelve true si sembró.
import type { Db, Sentencia } from "../lib/turso";
import { SEED_PRODUCTS } from "../lib/seed-data";
import type { Product } from "../lib/store-data";
import { SQL_MARCAR_SEMBRADO, yaSembrado } from "./marca";

// Igual que antes (lib/db.ts, ensureSchema): solo estas 5 columnas; el resto toma los valores por defecto del esquema.
const COLUMNAS_INSERT = "name, category, price, unit, image_url";

// Sin id: la base se los asigna, como antes con el SERIAL de Postgres.
function sentenciasSemilla(productos: Product[]): Sentencia[] {
  const s: Sentencia[] = productos.map((p) => [
    `INSERT INTO products (${COLUMNAS_INSERT}) VALUES (?1, ?2, ?3, ?4, ?5)`,
    [p.name, p.category, p.price, p.unit, p.imageUrl],
  ]);
  // La MARCA va en la misma transacción: o se siembra todo y queda marcada, o no pasa nada.
  s.push([SQL_MARCAR_SEMBRADO]);
  return s;
}

/**
 * Siembra el catálogo (`productos`, por defecto el de lib/seed-data.ts, que en Surtifronteras está vacío a propósito: el real se
 * carga desde /admin) SOLO si la base nunca se sembró. «Nunca se sembró» = sin la marca y sin ningún producto. Si ya tiene
 * productos (una base copiada de Neon, o con datos propios) no se toca nada: solo se deja la marca para que las próximas
 * corridas ni lo consulten. Devuelve true si sembró.
 */
export async function sembrar(db: Db, productos: Product[] = SEED_PRODUCTS): Promise<boolean> {
  if (await yaSembrado(db)) return false;
  const [{ n }] = await db.query<{ n: number }>("SELECT COUNT(*) AS n FROM products");
  if (n > 0) {
    await db.query(SQL_MARCAR_SEMBRADO);
    return false;
  }
  await db.tx(sentenciasSemilla(productos));
  return true;
}
