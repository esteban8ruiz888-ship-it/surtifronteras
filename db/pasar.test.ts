// PROYECTO (SURTIFRONTERAS): db:pasar contra un Postgres simulado (PGlite) con el esquema ANTERIOR de SURTIFRONTERAS
// (db/fixtures/esquema-postgres.sql, el que creaba lib/db.ts en Neon) y datos inventados con los casos difíciles: tildes,
// comillas, NUMERIC como texto, NULL, booleanos nulos, microsegundos, ids con huecos. Nada de esto es de la base real.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { crearDbDePrueba, type DbDePrueba } from "../lib/libsql-test-db";
import { getAboutImageUrl, getAdminPasswordHash, getPresentations, getProduct, getProducts } from "../lib/db";
import { compararBases, contarDestino, exigirIguales, fuenteDesdeSql, pasarATurso, type FuentePg } from "./pasar";
import { COLUMNAS, TABLAS, TABLAS_SOLO_DESTINO } from "./tablas";
import { setup } from "./setup";

const ESQUEMA_PG = readFileSync(join(__dirname, "fixtures", "esquema-postgres.sql"), "utf8");

const DATOS_PG = `
INSERT INTO products (id, name, category, price, unit, image_url, created_at, brand, flavor, presentation, grams, milliliters, weight_unit, volume_unit, units_per_box, allow_half_box, sold_by_weight, availability, featured, is_new, promo_threshold, promo_discount) VALUES
  (227, 'JUGO NÉCTAR "Frica"', 'bebidas', 13000.00, 'unidad', 'https://x.public.blob.vercel-storage.com/a''b.jpg?v=1', '2026-10-30 16:00:00.123456+00', 'FRICA', 'DURAZNO', '', NULL, 1000, 'g', 'l', NULL, false, false, 'available', true, false, NULL, NULL),
  (228, 'Arroz; 100%_x', 'viveres', 4500.50, 'kg', NULL, '2026-10-30 16:00:01+00', '', '', 'Bolsa', 500.5, NULL, 'kg', 'ml', 24, true, true, 'out_of_stock', false, true, 6, 10),
  (505, 'Sin datos', 'varios', 0, '', NULL, '2026-10-31 08:15:00.999999+00', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
  (900, 'Próximamente ñ', 'licores', 99999999.99, 'unidad', NULL, '2026-11-01 00:00:00+00', 'X', 'Y', 'Z', 0.5, 0.25, 'g', 'ml', 1, true, false, 'coming_soon', false, false, 0, 0);
INSERT INTO settings (key, value) VALUES
  ('about_image_url', 'https://x.public.blob.vercel-storage.com/about.jpg'),
  ('presentations', '["Lata","Botella ñ"]'),
  ('admin_password_hash', 'scrypt$aa$bb'),
  ('vacia', NULL);
`;

const CONTEOS = { products: 4, settings: 4 };

let origen: FuentePg;
before(async () => {
  origen = await fuenteDesdeSql(ESQUEMA_PG + DATOS_PG);
});
after(() => origen.cerrar());

const conDestino = async <T,>(fn: (d: DbDePrueba) => Promise<T>, opciones?: { archivo?: boolean }): Promise<T> => {
  const d = await crearDbDePrueba({ columnas: COLUMNAS, ...opciones });
  try {
    return await fn(d);
  } finally {
    await d.cerrar();
  }
};

test("pasa TODAS las tablas y la comparación (filas, contenido y suma de control) da OK", async () => {
  await conDestino(async (d) => {
    const r = await pasarATurso(origen, d);
    assert.equal(r.copiado, true);
    assert.deepEqual(r.tablas.map((t) => t.tabla), TABLAS.map((t) => t.nombre));
    assert.deepEqual(TABLAS.map((t) => t.nombre), ["products", "settings"]);
    assert.ok(r.tablas.every((t) => t.igual));
    assert.deepEqual(await contarDestino(d), CONTEOS);
    for (const t of r.tablas) {
      assert.match(t.sumaOrigen, /^[0-9a-f]{16}$/, t.tabla);
      assert.equal(t.sumaOrigen, t.sumaDestino, `${t.tabla}: la suma de control coincide`);
    }
    assert.equal(new Set(r.tablas.map((t) => t.sumaOrigen)).size, r.tablas.length, "cada tabla tiene su propia suma");
  });
});

test("TABLAS cubre exactamente las tablas del esquema nuevo (si se agrega una tabla a schema.sql, db:pasar la tiene que copiar)", async () => {
  await conDestino(async (d) => {
    await setup(d);
    const reales = (await d.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).map((f) => f.name).sort();
    assert.deepEqual(reales, [...TABLAS.map((t) => t.nombre), ...TABLAS_SOLO_DESTINO].sort());
  });
});

