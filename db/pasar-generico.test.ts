// GENÉRICO (igual en todos los proyectos de la familia): la lógica de db/pasar.ts que no depende de las tablas del proyecto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmarReemplazo, fechaIso, fuenteDesdeSql, hostDeDestino, sqlDeRespaldo } from "./pasar";

test("restaurar un respaldo: los bloques COPY (\\N, tabs, saltos y barras escapados) y los \\restrict de pg_dump", async () => {
  const sql = [
    "\\restrict AbCdEf123",
    "SET statement_timeout = 0;",
    "SELECT pg_catalog.set_config('search_path', '', false);",
    "CREATE TABLE public.login_attempts (ip text NOT NULL, window_start timestamp with time zone DEFAULT now() NOT NULL);",
    "COPY public.login_attempts (ip, window_start) FROM stdin;",
    "a\\tb\t2026-10-01 10:00:00.5+00",
    "c\\\\d\t2026-10-02 08:15:00+00",
    "\\.",
    "CREATE TABLE public.destacados (id integer NOT NULL, imagen text);",
    "COPY public.destacados (id, imagen) FROM stdin;",
    "1\t\\N",
    "2\tv\\nw",
    "\\.",
    "\\unrestrict AbCdEf123",
  ].join("\n");
  const f = await fuenteDesdeSql(sql);
  try {
    assert.deepEqual((await f.query("SELECT ip FROM public.login_attempts ORDER BY ip")).map((r) => r.ip), ["a\tb", "c\\d"]);
    assert.deepEqual(await f.query("SELECT id, imagen FROM public.destacados ORDER BY id"), [{ id: 1, imagen: null }, { id: 2, imagen: "v\nw" }]);
  } finally {
    await f.cerrar();
  }
});

test("un bloque COPY sin \\. al final es un respaldo truncado: error, no datos a medias", async () => {
  const truncado = ["CREATE TABLE public.destacados (id integer NOT NULL, imagen text);", "COPY public.destacados (id, imagen) FROM stdin;", "1\t\\N", "2\tv"].join("\n");
  await assert.rejects(fuenteDesdeSql(truncado), /COPY[\s\S]*terminar|truncado/);
});

test("un respaldo que no existe se rechaza con un mensaje claro", () => {
  assert.throws(() => sqlDeRespaldo("/ruta/que/no/existe.dump"), /No existe el respaldo/);
});

test("--reemplazar exige confirmar el host del destino: --reemplazar=<host>", () => {
  assert.equal(hostDeDestino("libsql://surtifronteras-org.aws-us-east-1.turso.io"), "surtifronteras-org.aws-us-east-1.turso.io");
  assert.equal(hostDeDestino("https://x.turso.io:443/"), "x.turso.io");
  assert.equal(hostDeDestino("file:/tmp/a/b.db"), "/tmp/a/b.db");
  assert.equal(hostDeDestino(":memory:"), ":memory:");
  const url = "libsql://surtifronteras-org.turso.io";
  assert.throws(() => confirmarReemplazo(true, url), /--reemplazar=surtifronteras-org\.turso\.io/);
  assert.throws(() => confirmarReemplazo("otro.turso.io", url), /no coincide/);
  assert.equal(confirmarReemplazo("surtifronteras-org.turso.io", url), true);
  assert.equal(confirmarReemplazo("surtifronteras-ORG.turso.io", url), true);
  assert.equal(confirmarReemplazo(undefined, url), false);
  assert.equal(confirmarReemplazo(false, url), false);
});

test("fechaIso: Postgres guarda microsegundos; Turso, milisegundos ISO en UTC", () => {
  assert.equal(fechaIso("2026-10-30 16:00:00.123456+00"), "2026-10-30T16:00:00.123Z");
  assert.equal(fechaIso(new Date("2026-10-30T11:00:00-05:00")), "2026-10-30T16:00:00.000Z");
});

// Con el respaldo real (que NO está en el repo): RESPALDO_NEON=/ruta/neondb.dump npm test
// (la prueba de ese respaldo contra las tablas del proyecto está en db/pasar-respaldo.test.ts)
