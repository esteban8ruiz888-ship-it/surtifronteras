// PROYECTO (SURTIFRONTERAS): la portada es ISR (app/page.tsx: revalidate = 300). @libsql/client habla HTTP por `fetch`, y un
// fetch con `cache: "no-store"` saca a Next de la generación estática: la portada se renderizaría (y leería filas de Turso) en
// CADA visita. Por eso las lecturas de la tienda NO fuerzan no-store; las del panel y TODAS las escrituras sí (siempre frescas).
// Aquí se comprueba QUÉ le llega al fetch desde las funciones reales de lib/db.ts (HTTP simulado: nunca hay red).
import { afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import {
  createProduct,
  deleteProduct,
  getAboutImageUrl,
  getAdminPasswordHash,
  getPresentations,
  getProduct,
  getProducts,
  setAboutImageUrl,
  setAdminPasswordHash,
  setPresentations,
  updateProduct,
  type ProductInput,
} from "./db";

const fetchOriginal = globalThis.fetch;
before(() => {
  process.env.TURSO_DATABASE_URL = "https://prueba.turso.io";
  process.env.TURSO_AUTH_TOKEN = "token-falso";
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.DATOS_ESTRICTO;
});
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

async function cachesDe(fn: () => Promise<unknown>): Promise<(string | undefined)[]> {
  const caches: (string | undefined)[] = [];
  globalThis.fetch = (async (_entrada: unknown, init?: RequestInit) => {
    caches.push(init?.cache);
    throw new Error("sin red en las pruebas");
  }) as typeof fetch;
  await assert.rejects(fn());
  assert.ok(caches.length >= 1, "la llamada usa globalThis.fetch");
  return caches;
}

const input: ProductInput = {
  name: "A", category: "viveres", price: 1, unit: "unidad", imageUrl: null, brand: "", flavor: "", presentation: "", grams: null,
  milliliters: null, weightUnit: "g", volumeUnit: "ml", unitsPerBox: null, allowHalfBox: true, soldByWeight: false,
  availability: "available", featured: false, isNew: false, promoThreshold: null, promoDiscount: null,
};
const sinCache = (c: (string | undefined)[]) => c.every((x) => x === undefined);
const noStore = (c: (string | undefined)[]) => c.every((x) => x === "no-store");

test("lecturas de la TIENDA (portada, ficha, imagen de «Sobre nosotros»): sin no-store, para que la portada siga siendo ISR", async () => {
  assert.ok(sinCache(await cachesDe(() => getProducts())));
  assert.ok(sinCache(await cachesDe(() => getProduct(1))));
  assert.ok(sinCache(await cachesDe(() => getAboutImageUrl())));
  assert.ok(sinCache(await cachesDe(() => getPresentations())));
});

test("lecturas del PANEL ({ fresco: true }): siempre no-store", async () => {
  assert.ok(noStore(await cachesDe(() => getProducts({ fresco: true }))));
  assert.ok(noStore(await cachesDe(() => getProduct(1, { fresco: true }))));
  assert.ok(noStore(await cachesDe(() => getAboutImageUrl({ fresco: true }))));
  assert.ok(noStore(await cachesDe(() => getPresentations({ fresco: true }))));
});

test("la clave del panel y TODAS las escrituras: siempre no-store", async () => {
  assert.ok(noStore(await cachesDe(() => getAdminPasswordHash())));
  for (const escribir of [
    () => createProduct(input),
    () => updateProduct(1, input),
    () => deleteProduct(1),
    () => setAboutImageUrl("https://x/a.jpg"),
    () => setPresentations(["Lata"]),
    () => setAdminPasswordHash("scrypt$aa$bb"),
  ]) {
    assert.ok(noStore(await cachesDe(escribir)));
  }
});