test("y las columnas de TABLAS son las del esquema nuevo (una columna que falte en un lado rompe la copia)", async () => {
  await conDestino(async (d) => {
    await setup(d);
    for (const t of TABLAS) {
      const reales = (await d.query<{ name: string }>(`SELECT name FROM pragma_table_info('${t.nombre}')`)).map((c) => c.name).sort();
      assert.deepEqual(reales, Object.keys(t.columnas).sort(), t.nombre);
    }
  });
});

test("conserva los ids (con huecos); los productos que cree el panel después siguen la numeración sin chocar", async () => {
  await conDestino(async (d) => {
    await pasarATurso(origen, d);
    assert.deepEqual((await d.query<{ id: number }>("SELECT id FROM products ORDER BY id")).map((p) => p.id), [227, 228, 505, 900]);
    const [x] = await d.query<{ id: number }>("INSERT INTO products (name, category) VALUES ('Nuevo', 'varios') RETURNING id");
    assert.equal(x.id, 901);
  });
});

test("convierte números (NUMERIC llega como texto), booleanos (incluidos los nulos) y fechas; el texto queda intacto", async () => {
  await conDestino(async (d) => {
    await pasarATurso(origen, d);
    const [a] = await d.query<Record<string, unknown>>("SELECT * FROM products WHERE id = 227");
    assert.equal(a.name, 'JUGO NÉCTAR "Frica"');
    assert.equal(a.image_url, "https://x.public.blob.vercel-storage.com/a'b.jpg?v=1");
    assert.equal(a.price, 13000);
    assert.equal(a.grams, null);
    assert.equal(a.milliliters, 1000);
    assert.equal(a.volume_unit, "l");
    assert.equal(a.allow_half_box, false);
    assert.equal(a.featured, true);
    assert.equal(a.created_at, "2026-10-30T16:00:00.123Z", "microsegundos de Postgres → milisegundos ISO");
    const [b] = await d.query<Record<string, unknown>>("SELECT * FROM products WHERE id = 228");
    assert.equal(b.name, "Arroz; 100%_x");
    assert.equal(b.price, 4500.5);
    assert.equal(b.grams, 500.5);
    assert.equal(b.units_per_box, 24);
    assert.equal(b.sold_by_weight, true);
    assert.equal(b.is_new, true);
    assert.equal(b.availability, "out_of_stock");
    assert.equal(b.promo_threshold, 6);
    const [c] = await d.query<Record<string, unknown>>("SELECT * FROM products WHERE id = 505");
    assert.equal(c.brand, null, "un NULL del origen sigue siendo NULL");
    assert.equal(c.allow_half_box, null);
    assert.equal(c.featured, null);
    const [e] = await d.query<Record<string, unknown>>("SELECT price, promo_threshold, promo_discount FROM products WHERE id = 900");
    assert.deepEqual(e, { price: 99999999.99, promo_threshold: 0, promo_discount: 0 });
    const s = Object.fromEntries((await d.query<{ key: string; value: string | null }>("SELECT * FROM settings")).map((x) => [x.key, x.value]));
    assert.equal(s.admin_password_hash, "scrypt$aa$bb");
    assert.equal(s.presentations, '["Lata","Botella ñ"]');
    assert.equal(s.vacia, null);
  });
});

test("tras pasar, db:setup NO vuelve a sembrar ni toca nada, y la capa de datos de la app lee lo copiado", async () => {
  await conDestino(async (d) => {
    await pasarATurso(origen, d);
    const r = await setup(d);
    assert.equal(r.sembrado, false, "la base trae contenido propio: solo se marca");
    assert.equal((await contarDestino(d)).products, 4, "no se mezcló el catálogo de ejemplo con lo copiado");
    exigirIguales(await compararBases(origen, d));

    process.env.TURSO_DATABASE_URL = d.url;
    delete process.env.VERCEL;
    const lista = await getProducts();
    assert.deepEqual(lista.map((p) => p.id), [227, 900, 505, 228], "orden: categoría (bebidas, licores, varios, viveres), nombre, marca, id");
    assert.deepEqual(await getProduct(228), {
      id: 228, name: "Arroz; 100%_x", category: "viveres", price: 4500.5, unit: "kg", imageUrl: null, brand: "", flavor: "", presentation: "Bolsa",
      grams: 500.5, milliliters: null, weightUnit: "kg", volumeUnit: "ml", unitsPerBox: 24, allowHalfBox: true, soldByWeight: true,
      availability: "out_of_stock", featured: false, isNew: true, promoThreshold: 6, promoDiscount: 10,
    });
    const sinDatos = (await getProduct(505))!;
    assert.equal(sinDatos.allowHalfBox, true, "un booleano NULL toma el valor por defecto de la app");
    assert.equal(sinDatos.availability, "available");
    assert.equal(sinDatos.weightUnit, "g");
    assert.equal(await getAboutImageUrl(), "https://x.public.blob.vercel-storage.com/about.jpg");
    assert.deepEqual(await getPresentations(), ["Lata", "Botella ñ"]);
    assert.equal(await getAdminPasswordHash(), "scrypt$aa$bb");
  }, { archivo: true });
});

