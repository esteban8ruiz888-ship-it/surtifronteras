// GENÉRICO (igual en todos los proyectos de la familia; las tablas a copiar viven en db/tablas.ts).
// Lógica de `npm run db:pasar` (db/pasar-a-turso.ts): copia TODA la base de Postgres (Neon) a Turso (SQLite) y comprueba el
// resultado (filas, contenido y una suma de control por tabla). Sin "server-only": corre desde la terminal con tsx y se prueba con node:test.
//
// Origen: una base Postgres viva (NEON_DATABASE_URL, con `pg`) o un respaldo (.dump de pg_dump, o .sql) que se restaura
// en PGlite EN MEMORIA: nunca se escribe nada en el origen. Destino: una base Turso/libSQL.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { Db, Sentencia, TablaDef, TipoColumna as Tipo } from "../lib/turso";
import { exigirClavesForaneas, migrar } from "./setup";
import { TABLAS, TABLAS_MINIMAS } from "./tablas";

type Tabla = TablaDef;

export type Fila = Record<string, unknown>;
/** Lo único que se le pide al origen: leer filas y cerrarse. */
export interface FuentePg {
  query(sql: string): Promise<Fila[]>;
  cerrar(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------------------------------
// Orígenes
// ---------------------------------------------------------------------------------------------------------------------
/** Postgres vivo (Neon). Una transacción de SOLO LECTURA con una sola foto de los datos. */
export async function fuenteDesdeUrl(url: string): Promise<FuentePg> {
  const { Client } = await import("pg");
  const cliente = new Client({ connectionString: url });
  await cliente.connect();
  await cliente.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  return {
    query: async (sql) => (await cliente.query(sql)).rows as Fila[],
    cerrar: async () => {
      await cliente.query("ROLLBACK").catch(() => {});
      await cliente.end();
    },
  };
}

function buscarPgRestore(env: NodeJS.ProcessEnv = process.env): string {
  // pg_restore NO lee respaldos hechos por un pg_dump más nuevo: se prueban primero las versiones más nuevas.
  const candidatos = [env.PG_RESTORE, ...[19, 18, 17, 16].flatMap((v) => [`/opt/homebrew/opt/postgresql@${v}/bin/pg_restore`, `/usr/local/opt/postgresql@${v}/bin/pg_restore`, `/usr/lib/postgresql/${v}/bin/pg_restore`]), "pg_restore"].filter(Boolean) as string[];
  const ordenados = candidatos.filter((c) => c === "pg_restore" || existsSync(c));
  return ordenados[0] ?? "pg_restore";
}

/** SQL de un respaldo: un .sql tal cual; un .dump (formato custom de pg_dump) pasa por pg_restore (a stdout: no queda copia en disco). */
export function sqlDeRespaldo(ruta: string): string {
  if (!existsSync(ruta)) throw new Error(`No existe el respaldo: ${ruta}`);
  if (/\.sql$/i.test(ruta)) return readFileSync(ruta, "utf8");
  const bin = buscarPgRestore();
  try {
    return execFileSync(bin, ["--no-owner", "--no-privileges", "--no-comments", "-f", "-", ruta], { encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message: string };
    throw new Error(`pg_restore (${bin}) no pudo leer el respaldo. Necesita una versión igual o más nueva que la del pg_dump que lo hizo (defínela con PG_RESTORE=/ruta/pg_restore). ${String(err.stderr ?? err.message).trim()}`);
  }
}

/**
 * Carga el SQL de un respaldo en un PGlite en memoria. El texto de pg_restore trae los datos como bloques
 * `COPY … FROM stdin; … \.`: PGlite no los ejecuta dentro de un script, así que cada bloque se carga con
 * `COPY … FROM '/dev/blob'` (mismo formato texto de Postgres, sin reinterpretar nada). Las líneas `\restrict` /
 * `\unrestrict` (meta-comandos de psql que pg_dump 17.6+/18 agrega) se descartan.
 */
export async function fuenteDesdeSql(sql: string): Promise<FuentePg> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  try {
    await cargarSql(pg, sql);
  } catch (e) {
    await pg.close().catch(() => {});
    throw e;
  }
  return { query: async (q) => (await pg.query(q)).rows as Fila[], cerrar: () => pg.close() };
}

async function cargarSql(pg: import("@electric-sql/pglite").PGlite, sql: string): Promise<void> {
  await pg.waitReady;
  let buffer: string[] = [];
  const vaciar = async () => {
    const texto = buffer.join("\n");
    buffer = [];
    if (texto.trim()) await pg.exec(texto);
  };
  const lineas = sql.split("\n");
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (/^\\(un)?restrict\b/.test(l)) continue;
    if (/^COPY .* FROM stdin;\s*$/.test(l)) {
      await vaciar();
      const datos: string[] = [];
      for (i++; i < lineas.length && lineas[i] !== "\\."; i++) datos.push(lineas[i]);
      if (i >= lineas.length) throw new Error(`El respaldo está truncado: el bloque «${l.slice(0, 60)}» no termina con «\\.». No se carga nada a medias.`);
      if (datos.length) await pg.query(l.replace(/FROM stdin;\s*$/, "FROM '/dev/blob';"), [], { blob: new Blob([datos.join("\n") + "\n"]) });
      continue;
    }
    buffer.push(l);
  }
  await vaciar();
  // pg_restore deja search_path vacío; las consultas de lectura usan public.<tabla>, pero se restablece por si acaso.
  await pg.exec("SET search_path TO public");
}

export const fuenteDesdeRespaldo = (ruta: string) => fuenteDesdeSql(sqlDeRespaldo(ruta));

// ---------------------------------------------------------------------------------------------------------------------
// Forma canónica: la MISMA para lo que sale de Postgres y lo que se lee de Turso, para poder compararlos
// ---------------------------------------------------------------------------------------------------------------------
function ordenar(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordenar);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenar((v as Fila)[k])]));
  return v;
}

