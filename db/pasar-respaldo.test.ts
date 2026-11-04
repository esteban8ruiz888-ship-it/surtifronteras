// Con el respaldo real de Neon (que NO está en el repo): RESPALDO_NEON=/ruta/neondb.dump npm test
// Se salta sola si la variable no está. Usa las TABLAS del proyecto, así que cada repo de la familia lo trae igual.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearDbDePrueba } from "../lib/libsql-test-db";
import { COLUMNAS } from "./tablas";
import { fuenteDesdeRespaldo, pasarATurso } from "./pasar";

const RESPALDO = process.env.RESPALDO_NEON;
test("respaldo real: se restaura y pasa a libSQL con todas las tablas iguales", { skip: !RESPALDO }, async () => {
  const f = await fuenteDesdeRespaldo(RESPALDO!);
  const d = await crearDbDePrueba({ columnas: COLUMNAS });
  try {
    const r = await pasarATurso(f, d);
    assert.ok(r.tablas.every((t) => t.igual));
  } finally {
    await d.cerrar();
    await f.cerrar();
  }
});
