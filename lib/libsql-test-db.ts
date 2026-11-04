// GENÉRICO. SOLO PARA PRUEBAS: un `Db` sobre libSQL local (SQLite real: el mismo motor y casi la misma versión que Turso),
// en memoria o en un archivo temporal, para ejecutar el SQL real del proyecto sin una base remota.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearDb, type Columnas, type DbCerrable } from "./turso";

/** `url`: con `archivo: true`, la del archivo (para abrir OTRA conexión a la misma base y probar escrituras simultáneas). */
export type DbDePrueba = DbCerrable & { url: string };

/**
 * Base nueva y vacía. `archivo: true` usa un archivo temporal (se borra al cerrar) en vez de memoria.
 * `columnas`: las del proyecto (COLUMNAS de db/tablas.ts) para que las lecturas traduzcan booleanos y JSON como en producción.
 */
export async function crearDbDePrueba({ archivo = false, columnas }: { archivo?: boolean; columnas?: Columnas } = {}): Promise<DbDePrueba> {
  if (!archivo) return { ...crearDb({ url: ":memory:" }, { columnas }), url: ":memory:" };
  const carpeta = mkdtempSync(join(tmpdir(), "turso-test-"));
  const url = `file:${join(carpeta, "test.db")}`;
  const db = crearDb({ url }, { columnas });
  return {
    ...db,
    url,
    cerrar: async () => {
      await db.cerrar();
      rmSync(carpeta, { recursive: true, force: true });
    },
  };
}