/** Fecha → ISO 8601 UTC con milisegundos (Postgres guarda microsegundos; SQLite guarda texto: se trunca a milisegundos). */
export const fechaIso = (v: unknown): string => (v instanceof Date ? v : new Date(String(v))).toISOString();

function canonico(tipo: Tipo, v: unknown): unknown {
  if (v === null || v === undefined) return null;
  switch (tipo) {
    case "texto": return String(v);
    case "entero":
    case "numero": return Number(v);
    case "bool": return v === true || v === 1 || v === "t" || v === "true";
    case "fecha": return fechaIso(v);
    case "json": return ordenar(typeof v === "string" ? JSON.parse(v) : v);
    case "arreglo": return typeof v === "string" ? JSON.parse(v) : v;
  }
}

function filaCanonica(t: Tabla, f: Fila): Fila {
  const salida: Fila = {};
  for (const [col, tipo] of Object.entries(t.columnas)) salida[col] = canonico(tipo, f[col]);
  return salida;
}

/** Lo que se escribe en Turso (los booleanos y los textos JSON los termina de traducir lib/db.ts). */
function valorParaTurso(tipo: Tipo, v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (tipo === "json" || tipo === "arreglo") return JSON.stringify(typeof v === "string" ? JSON.parse(v) : v);
  return canonico(tipo, v);
}

async function leerOrigen(fuente: FuentePg, t: Tabla): Promise<Fila[]> {
  const filas = await fuente.query(`SELECT * FROM public.${t.nombre}`);
  const esperadas = Object.keys(t.columnas);
  for (const f of filas.slice(0, 1)) {
    const reales = Object.keys(f);
    const sobran = reales.filter((c) => !esperadas.includes(c));
    const faltan = esperadas.filter((c) => !reales.includes(c));
    if (sobran.length || faltan.length) throw new Error(`${t.nombre}: el origen no coincide con el esquema esperado (columnas de más: ${sobran.join(", ") || "ninguna"}; de menos: ${faltan.join(", ") || "ninguna"}). Se detiene antes de perder datos.`);
  }
  return filas;
}

// ---------------------------------------------------------------------------------------------------------------------
// Comparación
// ---------------------------------------------------------------------------------------------------------------------
export type ResumenTabla = {
  tabla: string;
  filasOrigen: number;
  filasDestino: number;
  /** Suma de control (16 hex de un SHA-256) del contenido normalizado de la tabla, ordenado: la misma en origen y destino si y solo si el contenido es igual. */
  sumaOrigen: string;
  sumaDestino: string;
  igual: boolean;
  diferencias: string[];
};

const llave = (t: Tabla, f: Fila) => JSON.stringify(t.clave.map((c) => f[c]));
const huella = (f: Fila) => JSON.stringify(f);
/** Huella de toda la tabla: no depende del orden en que cada base devuelva las filas. */
const sumaDeControl = (filas: Fila[]) => createHash("sha256").update(filas.map(huella).sort().join("\n")).digest("hex").slice(0, 16);

