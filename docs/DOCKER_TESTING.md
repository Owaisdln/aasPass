# Docker testing environment

This setup runs only the existing NestJS API in Docker. PostgreSQL remains in
Supabase, and the Expo application remains outside Docker. The API connects to
a dedicated Supabase test project using environment variables supplied at
runtime; no environment file or credentials are copied into the image.

## Architecture

- `aaspass-api`: NestJS 11 API, built from `server/Dockerfile` and published at
  `http://localhost:3000`.
- Prisma 7 uses the existing `@prisma/adapter-pg` adapter and the
  `DATABASE_URL` supplied for the test Supabase PostgreSQL database.
- Supabase Auth and Storage use the test project's URL and keys.
- No PostgreSQL or Redis container is added. There is no Redis integration in
  the backend source, and the configured database is Supabase.
- The image uses Node 24, installs from `server/package-lock.json`, generates
  only the Prisma Client, and runs the existing `start:prod` script.
- Migrations are an explicit operator action. Container startup does not apply
  migrations.

## Prerequisites

- Windows 11, Docker Desktop with Docker Compose v2, and Node.js 24/npm.
- A dedicated Supabase **test** project with PostgreSQL, Auth, and Storage
  configured for testing. Do not use production project credentials.
- `server/.env.docker`, filled with the test project's values. This file is
  ignored by Git and excluded from the Docker build context.
- The server's `package-lock.json` is the dependency lockfile used by the image.

## Environment variables

Required by backend validation:

- `DATABASE_URL`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Also set in the supplied files:

- `NODE_ENV` (`test` for this environment)
- `PORT` (`3000`)
- `SUPABASE_CATALOG_BUCKET` (defaults to `aaspass-catalog`)
- `SUPABASE_INVOICE_BUCKET` (defaults to `aaspass-invoices`)

`CORS_ORIGINS` is optional. In test mode, the existing CORS policy allows
localhost and private LAN origins. The service-role key is server-only and must
never be added to Expo/mobile configuration.

Copy the template values manually into `server/.env.docker` and replace every
`REPLACE_WITH_TEST_...` placeholder using the dedicated test project's
credentials. The local file is created with placeholders; no test credentials
were available when this setup was prepared. URL-encode reserved characters in
the PostgreSQL password.

Before any database command, inspect the `DATABASE_URL` hostname only and
compare its project reference with the Supabase test project dashboard. Do not
print or share the full connection string. From Windows CMD, in the `server`
directory:

```cmd
node -e "require('dotenv').config({path:'.env.docker'}); console.log('DATABASE_URL host:', new URL(process.env.DATABASE_URL).hostname)"
```

The output must identify the test project. If it identifies production or a
placeholder, stop and correct `server/.env.docker` before continuing.

## Build and run (Windows CMD)

Run these commands from the repository root:

```cmd
docker compose config >NUL
if errorlevel 1 (echo Compose configuration is invalid.) else (echo Compose configuration is valid.)
docker compose build aaspass-api
docker compose up -d aaspass-api
docker compose ps
docker compose logs -f aaspass-api
```

`docker compose ps` should show the API as healthy after startup. The health
check requests the existing `GET /` endpoint. Check it from another CMD window:

```cmd
curl http://localhost:3000/
```

The endpoint should return the existing successful backend health response.
To stop the test API:

```cmd
docker compose down
```

This does not delete or alter any Supabase data. Do not add `-v` or run database
reset/push commands.

## Prisma migration workflow

The migration history remains the existing three migrations:

- `20260728063016_init`
- `20260729090000_add_store_product_image`
- `20261123010000_add_coupons`

After verifying that `DATABASE_URL` identifies the dedicated test project,
Prisma CLI commands can be run on the host from the `server` directory. The
server dependencies must be installed (`npm ci`). Run in a fresh CMD window so
the parent environment is not changed:

```cmd
cmd /c "set DATABASE_URL= && set DOTENV_CONFIG_PATH=.env.docker && npx prisma migrate status"
```

Review the reported database target and migration state. Only if that target is
the test project, apply pending migrations:

```cmd
cmd /c "set DATABASE_URL= && set DOTENV_CONFIG_PATH=.env.docker && npx prisma migrate deploy"
```

