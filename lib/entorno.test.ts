// GENÉRICO.
import { test } from "node:test";
import assert from "node:assert/strict";
import { esEstricto } from "./entorno";

test("en Vercel (cualquier entorno: producción, preview o build) es estricto", () => {
  assert.equal(esEstricto({ VERCEL: "1" }), true);
  assert.equal(esEstricto({ VERCEL: "1", VERCEL_ENV: "preview" }), true);
  assert.equal(esEstricto({ VERCEL_ENV: "production" }), true);
});

test("fuera de Vercel y sin opt-in (desarrollo o build local) no es estricto", () => {
  assert.equal(esEstricto({}), false);
  assert.equal(esEstricto({ NODE_ENV: "production" }), false);
  assert.equal(esEstricto({ NODE_ENV: "development" }), false);
});

test("auto-hospedado: DATOS_ESTRICTO=1 activa el modo estricto", () => {
  assert.equal(esEstricto({ DATOS_ESTRICTO: "1" }), true);
  assert.equal(esEstricto({ DATOS_ESTRICTO: "true" }), true);
  assert.equal(esEstricto({ DATOS_ESTRICTO: "0" }), false);
  assert.equal(esEstricto({ DATOS_ESTRICTO: "" }), false);
});

test("VERCEL vacío no cuenta", () => {
  assert.equal(esEstricto({ VERCEL: "" }), false);
});
