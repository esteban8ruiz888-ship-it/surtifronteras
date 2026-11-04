// GENÉRICO: un componente "use client" no puede arrastrar @libsql/client (ni la capa de base de datos) al bundle del
// navegador. Sigue los imports (relativos y «@/») de cada archivo "use client" y falla si alguno llega a la base.
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

const RAIZ = process.cwd();
const CARPETAS = ["app", "components", "lib", "hooks", "src"];
const PROHIBIDOS = [/^@libsql\//, /^pg$/, /^@electric-sql\//, /(^|\/)lib\/turso(\.ts)?$/, /(^|\/)lib\/db(\.ts)?$/, /(^|\/)db\//];

function archivos(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "node_modules" || n === ".next" ? [] : archivos(p);
    return /\.(tsx?|mts)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

// Cada import/export con «from» (también en varias líneas) o import de efectos. `soloTipos`: `import type` / `export type` (no llega al bundle).
const importsDe = (src: string) =>
  [...src.matchAll(/(?:^|\n)\s*((?:import|export)\s+(?:type\s+)?)[^'";]*?from\s*["']([^"']+)["']|(?:^|\n)\s*(import)\s*["']([^"']+)["']/g)].map((m) => ({
    spec: m[2] ?? m[4],
    soloTipos: /\btype\s*$/.test(m[1] ?? ""),
  }));

function resolver(desde: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(RAIZ, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(desde), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

test('ningún archivo "use client" llega (directa o indirectamente) a la base de datos', () => {
  const todos = CARPETAS.flatMap((c) => archivos(join(RAIZ, c)));
  const clientes = todos.filter((f) => /^\s*["']use client["']/.test(readFileSync(f, "utf8")));
  assert.ok(clientes.length > 0, "el recorrido encontró componentes de cliente");
  const malos: string[] = [];
  for (const c of clientes) {
    const vistos = new Set<string>();
    const pendientes = [c];
    while (pendientes.length) {
      const f = pendientes.pop()!;
      if (vistos.has(f)) continue;
      vistos.add(f);
      const fuente = readFileSync(f, "utf8");
      // Un archivo "use server" (server actions) es una frontera: al cliente solo le llega una referencia RPC, no sus imports.
      if (f !== c && /^\s*["']use server["']/.test(fuente)) continue;
      for (const { spec, soloTipos } of importsDe(fuente)) {
        if (soloTipos) continue;
        const destino = resolver(f, spec);
        const nombre = destino ? destino.slice(RAIZ.length + 1) : spec;
        if (PROHIBIDOS.some((re) => re.test(spec) || re.test(nombre.replace(/\.tsx?$/, "")))) malos.push(`${c.slice(RAIZ.length + 1)} → ${f.slice(RAIZ.length + 1)} → ${spec}`);
        else if (destino) pendientes.push(destino);
      }
    }
  }
  assert.deepEqual(malos, []);
});