/**
 * Compara tabla por tabla: número de filas y contenido normalizado. No devuelve nunca el contenido de una fila (hay datos
 * reales, correos y el hash de la clave): solo conteos, nombres de columnas distintas y, en las tablas que no tienen datos
 * personales, las claves de las filas que difieren.
 */
export async function compararBases(fuente: FuentePg, destino: Db): Promise<ResumenTabla[]> {
  const resumen: ResumenTabla[] = [];
  for (const t of TABLAS) {
    const origen = (await leerOrigen(fuente, t)).map((f) => filaCanonica(t, f));
    const dest = (await destino.query(`SELECT * FROM ${t.nombre}`)).map((f) => filaCanonica(t, f));
    const diferencias: string[] = [];
    if (origen.length !== dest.length) diferencias.push(`filas: origen ${origen.length}, destino ${dest.length}`);
    if (t.clave.length) {
      const enDestino = new Map(dest.map((f) => [llave(t, f), f]));
      const enOrigen = new Map(origen.map((f) => [llave(t, f), f]));
      if (enDestino.size !== dest.length || enOrigen.size !== origen.length) diferencias.push("claves repetidas");
      for (const [k, f] of enOrigen) {
        const d = enDestino.get(k);
        const nombre = t.sensible ? "(fila)" : k;
        if (!d) diferencias.push(`falta en el destino: ${nombre}`);
        else if (huella(d) !== huella(f)) diferencias.push(`distinta: ${nombre}, columnas: ${Object.keys(t.columnas).filter((c) => JSON.stringify(f[c]) !== JSON.stringify(d[c])).join(", ")}`);
      }
      for (const k of enDestino.keys()) if (!enOrigen.has(k)) diferencias.push(`sobra en el destino: ${t.sensible ? "(fila)" : k}`);
    } else {
      // Sin clave primaria: se comparan como conjuntos con repetición.
      const cuenta = new Map<string, number>();
      for (const f of origen) cuenta.set(huella(f), (cuenta.get(huella(f)) ?? 0) + 1);
      for (const f of dest) cuenta.set(huella(f), (cuenta.get(huella(f)) ?? 0) - 1);
      const distintas = [...cuenta.values()].filter((n) => n !== 0).length;
      if (distintas) diferencias.push(`${distintas} contenidos distintos`);
    }
    const sumaOrigen = sumaDeControl(origen);
    const sumaDestino = sumaDeControl(dest);
    if (sumaOrigen !== sumaDestino && !diferencias.length) diferencias.push("la suma de control no coincide");
    resumen.push({ tabla: t.nombre, filasOrigen: origen.length, filasDestino: dest.length, sumaOrigen, sumaDestino, igual: diferencias.length === 0, diferencias });
  }
  const fk = await destino.query("PRAGMA foreign_key_check");
  if (fk.length) resumen.push({ tabla: "(claves foráneas)", filasOrigen: 0, filasDestino: fk.length, sumaOrigen: "", sumaDestino: "", igual: false, diferencias: [`${fk.length} filas con referencia rota`] });
  return resumen;
}

export function exigirIguales(resumen: ResumenTabla[]): void {
  const mal = resumen.filter((r) => !r.igual);
  if (!mal.length) return;
  throw new Error(`La comparación encontró diferencias:\n${mal.map((r) => `  - ${r.tabla}: ${r.diferencias.slice(0, 5).join(" | ")}${r.diferencias.length > 5 ? ` … (+${r.diferencias.length - 5})` : ""}`).join("\n")}`);
}

