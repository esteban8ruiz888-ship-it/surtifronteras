// PROYECTO (SURTIFRONTERAS): lo único que cambia de un repo de la familia a otro, junto con db/schema.sql y db/sembrar.ts.
// Sin "server-only" ni imports de Node: lo leen lib/db.ts (para traducir booleanos), db/pasar.ts (para copiar) y las pruebas.
import { columnasDeTablas, type TablaDef } from "../lib/turso";

/**
 * Tablas de la base VIEJA (Neon) que `npm run db:pasar` copia a Turso, en orden de inserción (si una tabla apunta a otra con
 * una clave foránea, va después). Si el origen trae una tabla o una columna que no está aquí, la copia se detiene: nada se
 * pierde en silencio. Los ids (serial en Postgres) se copian tal cual.
 *
 * De esta lista salen también las columnas booleanas y JSON que lib/turso.ts traduce al leer (COLUMNAS): para agregar una
 * columna `bool`, `json` o `arreglo`, agrégala aquí, en db/schema.sql y en db/fixtures/esquema-postgres.sql.
 * Tipos: texto, entero, numero (decimal: NUMERIC llega como texto desde Postgres), bool, json, arreglo (text[]/jsonb array), fecha.
 */
export const TABLAS: TablaDef[] = [
  {
    nombre: "products",
    clave: ["id"],
    columnas: {
      id: "entero", name: "texto", category: "texto", price: "numero", unit: "texto", image_url: "texto", created_at: "fecha",
      brand: "texto", flavor: "texto", presentation: "texto", grams: "numero", milliliters: "numero", weight_unit: "texto",
      volume_unit: "texto", units_per_box: "entero", allow_half_box: "bool", sold_by_weight: "bool", availability: "texto",
      featured: "bool", is_new: "bool", promo_threshold: "numero", promo_discount: "numero",
    },
  },
  // Clave/valor: guarda el hash de la clave del panel, la imagen de «Sobre nosotros» y las presentaciones.
  { nombre: "settings", clave: ["key"], sensible: true, columnas: { key: "texto", value: "texto" } },
];

/** Si el origen está vacío en alguna de estas, db:pasar se detiene (parece la base equivocada); `--permitir-origen-vacio` lo deja pasar. */
export const TABLAS_MINIMAS = ["products"];

/** Tablas que existen SOLO en Turso (no vienen de Neon, no se copian ni se comparan): la marca de siembra de db:setup. */
export const TABLAS_SOLO_DESTINO = ["meta"];

/** Qué columnas traduce lib/turso.ts al leer. `marcado`, `con_datos`…: alias booleanos de consultas propias (agrégalos aquí si usas otros). */
export const COLUMNAS = columnasDeTablas(TABLAS, { booleanasExtra: [] });
