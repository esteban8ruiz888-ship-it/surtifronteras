// GENÉRICO (igual en todos los proyectos de la familia; lo propio es db/schema.sql y db/sembrar.ts).
// Migración + siembra IDEMPOTENTES. Las usa `npm run db:setup` (db/setup-cli.ts).
// Sin "server-only": corren desde la terminal con tsx.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "../lib/turso";
import { sembrar } from "./sembrar";

/** Sentencias de schema.sql (sin comentarios de línea), listas para ejecutar una por una. */
export function sentenciasEsquema(sql: string = readFileSync(join(process.cwd(), "db", "schema.sql"), "utf8")): string[] {
  return sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function migrar(db: Db): Promise<number> {
  const todas = sentenciasEsquema();
  for (const s of todas) await db.query(s);
  return todas.length;
}

/**
 * Las ON DELETE (CASCADE / SET NULL) del esquema dependen de PRAGMA foreign_keys. Si la base no lo tiene en 1 NO se escribe nada:
 * una referencia a una fila que no existe solo la hace cumplir la base.
 */
export async function exigirClavesForaneas(db: Db): Promise<void> {
  const [fk] = await db.query<{ foreign_keys: number }>("PRAGMA foreign_keys");
  if (fk?.foreign_keys !== 1) throw new Error("La base no tiene foreign_keys activo (PRAGMA foreign_keys no es 1): no se escribe nada, porque las claves foráneas no se harían cumplir.");
}

export async function setup(db: Db): Promise<{ sentencias: number; sembrado: boolean }> {
  await exigirClavesForaneas(db);
  const sentencias = await migrar(db);
  const sembrado = await sembrar(db);
  return { sentencias, sembrado };
}