test("se niega a correr si el destino ya tiene datos (y no toca nada); --reemplazar sí lo deja igual al origen", async () => {
  await conDestino(async (d) => {
    await setup(d);
    await d.query("INSERT INTO products (id, name, category) VALUES (7, 'Propio', 'varios')"); // el catálogo de diseño está vacío: algo propio del destino
    await assert.rejects(pasarATurso(origen, d), /ya tiene datos[\s\S]*--reemplazar/);
    assert.equal((await contarDestino(d)).products, 1, "no se tocó nada");
    const r = await pasarATurso(origen, d, { reemplazar: true });
    assert.ok(r.tablas.every((t) => t.igual));
    assert.deepEqual(await contarDestino(d), CONTEOS);
    assert.deepEqual((await d.query<{ id: number }>("SELECT id FROM products ORDER BY id")).map((p) => p.id), [227, 228, 505, 900]);
    assert.equal((await d.query("SELECT * FROM meta WHERE clave = 'sembrado_en'")).length, 1, "la marca de siembra sobrevive: db:setup no resiembra");
  });
});

test("correrlo dos veces seguidas sin --reemplazar se niega la segunda; con --solo-comparar solo compara", async () => {
  await conDestino(async (d) => {
    await pasarATurso(origen, d);
    await assert.rejects(pasarATurso(origen, d), /ya tiene datos/);
    const r = await pasarATurso(origen, d, { soloComparar: true });
    assert.equal(r.copiado, false);
    assert.ok(r.tablas.every((t) => t.igual));
    await setup(d);
    assert.ok((await pasarATurso(origen, d, { soloComparar: true })).tablas.every((t) => t.igual), "db:setup después de pasar no rompe la comparación (la marca vive en meta, que no se compara)");
  });
});

test("la comparación FALLA con error si el contenido difiere, sin imprimir el contenido de las filas", async () => {
  await conDestino(async (d) => {
    await pasarATurso(origen, d);
    await d.query("UPDATE products SET price = price + 1 WHERE id = 227");
    await d.query("UPDATE settings SET value = 'otra' WHERE key = 'admin_password_hash'");
    await d.query("UPDATE products SET featured = 1 WHERE id = 505");
    const r = await compararBases(origen, d);
    assert.deepEqual(r.filter((t) => !t.igual).map((t) => t.tabla), ["products", "settings"]);
    assert.ok(r.filter((t) => !t.igual).every((t) => t.sumaOrigen !== t.sumaDestino), "la suma de control también lo nota");
    assert.throws(() => exigirIguales(r), (e: Error) => {
      assert.match(e.message, /products: distinta: \[227\], columnas: price/);
      assert.match(e.message, /distinta: \[505\], columnas: featured/);
      assert.match(e.message, /settings: distinta: \(fila\), columnas: value/);
      assert.ok(!e.message.includes("otra") && !e.message.includes("scrypt"), "no filtra contenido");
      return true;
    });
    await assert.rejects(pasarATurso(origen, d, { soloComparar: true }), /diferencias/);
  });
});

test("la comparación detecta filas de más y de menos", async () => {
  await conDestino(async (d) => {
    await pasarATurso(origen, d);
    await d.query("INSERT INTO products (id, name, category) VALUES (999, 'Extra', 'varios')");
    await d.query("DELETE FROM settings WHERE key = 'vacia'");
    const r = await compararBases(origen, d);
    assert.match(r.find((t) => t.tabla === "products")!.diferencias.join("|"), /filas: origen 4, destino 5/);
    assert.match(r.find((t) => t.tabla === "products")!.diferencias.join("|"), /sobra en el destino: \[999\]/);
    assert.match(r.find((t) => t.tabla === "settings")!.diferencias.join("|"), /falta en el destino: \(fila\)/);
  });
});

test("todo o nada: si algo del origen no cabe en el destino, el destino queda vacío", async () => {
  const roto = await fuenteDesdeSql(ESQUEMA_PG + DATOS_PG);
  try {
    await conDestino(async (d) => {
      // Una clave NULL en settings (Postgres la aceptaría sin su PRIMARY KEY; SQLite no) hace fallar un tramo tardío de la copia,
      // cuando products ya se escribió: nada debe quedar escrito.
      await roto.query("ALTER TABLE public.settings DROP CONSTRAINT settings_pkey");
      await roto.query("ALTER TABLE public.settings ALTER COLUMN key DROP NOT NULL");
      await roto.query("INSERT INTO public.settings (key, value) VALUES (NULL, 'huérfana')");
      await assert.rejects(pasarATurso(roto, d), /NOT NULL constraint failed/);
      const n = await contarDestino(d);
      assert.ok(Object.values(n).every((x) => x === 0), JSON.stringify(n));
    });
  } finally {
    await roto.cerrar();
  }
});

