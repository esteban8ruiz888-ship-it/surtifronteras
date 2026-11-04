// GENÉRICO (igual en todos los proyectos de la familia): prueba la capa libSQL de lib/turso.ts con una tabla propia.
import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { AHORA_SQL, ahoraMasSql, ahoraMenosSql, columnasDeTablas, configTurso, crearDb, dbPerezoso, type TablaDef } from "./turso";
import { crearDbDePrueba, type DbDePrueba } from "./libsql-test-db";

const TABLAS_T: TablaDef[] = [
  { nombre: "t", clave: ["id"], columnas: { id: "entero", activo: "bool", cerrado: "bool", data: "json", tags: "arreglo", creado: "fecha", nota: "texto" } },
];
const columnas = columnasDeTablas(TABLAS_T, { booleanasExtra: ["marcado", "con_datos"] });

let db: DbDePrueba;
before(async () => {
  db = await crearDbDePrueba({ columnas });
  await db.query("CREATE TABLE t (id integer PRIMARY KEY, activo boolean NOT NULL DEFAULT 0, cerrado boolean NOT NULL DEFAULT 0, data text NOT NULL DEFAULT '{}', tags text NOT NULL DEFAULT '[]', creado text, nota text)");
});
after(() => db.cerrar());

test("configuración: TURSO_DATABASE_URL + TURSO_AUTH_TOKEN; las variables de Neon ya no cuentan", () => {
  assert.deepEqual(configTurso({ TURSO_DATABASE_URL: "libsql://surtifronteras.turso.io", TURSO_AUTH_TOKEN: "tok" }), { url: "libsql://surtifronteras.turso.io", authToken: "tok" });
  assert.deepEqual(configTurso({ TURSO_DATABASE_URL: " file:local.db " }), { url: "file:local.db", authToken: undefined });
  assert.equal(configTurso({ DATABASE_URL: "postgres://x", POSTGRES_URL: "postgres://y", DATABASE_URL_DATABASE_URL: "postgres://z" }), null);
  assert.equal(configTurso({ TURSO_DATABASE_URL: "   " }), null);
});

test("columnasDeTablas: saca booleanas y JSON del TABLAS del proyecto (una sola fuente de verdad) y suma los alias", () => {
  assert.deepEqual([...columnas.booleanas].sort(), ["activo", "cerrado", "con_datos", "marcado"]);
  assert.deepEqual(Object.keys(columnas.json).sort(), ["data", "tags"]);
  assert.deepEqual(columnas.json.data(), {});
  assert.deepEqual(columnas.json.tags(), []);
  const con = columnasDeTablas(TABLAS_T, { vacios: { tags: () => null } });
  assert.equal(con.json.tags(), null, "un valor vacío propio manda sobre el de por defecto");
});

test("columnasDeTablas: la misma columna con dos tipos distintos en dos tablas es un error (la traducción es por nombre)", () => {
  const mal: TablaDef[] = [
    { nombre: "a", clave: ["id"], columnas: { id: "entero", activo: "bool" } },
    { nombre: "b", clave: ["id"], columnas: { id: "entero", activo: "texto" } },
  ];
  assert.throws(() => columnasDeTablas(mal), /activo/);
});

test("booleanos: entran como true/false y salen SIEMPRE como boolean (también con SELECT * y alias)", async () => {
  await db.query("INSERT INTO t (id, activo, cerrado) VALUES (?1, ?2, ?3)", [1, true, false]);
  await db.query("INSERT INTO t (id, activo, cerrado) VALUES (?1, ?2, ?3)", [2, false, true]);
  const todas = await db.query<{ id: number; activo: boolean; cerrado: boolean }>("SELECT * FROM t ORDER BY id");
  assert.deepEqual(todas.map((f) => [f.activo, f.cerrado]), [[true, false], [false, true]]);
  const [alias] = await db.query<{ marcado: boolean; con_datos: boolean }>("SELECT (id = 1) AS marcado, (id = 2) AS con_datos FROM t WHERE id = 1");
  assert.deepEqual(alias, { marcado: true, con_datos: false });
  assert.deepEqual((await db.query<{ id: number }>("SELECT id FROM t WHERE activo = 1")).map((f) => f.id), [1]);
  assert.deepEqual((await db.query<{ id: number }>("SELECT id FROM t WHERE NOT activo")).map((f) => f.id), [2]);
});

