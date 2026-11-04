// GENÉRICO (igual en todos los proyectos de la familia: no se edita por proyecto; lo propio de cada uno vive en db/tablas.ts
// y db/schema.sql). Capa mínima sobre Turso (libSQL = SQLite). Todo el SQL del proyecto pasa por `Db.query` / `Db.tx` con
// texto + parámetros NUMERADOS (?1, ?2…): así se puede armar SQL dinámico (nombre de tabla de una lista fija) y las pruebas
// corren el mismo SQL contra libSQL local (lib/libsql-test-db.ts).
//
// SQLite no tiene boolean, jsonb, text[] ni timestamptz. El esquema (db/schema.sql) los guarda así, y ESTA capa los traduce
// para que el resto de la app siga viendo lo mismo que con Postgres:
//   - boolean     → entero 0/1. Al leer, las columnas booleanas (ver `Columnas`) llegan como true/false.
//   - jsonb/text[] → texto JSON. Al leer, las columnas JSON llegan como objeto/arreglo (NULL sigue siendo NULL); al
//                    escribir, un arreglo u objeto suelto se guarda como JSON.
//   - timestamptz → texto ISO 8601 UTC con milisegundos («2026-10-31T16:04:38.000Z»), que ordena y compara como el
//                    tiempo. Un Date se guarda así. En SQL se usa AHORA_SQL.
//   - COUNT(*), SUM… → number (intMode "number"): nunca BigInt hacia la app.
import { createClient, type Client, type InValue, type ResultSet } from "@libsql/client";

export type Fila = Record<string, unknown>;
export type Sentencia = [texto: string, params?: unknown[]];

export interface Db {
  query<T = Fila>(texto: string, params?: unknown[]): Promise<T[]>;
  /** Varias sentencias de ESCRITURA como UNA transacción (todo o nada). Devuelve las filas de cada una, en orden. */
  tx(sentencias: Sentencia[]): Promise<Fila[][]>;
  /** Varias consultas de SOLO LECTURA en una sola ida y con una misma foto de los datos. No pide el candado de escritura (tx sí: BEGIN IMMEDIATE). Úsala solo con SELECT: el modo «read» no es una protección contra escrituras (en libSQL local las deja pasar). */
  lectura(sentencias: Sentencia[]): Promise<Fila[][]>;
}

export type DbCerrable = Db & { cerrar: () => Promise<void> };