test("el origen con columnas distintas a las esperadas se rechaza antes de copiar", async () => {
  const otro = await fuenteDesdeSql(ESQUEMA_PG + DATOS_PG);
  try {
    await otro.query("ALTER TABLE public.products ADD COLUMN extra text");
    await conDestino(async (d) => {
      await assert.rejects(pasarATurso(otro, d), /columnas de más: extra/);
      assert.deepEqual(await d.query("SELECT name FROM sqlite_master WHERE type = 'table'"), [], "se detuvo antes de tocar el destino");
    });
  } finally {
    await otro.cerrar();
  }
});

test("un origen con tablas de public que no están en TABLAS se rechaza (no se pierde nada en silencio)", async () => {
  const otro = await fuenteDesdeSql(ESQUEMA_PG + DATOS_PG);
  try {
    await otro.query("CREATE TABLE public.pedidos (id int)");
    await conDestino(async (d) => {
      await assert.rejects(pasarATurso(otro, d), /tablas que no se copian[\s\S]*pedidos/);
      await assert.rejects(pasarATurso(otro, d, { soloComparar: true }), /pedidos/);
    });
  } finally {
    await otro.cerrar();
  }
});

test("origen sin productos: se detiene ANTES de escribir, aun con reemplazar; solo una bandera explícita lo deja pasar", async () => {
  const vacio = await fuenteDesdeSql(ESQUEMA_PG);
  try {
    await conDestino(async (d) => {
      await setup(d);
      await d.query("INSERT INTO products (id, name, category) VALUES (7, 'Propio', 'varios')");
      await assert.rejects(pasarATurso(vacio, d, { reemplazar: true }), /origen está vacío[\s\S]*products/);
      assert.equal((await contarDestino(d)).products, 1, "el destino quedó intacto");
      await pasarATurso(vacio, d, { reemplazar: true, permitirOrigenVacio: true });
      assert.equal((await contarDestino(d)).products, 0);
    });
  } finally {
    await vacio.cerrar();
  }
});

test("un origen con productos pero SIN settings es legítimo (nunca se guardó nada desde el panel)", async () => {
  const sinSettings = await fuenteDesdeSql(ESQUEMA_PG + DATOS_PG);
  try {
    await sinSettings.query("DELETE FROM public.settings");
    await conDestino(async (d) => {
      const r = await pasarATurso(sinSettings, d);
      assert.ok(r.tablas.every((t) => t.igual));
      assert.equal((await contarDestino(d)).settings, 0);
    });
  } finally {
    await sinSettings.cerrar();
  }
});

test("sin claves foráneas activas en el destino NO se escribe nada (db:pasar)", async () => {
  await conDestino(async (d) => {
    const sinFk = { ...d, query: async (t: string, p?: unknown[]) => (t.trim().toUpperCase().startsWith("PRAGMA FOREIGN_KEYS") && !t.includes("=") ? [{ foreign_keys: 0 }] : d.query(t, p)) } as typeof d;
    await assert.rejects(pasarATurso(origen, sinFk), /foreign_keys/);
    assert.deepEqual(await d.query("SELECT name FROM sqlite_master WHERE type = 'table'"), [], "ni siquiera se creó el esquema");
  });
});

test("--solo-comparar NO escribe: ni crea el esquema en un destino sin tablas", async () => {
  await conDestino(async (d) => {
    await assert.rejects(pasarATurso(origen, d, { soloComparar: true }));
    assert.deepEqual(await d.query("SELECT name FROM sqlite_master WHERE type = 'table'"), []);
  });
});

test("el origen NUNCA se escribe: tras pasar, sus tablas siguen idénticas", async () => {
  const antes = JSON.stringify(await origen.query("SELECT * FROM public.products ORDER BY id")) + JSON.stringify(await origen.query("SELECT * FROM public.settings ORDER BY key"));
  await conDestino(async (d) => {
    await pasarATurso(origen, d);
    await pasarATurso(origen, d, { soloComparar: true });
    await pasarATurso(origen, d, { reemplazar: true });
  });
  assert.equal(JSON.stringify(await origen.query("SELECT * FROM public.products ORDER BY id")) + JSON.stringify(await origen.query("SELECT * FROM public.settings ORDER BY key")), antes);
});
