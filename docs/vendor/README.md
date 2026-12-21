# Vendor App Documentation

> [← Back to Index](../README.md)

---

## Purpose

This section documents the **aasPass Vendor App** (`vendor/`) — a cross-platform management application designed for store owners and vendors on the aasPass hyperlocal commerce platform.

The vendor app allows store merchants to:
- Configure store profile details (name, contact, location coordinates, business registration, GST).
- Set weekly operational hours (per-day opening/closing times and closed flags).
- Configure delivery parameters (minimum order amount, delivery radius in km, delivery fees, free delivery threshold, estimated delivery times).
- Browse master catalog items and onboard products into their personal store catalog with custom MRP, selling price, and featured flags.
- Manage stock inventory with optimistic concurrency control (OCC version checking) and log inventory transactions (`PURCHASE`, `RESTOCK`, `RETURN`, `SALE`, `DAMAGE`, `EXPIRED`).
- View incoming customer orders, manage real-time order lifecycle transitions (`PENDING` → `CONFIRMED` → `PREPARING` → `READY_FOR_PICKUP` / `OUT_FOR_DELIVERY` → `DELIVERED`), and track COD payments.
- Toggle seamlessly between an offline demo preview (in-memory mock store) and live production mode backed by Supabase Auth and the aasPass NestJS API.

---

## Document Index

| Document | Description |
|---|---|
| [App Bootstrap & Layout](./01-bootstrap-layout.md) | Root layout, providers, TanStack Query setup, theme tokens & design system |
| [Navigation & Routing](./02-navigation-routing.md) | Expo Router route tree, tab navigator, and auth redirects |
| [Session & State Management](./03-session-state.md) | Zustand `useSession`, SecureStore/AsyncStorage persistence, demo vs live mode |
| [Domain Models & Business Rules](./04-domain-models-rules.md) | Core TypeScript types, OCC versioning, price validation, stock delta rules, order status machine |
| [API Layer & Integration](./05-api-layer.md) | HTTP client, Supabase authentication, connection settings, REST endpoints, real-time catalog sync |
| [Screens & Feature Reference](./06-screens-features.md) | In-depth walkthrough of all screens: Connect, Auth, Store, Hours, Delivery, Products, Inventory, Orders |

---

## Architecture Overview

The vendor application is a single **Expo / React Native** app:
1. **Screens (`vendor/app/`)**: Expo Router is the only router. The same screens run on Android, iOS, and the web (Expo web, bundled by Metro — `web.bundler: "metro"` in `app.json`), built from React Native components (`ScrollView`, `Pressable`, `TextInput`).
2. **Shared UI (`vendor/src/native/`)**: Cross-platform primitives, palette, toasts, confirmation dialogs, and the offline banner.
3. **Business Core (`vendor/src/features/vendor/`)**: Domain models, validation rules, demo mock datasets, Zustand session state, and API adapters (live backend vs in-memory demo). Screens query data with TanStack Query directly.

```
vendor/
├── app/                              ← Expo Router universal file-system routes
│   ├── _layout.tsx                   ← Root layout (providers, session hydration)
│   ├── index.tsx                     ← Sign-in & mode selector (demo vs live)
│   ├── connect.tsx                   ← Backend & Supabase connection settings
│   ├── (tabs)/                       ← Bottom-tab navigator
│   │   ├── _layout.tsx               ← Tab navigation shell
│   │   ├── orders.tsx                ← Order queue list tab
│   │   ├── products.tsx              ← Product catalog & inventory list tab
│   │   └── store.tsx                 ← Store profile & settings tab
│   ├── orders/
│   │   └── [orderId].tsx             ← Order detail & status progression
│   ├── products/
│   │   ├── new.tsx                   ← Add store product from master catalog
│   │   └── [productId].tsx           ← Edit product & OCC inventory adjustment
│   └── store/
│       ├── hours.tsx                 ← Weekly operating hours editor
│       └── delivery.tsx              ← Delivery radius & fee configuration
├── src/
│   ├── features/vendor/              ← Shared vendor business logic & data layer
│   │   ├── model.ts                  ← Domain types mirroring NestJS DTOs
│   │   ├── rules.ts                  ← Pure business rules (pricing, stock deltas, order states)
│   │   ├── session.ts                ← Zustand session store (mode, token, persistence)
│   │   ├── demo-data.ts              ← Realistic offline mock dataset
│   │   ├── rules.test.ts             ← Vitest business-rule tests
│   │   └── api/
│   │       ├── client.ts             ← Fetch HTTP client with Bearer auth
│   │       ├── config.ts             ← API & Supabase connection URL resolution
│   │       ├── auth.ts               ← Supabase Auth sign-in / sign-out
│   │       ├── env.d.ts              ← Types for EXPO_PUBLIC_* env vars
│   │       └── vendor.ts             ← Unified API adapters (switches live API vs demo DB)
│   ├── native/
│   │   ├── ui.tsx                    ← Cross-platform UI primitives & useVendorMutation
│   │   ├── palette.ts                ← Color tokens
│   │   ├── toast.tsx                 ← Toast host & showToast()
│   │   ├── dialogs.ts                ← Confirmation dialogs
│   │   └── offline-banner.tsx        ← Connectivity banner
│   └── assets/                       ← App icon & images
├── app.json                          ← Expo config (Metro web bundler, typed routes)
├── metro.config.js                   ← Metro bundler config
├── vitest.config.ts                  ← Vitest config
└── package.json
```

---

## Technology Stack

| Category | Technology | Version | Purpose |
|---|---|---|---|
| **Runtime** | React Native | 0.86.3 | Cross-platform app (Android, iOS, web via React Native Web 0.21.4) |
| **Framework** | Expo | 57.0.31 | Universal runtime, tooling & CLI |
| **Routing** | Expo Router | 57.0.29 | File-system routing for native & Expo web (the only router) |
| **Bundler** | Metro (via Expo) | — | Native and web bundles (`web.bundler: "metro"`) |
| **Language** | TypeScript | 6.0.3 | Strict type safety |
| **Client State** | Zustand | ^5.0.15 | Persistent session management |
| **Server State** | TanStack React Query | ^5.101.1 | Async caching, revalidation, and mutations |
| **Auth** | Supabase JS | ^2.118.0 | Email/password authentication |
| **Real-time** | socket.io-client | ^4.8.4 | Live order updates |
| **Icons** | Lucide React Native | 1.61.0 | Consistent iconography |
| **Storage** | Expo SecureStore & AsyncStorage | 57.0.4 / 2.2.0 | Multi-platform secure storage |
| **Images** | Expo Image Picker | ~57.0.20 | Product photo selection |
| **Testing** | Vitest | ^4.1.10 | Unit and business rule tests |

---

## Available Scripts

From the `vendor/` directory:

| Command | Description |
|---|---|
| `npm start` | Starts the Expo development server / Metro bundler |
| `npm run android` | Launches the app in an Android emulator or connected device |
| `npm run ios` | Launches the app in an iOS simulator (macOS required) |
| `npm run web` | Launches the Expo web development preview |
| `npm run typecheck` | Runs the TypeScript compiler (`tsc --noEmit`) to verify types |
| `npm run lint` | Runs Expo linter checks |
| `npm run test` | Executes unit tests with Vitest |
| `npm run format` | Formats all code with Prettier |
