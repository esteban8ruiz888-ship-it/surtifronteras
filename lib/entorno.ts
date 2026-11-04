// GENÉRICO. ¿Estamos donde NUNCA se deben mostrar datos de ejemplo? Pura: recibe el entorno (se prueba en lib/entorno.test.ts).
//
// Estricto = en Vercel (variable VERCEL, que existe también en previews y en el build) o con
// DATOS_ESTRICTO=1 (para quien lo aloje por su cuenta: `next start` en su propio servidor no trae VERCEL).
// Fuera de eso (desarrollo, o `next build` en el computador sin base) se permite el catálogo de ejemplo.
export function esEstricto(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VERCEL || env.VERCEL_ENV === "production") return true;
  return env.DATOS_ESTRICTO === "1" || env.DATOS_ESTRICTO === "true";
}