// ---------------------------------------------------------------------------------------------------------------------
// Copia
// ---------------------------------------------------------------------------------------------------------------------
export async function contarDestino(destino: Db): Promise<Record<string, number>> {
  const salida: Record<string, number> = {};
  for (const t of TABLAS) salida[t.nombre] = (await destino.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t.nombre}`))[0].n;
  return salida;
}

/** Cuántas filas se mandan por INSERT (el tope de variables de SQLite es amplio, pero así los lotes son chicos). */
const VARIABLES_POR_SENTENCIA = 900;

function sentenciasDeCopia(datos: Map<string, Fila[]>, reemplazar: boolean): Sentencia[] {
  const s: Sentencia[] = [];
  if (reemplazar) {
    // En orden inverso al de inserción: primero lo que depende de otras tablas.
    for (const t of [...TABLAS].reverse()) s.push([`DELETE FROM ${t.nombre}`]);
  }
  for (const t of TABLAS) {
    const filas = datos.get(t.nombre) ?? [];
    const cols = Object.keys(t.columnas);
    const porLote = Math.max(1, Math.floor(VARIABLES_POR_SENTENCIA / cols.length));
    for (let i = 0; i < filas.length; i += porLote) {
      const lote = filas.slice(i, i + porLote);
      const params: unknown[] = [];
      const grupos = lote.map((f) => {
        const marcas = cols.map((c) => {
          params.push(valorParaTurso(t.columnas[c], f[c]));
          return `?${params.length}`;
        });
        return `(${marcas.join(", ")})`;
      });
      s.push([`INSERT INTO ${t.nombre} (${cols.join(", ")}) VALUES ${grupos.join(", ")}`, params]);
    }
  }
  return s;
}

export type Opciones = {
  /** Borra lo que haya en el destino antes de copiar (la CLI exige confirmar el host: --reemplazar=<host>). */
  reemplazar?: boolean;
  soloComparar?: boolean;
  /** Deja copiar aunque alguna de TABLAS_MINIMAS (db/tablas.ts) esté vacía en el origen (por defecto se detiene). */
  permitirOrigenVacio?: boolean;
};

/** Host (o ruta, si es un archivo local) del destino: lo que hay que escribir en --reemplazar=<host>. */
export function hostDeDestino(url: string): string {
  if (/^(libsql|https?|wss?):/i.test(url)) return new URL(url.replace(/^libsql:/i, "https:")).hostname;
  return url.replace(/^file:/, "");
}

/** `--reemplazar` sin host, o con otro, no basta: borrar un destino equivocado no tiene vuelta atrás. Devuelve si se reemplaza. */
export function confirmarReemplazo(arg: string | boolean | undefined, urlDestino: string): boolean {
  if (arg === undefined || arg === false) return false;
  const host = hostDeDestino(urlDestino);
  if (arg === true) throw new Error(`--reemplazar borra TODO lo que haya en el destino. Confirma a cuál: --reemplazar=${host}`);
  if (arg.toLowerCase() !== host.toLowerCase()) throw new Error(`--reemplazar=${arg} no coincide con el destino (${host}). No se escribe nada.`);
  return true;
}

async function exigirTablasConocidas(fuente: FuentePg): Promise<void> {
  const reales = (await fuente.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")).map((f) => String(f.table_name));
  const extra = reales.filter((t) => !TABLAS.some((x) => x.nombre === t)).sort();
  if (extra.length) throw new Error(`El origen tiene tablas que no se copian: ${extra.join(", ")}. Se detiene antes de perder datos: agrégalas a TABLAS (db/tablas.ts) y al esquema, o quítalas del origen.`);
}
export type Informe = { tablas: ResumenTabla[]; copiado: boolean };

/**
 * 1) lee TODO el origen; 2) prepara el esquema del destino (idempotente, no siembra nada); 3) se niega si el destino ya
 * tiene datos (salvo `reemplazar`); 4) escribe todo en UNA transacción; 5) compara y lanza si algo difiere.
 */
export async function pasarATurso(fuente: FuentePg, destino: Db, { reemplazar = false, soloComparar = false, permitirOrigenVacio = false }: Opciones = {}): Promise<Informe> {
  await exigirTablasConocidas(fuente);
  if (!soloComparar) {
    await exigirClavesForaneas(destino);
    const datos = new Map<string, Fila[]>();
    for (const t of TABLAS) datos.set(t.nombre, await leerOrigen(fuente, t));
    const vacias = TABLAS_MINIMAS.filter((t) => !datos.get(t)!.length);
    if (vacias.length && !permitirOrigenVacio) {
      throw new Error(`El origen está vacío en: ${vacias.join(", ")}. Parece la base equivocada o un respaldo sin datos, y --reemplazar dejaría el destino sin nada. No se escribe nada. Si de verdad es lo que quieres, usa --permitir-origen-vacio.`);
    }
    await migrar(destino);
    const previos = await contarDestino(destino);
    const conDatos = Object.entries(previos).filter(([, n]) => n > 0);
    if (conDatos.length && !reemplazar) {
      throw new Error(`El destino ya tiene datos (${conDatos.map(([t, n]) => `${t}: ${n}`).join(", ")}). No se copia nada. Si de verdad quieres reemplazarlos, vuelve a correr con --reemplazar=<host del destino>.`);
    }
    await destino.tx(sentenciasDeCopia(datos, reemplazar));
  }
  const tablas = await compararBases(fuente, destino);
  exigirIguales(tablas);
  return { tablas, copiado: !soloComparar };
}