test("JSON: objetos y arreglos entran como JSON y salen como objetos/arreglos; lo roto no tumba la lectura", async () => {
  await db.query("INSERT INTO t (id, data, tags) VALUES (?1, ?2, ?3)", [10, JSON.stringify({ a: 1, lema: "ñ" }), ["Más pedido", "Nuevo"]]);
  const [f] = await db.query<{ data: unknown; tags: unknown }>("SELECT data, tags FROM t WHERE id = 10");
  assert.deepEqual(f.data, { a: 1, lema: "ñ" });
  assert.deepEqual(f.tags, ["Más pedido", "Nuevo"]);
  await db.query("UPDATE t SET data = ?2 WHERE id = ?1", [10, { z: true }]);
  assert.deepEqual((await db.query<{ data: unknown }>("SELECT data FROM t WHERE id = 10"))[0].data, { z: true });
  await db.query("UPDATE t SET data = 'roto', tags = 'roto' WHERE id = 10");
  const [roto] = await db.query<{ data: unknown; tags: unknown }>("SELECT data, tags FROM t WHERE id = 10");
  assert.deepEqual(roto, { data: {}, tags: [] });
});

test("una base sin columnas configuradas deja los valores tal cual salen de SQLite (0/1, texto)", async () => {
  const cruda = crearDb({ url: ":memory:" });
  try {
    await cruda.query("CREATE TABLE x (activo integer, data text)");
    await cruda.query("INSERT INTO x VALUES (?1, ?2)", [true, "{}"]);
    assert.deepEqual(await cruda.query("SELECT * FROM x"), [{ activo: 1, data: "{}" }]);
  } finally {
    await cruda.cerrar();
  }
});

test("fechas: un Date entra como ISO 8601 UTC en texto y el texto ordena igual que el tiempo", async () => {
  await db.query("INSERT INTO t (id, creado) VALUES (?1, ?2), (?3, ?4)", [20, new Date("2026-10-31T10:00:00.250Z"), 21, new Date("2026-10-31T09:59:59.999Z")]);
  const filas = await db.query<{ id: number; creado: string }>("SELECT id, creado FROM t WHERE id IN (20, 21) ORDER BY creado");
  assert.deepEqual(filas, [{ id: 21, creado: "2026-10-31T09:59:59.999Z" }, { id: 20, creado: "2026-10-31T10:00:00.250Z" }]);
  const [{ hace }] = await db.query<{ hace: number }>(`SELECT (${AHORA_SQL} > ${ahoraMenosSql("'-15 minutes'")}) AS hace`);
  assert.equal(hace, 1);
});

test("AHORA_SQL, ahoraMenosSql y ahoraMasSql tienen el formato del esquema (ISO 8601 UTC con milisegundos)", async () => {
  const formato = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const [{ ahora }] = await db.query<{ ahora: string }>(`SELECT ${AHORA_SQL} AS ahora`);
  assert.match(ahora, formato);
  const [{ antes }] = await db.query<{ antes: string }>(`SELECT ${ahoraMenosSql("?1")} AS antes`, ["-15 minutes"]);
  assert.match(antes, formato);
  assert.ok(antes < ahora);
  const [{ despues }] = await db.query<{ despues: string }>(`SELECT ${ahoraMasSql("?1")} AS despues`, ["+900 seconds"]);
  assert.match(despues, formato);
  assert.ok(despues > ahora);
});

test("undefined entra como NULL y los conteos llegan como number (nunca BigInt)", async () => {
  await db.query("INSERT INTO t (id, nota) VALUES (?1, ?2)", [30, undefined]);
  const [f] = await db.query<{ nota: string | null; n: number; suma: number }>("SELECT nota, COUNT(*) AS n, SUM(id) AS suma FROM t WHERE id = 30");
  assert.equal(f.nota, null);
  assert.equal(typeof f.n, "number");
  assert.equal(typeof f.suma, "number");
  assert.equal(f.n, 1);
});

test("las filas son objetos planos (se pueden comparar y serializar)", async () => {
  const [f] = await db.query("SELECT id, activo FROM t WHERE id = 1");
  assert.deepEqual(Object.keys(f), ["id", "activo"]);
  assert.equal(JSON.stringify(f), '{"id":1,"activo":true}');
});