/** «Ahora» en el formato de fecha del esquema (ISO 8601 UTC con milisegundos). */
export const AHORA_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
/** Ese mismo formato, restando un modificador de SQLite: una expresión SQL, p. ej. el parámetro `?2` (con valor «-15 minutes») o el literal `'-1 day'`. */
export const ahoraMenosSql = (modificador: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ${modificador})`;
/** Igual que ahoraMenosSql pero para sumar (el modificador lleva su signo: «+900 seconds»). Es la misma función; el nombre dice la intención. */
export const ahoraMasSql = ahoraMenosSql;

// ---------------------------------------------------------------------------------------------------------------------
// Qué columnas traducir (lo decide cada proyecto en db/tablas.ts; aquí solo se aplica)
// ---------------------------------------------------------------------------------------------------------------------
/** Tipo lógico de cada columna (el de Postgres, para la copia; el de SQLite, para el esquema). `numero` = decimal (NUMERIC → REAL). */
export type TipoColumna = "texto" | "entero" | "numero" | "bool" | "json" | "arreglo" | "fecha";
/** Una tabla del proyecto: db/pasar.ts la copia, y de ella sale la traducción de booleanos y JSON. */
export type TablaDef = { nombre: string; columnas: Record<string, TipoColumna>; clave: string[]; sensible?: boolean };

/** Columnas (por nombre, en cualquier tabla) que se leen como booleano, y las de texto JSON con su valor si el texto está roto. */
export type Columnas = { booleanas: ReadonlySet<string>; json: Record<string, () => unknown> };
export const SIN_COLUMNAS: Columnas = { booleanas: new Set(), json: {} };

/**
 * Deriva las columnas a traducir de TABLAS: una sola lista, así agregar una columna `bool`/`json`/`arreglo` a la tabla no
 * deja la traducción de lectura atrás.
 * - `booleanasExtra`: alias de expresiones booleanas en consultas (p. ej. `SELECT (x IS NOT NULL) AS marcado`).
 * - `vacios`: valor propio para una columna JSON con texto roto (por defecto `{}` para `json` y `[]` para `arreglo`).
 * La traducción es por NOMBRE de columna: la misma columna con dos tipos en dos tablas es un error.
 */
export function columnasDeTablas(tablas: TablaDef[], { booleanasExtra = [], vacios = {} }: { booleanasExtra?: string[]; vacios?: Record<string, () => unknown> } = {}): Columnas {
  const tipos = new Map<string, TipoColumna>();
  for (const t of tablas) {
    for (const [col, tipo] of Object.entries(t.columnas)) {
      const previo = tipos.get(col);
      if (previo && previo !== tipo) throw new Error(`La columna «${col}» es ${previo} en una tabla y ${tipo} en ${t.nombre}: la traducción de lib/turso.ts es por nombre de columna. Cámbiale el nombre a una de las dos.`);
      tipos.set(col, tipo);
    }
  }
  const booleanas = new Set<string>(booleanasExtra);
  const json: Record<string, () => unknown> = {};
  for (const [col, tipo] of tipos) {
    if (tipo === "bool") booleanas.add(col);
    if (tipo === "json") json[col] = vacios[col] ?? (() => ({}));
    if (tipo === "arreglo") json[col] = vacios[col] ?? (() => []);
  }
  return { booleanas, json };
}

function valorDeColumna(c: Columnas, columna: string, v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (c.booleanas.has(columna)) return v === true || (typeof v !== "boolean" && Number(v) === 1);
  const vacio = c.json[columna];
  if (vacio && typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return vacio();
    }
  }
  return v;
}

function filasDe(c: Columnas, rs: ResultSet): Fila[] {
  return rs.rows.map((r) => {
    const f: Fila = {};
    rs.columns.forEach((col, i) => {
      f[col] = valorDeColumna(c, col, r[i]);
    });
    return f;
  });
}

function aValorSql(v: unknown): InValue {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object" && !(v instanceof ArrayBuffer) && !ArrayBuffer.isView(v)) return JSON.stringify(v);
  return v as InValue;
}
const aArgs = (params: unknown[] = []): InValue[] => params.map(aValorSql);

// ---------------------------------------------------------------------------------------------------------------------
// Conexión
// ---------------------------------------------------------------------------------------------------------------------
export type ConfigDb = { url: string; authToken?: string };

/** TURSO_DATABASE_URL (libsql://…turso.io, o file:… en local) + TURSO_AUTH_TOKEN. Sin URL → null. */
export function configTurso(env: Record<string, string | undefined> = process.env): ConfigDb | null {
  const url = env.TURSO_DATABASE_URL?.trim();
  if (!url) return null;
  return { url, authToken: env.TURSO_AUTH_TOKEN?.trim() || undefined };
}

export const isDbConfigured = () => Boolean(configTurso());

/**
 * CRÍTICO: Next.js cachea los fetch por defecto y @libsql/client consulta por fetch (HTTP). Sin `cache: "no-store"` la
 * tienda mostraría datos viejos aunque el panel guarde bien. Por eso `fresco` (por defecto) lo pone en CADA llamada.
 * `fresco: false` es SOLO para quien cachee a propósito la lectura (unstable_cache).
 *
 * @libsql/client recibe un `fetch` propio que resuelve `globalThis.fetch` EN CADA LLAMADA: así usa el fetch que Next
 * parchea (y no el del paquete) y respeta la opción `cache`. Con `file:` o `:memory:` no hay HTTP y `fresco` no cuenta.
 */
export function crearDb(cfg: ConfigDb, { fresco = true, columnas = SIN_COLUMNAS }: { fresco?: boolean; columnas?: Columnas } = {}): DbCerrable {
  const client: Client = createClient({
    url: cfg.url,
    authToken: cfg.authToken,
    intMode: "number",
    fetch: (entrada: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(entrada, fresco ? { ...init, cache: "no-store" } : init),
  });
  return {
    query: async <T,>(texto: string, params: unknown[] = []) => filasDe(columnas, await client.execute({ sql: texto, args: aArgs(params) })) as unknown as T[],
    tx: async (sentencias) => {
      if (!sentencias.length) return [];
      // "write" = BEGIN IMMEDIATE … COMMIT en UNA sola ida (o ROLLBACK si algo falla): las escrituras se serializan.
      const rs = await client.batch(sentencias.map(([sql, params]) => ({ sql, args: aArgs(params) })), "write");
      return rs.map((r) => filasDe(columnas, r));
    },
    lectura: async (sentencias) => {
      if (!sentencias.length) return [];
      const rs = await client.batch(sentencias.map(([sql, params]) => ({ sql, args: aArgs(params) })), "read");
      return rs.map((r) => filasDe(columnas, r));
    },
    cerrar: async () => client.close(),
  };
}

/**
 * Cliente perezoso: no se crea al importar, así `next build` funciona sin TURSO_DATABASE_URL. Se llama una vez por proyecto
 * (lib/db.ts). Lee el entorno en cada llamada y reutiliza el cliente mientras la URL y el token no cambien: sin URL falla
 * siempre (también si antes hubo cliente), y si la URL cambia (pruebas) abre otro.
 */
export function dbPerezoso(columnas: Columnas, opciones: { fresco?: boolean } = {}): () => Db {
  let actual: { llave: string; db: Db } | null = null;
  return () => {
    const cfg = configTurso();
    if (!cfg) throw new Error("No hay base de datos configurada (falta TURSO_DATABASE_URL).");
    const llave = `${cfg.url}\n${cfg.authToken ?? ""}`;
    if (actual?.llave !== llave) actual = { llave, db: crearDb(cfg, { ...opciones, columnas }) };
    return actual.db;
  };
}