The Prisma config loads `DOTENV_CONFIG_PATH` via `dotenv/config`. Clearing
`DATABASE_URL` in the child CMD lets the value in `.env.docker` take precedence
over an inherited environment variable. Close the CMD window after running the
commands. Never run `prisma migrate reset` or `prisma db push`.

## Expo/mobile connection

Keep Expo running outside Docker. Configure the mobile API base URL for the
device where the app runs:

- Android emulator: `http://10.0.2.2:3000`
- Physical Android device: `http://YOUR_PC_LAN_IP:3000` (use the PC's LAN IP;
  the phone and PC must be on the same network)
- Windows web: `http://localhost:3000`

Use the **test** Supabase URL and public anon key in the mobile environment.
Never put `SUPABASE_SERVICE_ROLE_KEY` or another server secret in Expo.

## Vendor Expo application

The vendor app remains an independent Expo project in `vendor/`. It uses the
existing `aaspass-api` service and the same test Supabase project as the
customer app; it does not connect to PostgreSQL directly.

The vendor app preserves its own environment variable names:

- `EXPO_PUBLIC_AASPASS_API_URL`
- `EXPO_PUBLIC_AASPASS_SUPABASE_URL`
- `EXPO_PUBLIC_AASPASS_SUPABASE_ANON_KEY`

The customer app uses its separate existing names:

- `EXPO_PUBLIC_API_URL`
- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_SUPABASE_CATALOG_BUCKET`

Templates are in `vendor/.env.testing.example` and `mobile/.env.testing.example`.
Local `.env.development.local` overrides have been created with placeholders
and are Git-ignored. Replace the placeholders in both local files with the same
test project's Supabase URL and anon key; keep the existing `.env` files
untouched. Set the backend URL to `http://localhost:3000` for desktop/web. These
are public Expo values; never put a service-role or secret key in either app.

Expo loads `.env.development.local` before `.env` when starting in development.
On Android, both apps normalize localhost to `http://10.0.2.2:3000`. On a
physical Android device, open the app's Connection screen and set the API URL
to `http://YOUR_PC_LAN_IP:3000`. The vendor app also rewrites `localhost` to
`127.0.0.1` on Windows web, which reaches the same PC.

Start the vendor app from a separate Windows CMD window:

```cmd
cd /d C:\path\to\aasPass\vendor
npm ci
npm run start -- --port 8082
```

Start the customer app in another CMD window:

```cmd
cd /d C:\path\to\aasPass\mobile
npm ci
npm run start -- --port 8081
```

Start `aaspass-api` first using the Compose instructions above. Expo can open
either app on an Android emulator with its QR code/Expo Go; use the separate
Metro ports to keep both projects running. For Windows web, add `--web` to the
appropriate `npm run start` command. If an app already has saved connection
settings, use its Connection screen's reset action or set the test API and
Supabase values there; stored settings take precedence over environment
defaults in parts of the apps.

### Vendor authentication and authorization

The vendor app supports Supabase email/password sign-in. It persists the
Supabase access token in platform-appropriate storage, sends it as a Bearer
token to the backend, refreshes it through Supabase, and signs out on backend
401 responses. The orders Socket.IO namespace also receives the access token
and authenticates it on connection.

For synthetic test users, create separate confirmed customer and vendor users
in the **test project's** Supabase Auth dashboard. The vendor app has no
account-registration screen. On a user's first authenticated API request, the
backend creates its application-user record with the default `CUSTOMER` role
if one does not already exist. The vendor can then create its store in the
vendor app; the backend associates that store with the authenticated user ID.
No client-side role override or direct database connection is required. Make
the store active and online in **My store**, add available catalogue products,
and configure stock before attempting an order. The existing backend requires
the base `CUSTOMER` role and catalogue data to exist in the test database.

Vendor access is scoped by authenticated user/store ownership in backend
services. For example, vendor order queries use the signed-in user's store,
and store-owner-only operations check ownership in the database; admin-only
catalogue changes remain admin-only. A missing/invalid/expired token is
rejected by the backend, and the order socket disconnects unauthenticated
clients. Do not bypass these checks or promote a user by changing the client.

The repository includes seed scripts that load `server/.env` directly; do not
run them against this setup as-is. They can target production if that file
contains production settings. For isolated testing, create the Auth users in
the test project's dashboard and create/associate the vendor store through the
authenticated vendor workflow. If the test database lacks its base role or
catalogue data, stop and arrange safe test-database initialization using
test-only server settings before continuing; never point seed scripts at
`server/.env` or run them against production.

