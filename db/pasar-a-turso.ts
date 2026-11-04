// GENÉRICO. `npm run db:pasar`: copia la base de Neon (Postgres) a Turso y comprueba que quedó igual.
//
//   Origen  (uno de los dos):  NEON_DATABASE_URL=postgres://…   |   --respaldo ruta/al/neondb.dump (o .sql)
//   Destino:                   TURSO_DATABASE_URL + TURSO_AUTH_TOKEN (del entorno, .env.turso.local, .env.local o .env)
//   --reemplazar=<host>        borra lo que haya en el destino antes de copiar; hay que escribir el host del destino para confirmar
//                              (sin esto, si el destino tiene datos, se niega)
//   --permitir-origen-vacio    deja copiar aunque alguna de TABLAS_MINIMAS (db/tablas.ts) esté vacía en el origen (por defecto se detiene)
//   --solo-comparar            no escribe nada: solo compara origen y destino
//
// No imprime el contenido de ninguna fila (hay el hash de la clave del panel): solo conteos y suma de control por tabla.
// NUNCA escribe en el origen: la conexión a Neon es una transacción de solo lectura.
import { configTurso, crearDb } from "../lib/turso";
import { COLUMNAS } from "./tablas";
import { confirmarReemplazo, fuenteDesdeRespaldo, fuenteDesdeUrl, pasarATurso, type FuentePg } from "./pasar";

for (const f of [".env.turso.local", ".env.local", ".env"]) {
  try {
    process.loadEnvFile(f);
  } catch {
    /* no existe: se sigue con el entorno */
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const i = args.indexOf("--respaldo");
  const respaldo = i >= 0 ? args[i + 1] : undefined;
  if (i >= 0 && !respaldo) throw new Error("--respaldo necesita la ruta del archivo.");
  const arg = args.find((a) => a === "--reemplazar" || a.startsWith("--reemplazar="));
  const permitirOrigenVacio = args.includes("--permitir-origen-vacio");
  const soloComparar = args.includes("--solo-comparar");
  const neon = process.env.NEON_DATABASE_URL?.trim();
  if (respaldo && neon) throw new Error("Hay un respaldo (--respaldo) y también NEON_DATABASE_URL: elige un solo origen.");
  if (!respaldo && !neon) throw new Error("Falta el origen: define NEON_DATABASE_URL o pasa --respaldo ruta/al/neondb.dump.");
  const cfg = configTurso();
  if (!cfg) throw new Error("Falta el destino: define TURSO_DATABASE_URL (y TURSO_AUTH_TOKEN si es remoto).");
  const reemplazar = confirmarReemplazo(arg === undefined ? undefined : arg === "--reemplazar" ? true : arg.slice("--reemplazar=".length), cfg.url);

  const fuente: FuentePg = respaldo ? await fuenteDesdeRespaldo(respaldo) : await fuenteDesdeUrl(neon!);
  const destino = crearDb(cfg, { columnas: COLUMNAS });
  try {
    const informe = await pasarATurso(fuente, destino, { reemplazar, soloComparar, permitirOrigenVacio });
    console.log(informe.copiado ? "Copia terminada y comparada:" : "Comparación (no se escribió nada):");
    for (const t of informe.tablas) console.log(`  ${t.igual ? "OK " : "MAL"} ${t.tabla.padEnd(16)} origen ${String(t.filasOrigen).padStart(5)}  destino ${String(t.filasDestino).padStart(5)}  suma ${t.sumaOrigen || "-"} / ${t.sumaDestino || "-"}`);
    console.log("Todo coincide: filas, contenido y suma de control.");
  } finally {
    await destino.cerrar();
    await fuente.cerrar();
  }
}

// tsx compila este archivo a CommonJS (el package.json no es "type": "module"): sin await de nivel superior.
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
