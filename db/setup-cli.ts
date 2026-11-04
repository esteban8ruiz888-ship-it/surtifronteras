// GENÉRICO. `npm run db:setup`: crea las tablas y siembra el catálogo de ejemplo si la base está vacía y nunca se sembró.
// Lee TURSO_DATABASE_URL y TURSO_AUTH_TOKEN del entorno, de .env.turso.local, de .env.local o de .env.
//
// OJO al migrar desde Neon: NO corras esto antes de `npm run db:pasar` (db:pasar crea el esquema por su cuenta). Si la
// base ya quedó sembrada, db:pasar pide --reemplazar=<host>.
import { configTurso, crearDb } from "../lib/turso";
import { COLUMNAS } from "./tablas";
import { setup } from "./setup";

for (const f of [".env.turso.local", ".env.local", ".env"]) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* no existe: se sigue con el entorno */
  }
}

const cfg = configTurso();
if (!cfg) {
  console.error("Falta TURSO_DATABASE_URL (y TURSO_AUTH_TOKEN si la base es remota). Defínelas en .env.turso.local, en .env.local o en el entorno.");
  process.exit(1);
}

// setup() se niega a escribir si la base no tiene foreign_keys activo (exigirClavesForaneas).
const db = crearDb(cfg, { columnas: COLUMNAS });
// tsx compila este archivo a CommonJS (el package.json no es "type": "module"): sin await de nivel superior.
setup(db)
  .then(async (r) => {
    console.log(`Esquema listo (${r.sentencias} sentencias). ${r.sembrado ? "Catálogo de ejemplo sembrado." : "La base ya tenía datos: no se sembró nada."}`);
    await db.cerrar();
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