test("tx: una transacción real que respeta el orden y devuelve las filas de CADA sentencia", async () => {
  const r = await db.tx([
    ["INSERT INTO t (id, nota) VALUES (?1, ?2) RETURNING id", [40, "a"]],
    ["UPDATE t SET nota = nota || ?2 WHERE id = ?1 RETURNING nota", [40, "b"]],
    ["SELECT nota FROM t WHERE id = ?1", [40]],
    ["DELETE FROM t WHERE id = ?1", [999]],
    ["SELECT COUNT(*) AS n FROM t WHERE id = 40"],
  ]);
  assert.equal(r.length, 5);
  assert.deepEqual(r[0], [{ id: 40 }]);
  assert.deepEqual(r[1], [{ nota: "ab" }]);
  assert.deepEqual(r[2], [{ nota: "ab" }]);
  assert.deepEqual(r[3], []);
  assert.deepEqual(r[4], [{ n: 1 }]);
  assert.deepEqual(await db.tx([]), []);
});

test("tx: si una sentencia falla se deshace TODO (nada queda a medias)", async () => {
  await assert.rejects(
    db.tx([
      ["INSERT INTO t (id, nota) VALUES (?1, ?2)", [50, "no debe quedar"]],
      ["INSERT INTO t (id, nota) VALUES (?1, ?2)", [1, "id repetido"]],
    ]),
    /UNIQUE constraint failed/,
  );
  assert.deepEqual(await db.query("SELECT id FROM t WHERE id = 50"), []);
});

test("lectura: varias consultas en una ida y en orden (modo read del batch: no pide el candado de escritura)", async () => {
  const r = await db.lectura([
    ["SELECT id, activo FROM t WHERE id = ?1", [1]],
    ["SELECT COUNT(*) AS n FROM t WHERE id IN (1, 2)"],
  ]);
  assert.deepEqual(r, [[{ id: 1, activo: true }], [{ n: 2 }]]);
  assert.deepEqual(await db.lectura([]), []);
  // OJO: en libSQL local el modo "read" NO impide escribir (no se puede contar con él como protección).
});

test("dbPerezoso: no abre nada al crearse (next build sin variables) y falla claro si falta TURSO_DATABASE_URL", () => {
  const guardada = process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_DATABASE_URL;
  try {
    const getDb = dbPerezoso(columnas);
    assert.equal(typeof getDb, "function");
    assert.throws(() => getDb(), /TURSO_DATABASE_URL/);
  } finally {
    if (guardada !== undefined) process.env.TURSO_DATABASE_URL = guardada;
  }
});

test("dbPerezoso: crea el cliente una sola vez y traduce con las columnas del proyecto", async () => {
  const d = await crearDbDePrueba({ archivo: true });
  const guardada = process.env.TURSO_DATABASE_URL;
  process.env.TURSO_DATABASE_URL = d.url;
  try {
    const getDb = dbPerezoso(columnas);
    assert.equal(getDb(), getDb());
    await getDb().query("CREATE TABLE t (id integer PRIMARY KEY, activo boolean)");
    await getDb().query("INSERT INTO t VALUES (1, 1)");
    assert.deepEqual(await getDb().query("SELECT * FROM t"), [{ id: 1, activo: true }]);
  } finally {
    if (guardada === undefined) delete process.env.TURSO_DATABASE_URL;
    else process.env.TURSO_DATABASE_URL = guardada;
    await d.cerrar();
  }
});

// --- Caché de fetch de Next ---------------------------------------------------------------------------------------
// @libsql/client habla HTTP (hrana) por `fetch`. Next parchea `globalThis.fetch` y cachea por defecto: sin
// `cache: "no-store"` el sitio mostraría datos viejos aunque el panel guarde bien. Estas pruebas comprueban QUÉ le llega al fetch.
const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

async function opcionesDelFetch(fresco: boolean): Promise<{ llamadas: number; caches: (string | undefined)[] }> {
  const caches: (string | undefined)[] = [];
  globalThis.fetch = (async (_entrada: unknown, init?: RequestInit) => {
    caches.push(init?.cache);
    throw new Error("sin red en las pruebas");
  }) as typeof fetch;
  const remota = crearDb({ url: "https://prueba.turso.io", authToken: "token-falso" }, { fresco });
  await assert.rejects(remota.query("SELECT 1"));
  await remota.cerrar();
  return { llamadas: caches.length, caches };
}

test("fetch por defecto (fresco): cada llamada HTTP va con cache: 'no-store'", async () => {
  const r = await opcionesDelFetch(true);
  assert.ok(r.llamadas >= 1, "el cliente usa globalThis.fetch (no uno propio)");
  assert.ok(r.caches.every((c) => c === "no-store"), JSON.stringify(r.caches));
});

test("fresco: false deja el fetch sin opción cache", async () => {
  const r = await opcionesDelFetch(false);
  assert.ok(r.llamadas >= 1);
  assert.ok(r.caches.every((c) => c === undefined), JSON.stringify(r.caches));
});
