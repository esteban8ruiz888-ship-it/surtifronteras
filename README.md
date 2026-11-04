# Surtifronteras

Tienda de productos venezolanos (Next.js + Tailwind v4) con carrito y checkout por
WhatsApp, y un panel de administración en `/admin` para editar productos, precios
e imágenes.

## Desarrollo local

```bash
npm install
npm run dev
```

Abre http://localhost:3000

Sin variables de entorno, la tienda funciona con un **catálogo de ejemplo** (no se
puede editar). Para habilitar el panel `/admin` y la edición, configurá las variables
de abajo.

## Variables de entorno

Creá un archivo `.env.local` en la raíz (no se commitea) con:

```bash
# Contraseña del panel /admin
ADMIN_PASSWORD=elegí-una-contraseña-fuerte

# Secreto para firmar la cookie de sesión. Generá uno con:
#   openssl rand -hex 32
SESSION_SECRET=pegá-acá-un-string-random-largo
```

Con solo estas dos ya podés entrar a `/admin`. Para **guardar** cambios y **subir
fotos** necesitás además Turso y Blob (ver abajo).

## Conectar la base de datos (Turso) y las imágenes (Blob) en Vercel

1. Subí el proyecto a Vercel (`vercel` o conectando el repo de GitHub).
2. Creá la base en [Turso](https://turso.tech) (libSQL = SQLite) y agregá en **Settings →
   Environment Variables** `TURSO_DATABASE_URL` (`libsql://…turso.io`) y `TURSO_AUTH_TOKEN`.
   En Vercel, sin estas variables la tienda **falla a propósito** en vez de mostrar el catálogo
   de ejemplo (así nunca se publican precios falsos).
3. **Create → Blob** (pestaña Storage). Al conectarlo, Vercel inyecta `BLOB_READ_WRITE_TOKEN`.
4. Agregá también `ADMIN_PASSWORD` y `SESSION_SECRET`.
5. Creá las tablas: `npm run db:setup` (idempotente; el catálogo inicial está vacío a propósito:
   se carga desde `/admin`).
6. Redeploy.

El esquema vive en `db/schema.sql`. Ya no se crea ni se altera al vuelo desde la app: una columna
nueva se agrega ahí y en una migración de `db/setup.ts`.

### Pasar los datos de Neon (Postgres) a Turso

Una sola vez, con la base de Turso **vacía** (no corras `db:setup` antes: `db:pasar` crea el esquema solo).
Lee de Neon en una transacción de solo lectura y escribe en Turso en una sola transacción, conservando los ids.

```bash
# NEON_DATABASE_URL, TURSO_DATABASE_URL y TURSO_AUTH_TOKEN en el entorno o en .env.turso.local
npm run db:pasar                              # copia y compara fila por fila (contenido + suma de control)
npm run db:pasar -- --solo-comparar           # no escribe nada: solo compara origen y destino
npm run db:pasar -- --reemplazar=<host>       # si el destino ya tiene datos: confirma escribiendo su host
npm run db:pasar -- --respaldo neondb.dump    # origen = un respaldo de pg_dump en vez de la base viva
```

### Para desarrollar en local

```bash
cp .env.example .env.local      # completá los valores
# TURSO_DATABASE_URL=file:local.db sirve para trabajar sin red
npm run db:setup
npm run dev
```

## Cómo funciona (arquitectura)

- **Datos**: tablas `products` y `settings` en Turso (`lib/db.ts` sobre la capa genérica
  `lib/turso.ts`). Fuera de Vercel y sin `TURSO_DATABASE_URL`, cae en un **fallback de solo
  lectura** con el catálogo semilla (`lib/seed-data.ts`); en Vercel falla en vez de mostrarlo.
- **Pruebas**: `npm test` (node:test + libSQL en memoria/archivo; el origen de `db:pasar` se simula con PGlite).
- **Imágenes**: se suben a Vercel Blob desde el navegador (client upload,
  `app/api/admin/upload/route.ts`), evitando el límite de 1 MB de los Server Actions.
- **Auth**: contraseña única (`ADMIN_PASSWORD`) + cookie de sesión firmada con `jose`
  (`SESSION_SECRET`), httpOnly, 7 días (`lib/auth.ts`). Cada acción valida la sesión
  del lado del servidor.
- **Sincronización**: al guardar en el panel se llama a `revalidatePath('/')` para que
  la tienda refleje el cambio al instante.

## Configuración del negocio

- **Número de WhatsApp** que recibe los pedidos: `WHATSAPP_NUMBER` en
  `lib/store-data.ts` (por ahora es un placeholder — cambialo por el real).
- **Contacto / horarios** de la tienda: `components/site-footer.tsx`.