### Customer-to-vendor integration test

Use distinct synthetic customer and vendor accounts in the same test Supabase
project. Confirm the backend container is healthy and both apps have the same
test Supabase URL/anon key and API host before creating test records.

1. Sign in to `mobile/` with the synthetic customer account and choose the
   vendor's active, open store.
2. Add an available store product to the cart, add a delivery address if
   required, and place the order.
3. Sign in to `vendor/` with the synthetic vendor account. The new order is
   available in **Orders**; the vendor receives the existing order-created
   realtime notification and the screen also polls for updates.
4. Review the order items and confirm by accepting the order. If an item is
   unavailable, use the existing supported order/replacement actions; do not
   assume there is a separate per-item availability-confirmation control.
5. Advance the order using the status actions shown by the vendor app. Existing
   backend transitions are `PENDING` → `CONFIRMED` → `PREPARING` →
   `READY_FOR_PICKUP` or `OUT_FOR_DELIVERY` → `DELIVERED` (or the allowed
   cancellation/failure transitions).
6. Reopen the same order in the customer app. It receives authenticated
   `order.updated` events and should display the updated backend order status
   and item/order details.
7. Compare the order number, items, quantities, and status in both apps. Use
   only disposable synthetic test records.

Check authorization separately: an unauthenticated request to a protected
endpoint should be rejected, and a vendor must not be able to retrieve or
change another store's order. Confirm the vendor's `/orders/store/me` results
contain only its own store's orders.

## Logs and debugging

```cmd
docker compose ps
docker compose logs --tail=100 aaspass-api
docker compose logs -f aaspass-api
docker compose restart aaspass-api
docker compose config >NUL
if errorlevel 1 (echo Compose configuration is invalid.) else (echo Compose configuration is valid.)
```

If the container exits during configuration validation, check that all required
variables are present and non-placeholder. If the API starts but Prisma cannot
connect, verify the test database URL, password URL-encoding, database
availability, network access, and required Supabase connection settings.

## Common Docker and Supabase errors

- **Docker command not found / daemon unavailable:** install or start Docker
  Desktop, wait for its engine, then retry `docker compose config`.
- **Missing `.env.docker`:** create it from `server/docker.env.example`; never
  use or overwrite `server/.env`.
- **Invalid environment variables:** fill all required test-project values;
  the backend validates URLs and non-empty keys at startup.
- **Prisma DNS/auth/TLS errors:** confirm the project reference and connection
  host, URL-encode reserved password characters, and use the Supabase database
  connection details for the test project.
- **Migration reports pending changes:** verify the project target, then use
  `prisma migrate deploy` to apply the committed migrations. Do not reset or
  push the schema.
- **Phone cannot reach API:** use the PC's LAN IP, confirm both devices share
  the same network, allow inbound TCP port 3000 in Windows Firewall, and check
  that the API container is healthy.
- **Expo app uses the wrong Supabase project:** check the matching app-specific
  variable names in `.env.development.local` and reset any saved Connection
  screen settings. Never copy `server/.env` values into Expo.
- **Both Expo apps contend for a Metro port:** run customer and vendor in
  separate terminals on ports 8081 and 8082 respectively.
- **Vendor account signs in but cannot manage a store:** verify the account is
  active in test Supabase Auth, its backend user is active, and a store is
  associated with that same user ID. The app does not grant roles itself.
- **Orders or realtime updates are missing:** verify the store is active/open,
  products are available and stocked, the vendor token is valid, both apps use
  the same API URL, and the backend Socket.IO endpoint is reachable.
- **Expo web CORS failure in production mode:** set `CORS_ORIGINS` to the exact
  web origin(s). In the supplied test mode, local/private LAN origins are
  already allowed by the existing CORS policy.

## Keep production untouched

Use only the isolated test project's database URL, Supabase URL, anon key, and
server-only service-role key in `server/.env.docker`. This file is Git-ignored
and Docker-ignored. Do not copy values from `server/.env`, add local env files
to the image, or use production credentials for builds, API startup, status
checks, or migrations. Verify the database host is the test project before
running `migrate status` or `migrate deploy`. No database is bundled with
Compose, and no migration runs automatically.
