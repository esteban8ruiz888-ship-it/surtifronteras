// GENÉRICO. La marca de la siembra única (tabla meta, clave «sembrado_en»). La usan db/setup.ts y db/sembrar.ts.
import { AHORA_SQL, type Db } from "../lib/turso";

/** Deja la marca de que la base ya pasó por la siembra (o ya tenía datos propios). Si el dueño borra todo a propósito, correr el setup no lo resucita. */
export const SQL_MARCAR_SEMBRADO = `INSERT INTO meta (clave, valor) VALUES ('sembrado_en', ${AHORA_SQL}) ON CONFLICT (clave) DO NOTHING`;

export async function yaSembrado(db: Db): Promise<boolean> {
  return (await db.query("SELECT 1 FROM meta WHERE clave = 'sembrado_en'")).length > 0;
}
