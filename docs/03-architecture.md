# 03 — System Architecture

> [← Back to Index](../README.md)

---

## Purpose

This document details the end-to-end architecture of the **aasPass Hyperlocal Commerce Platform**. It outlines the core architectural principles, subsystem relationships, runtime data flows, request pipelines, security models, and infrastructure dependencies across all platform tiers:

1. **Core Backend API Server** (`server/`) — NestJS, Prisma ORM, PostgreSQL, Supabase Auth, Socket.IO
2. **Customer Mobile Application** (`mobile/`) — React Native, Expo Router, Zustand, TanStack Query
3. **Vendor Portal Application** (`vendor/`) — Universal Expo (Android, iOS, web), Expo Router, Zustand, TanStack Query, OCC Inventory
4. **MCP AI Assistant Server** (`mcp-server/`) — Model Context Protocol, 53 Agent Tools, Context Engine

---

## 1. High-Level System Architecture

```mermaid
graph TB
  subgraph Clients["Clients & Extended Tier"]
    MOB["Customer Mobile App<br/><b>React Native & Expo Router</b><br/>• Store & Product Browsing<br/>• Multi-Store Cart & Checkout<br/>• Realtime Catalog Sync<br/>• Order Tracking & Invoices"]
    VEN["Vendor Portal App<br/><b>React Native & Expo Router (Native + Web)</b><br/>• Store Profile, Hours & Delivery<br/>• Master Catalog Onboarding<br/>• OCC Inventory Ledger<br/>• Order Packing & COD Workflow"]
    MCP["MCP AI Assistant Server<br/><b>TypeScript & Model Context Protocol</b><br/>• Multi-Provider LLM Fallback<br/>• Context Engine & Memory Store<br/>• 53 Domain & System Tools<br/>• Workspace Analysis"]
  end

  subgraph API["Backend API Layer — NestJS Server (:3000)"]
    BOOT["main.ts · Bootstrap"]
    ROOT["AppModule · Root DI Container"]

    subgraph Security["Security & Auth Pipeline"]
      SUPA_GUARD["SupabaseAuthGuard (JWT Verification)"]
      RBAC_GUARD["RolesGuard & Permission Decorators"]
      VAL_PIPE["ValidationPipe (whitelist, transform)"]
      FILTER["Global HttpExceptionFilter"]
    end

    subgraph DomainModules["Core Domain Modules"]
      AUTH_MOD["Auth & Users Module<br/>(/auth, /users)"]
      STORE_MOD["Stores Module<br/>(/stores)"]
      CATALOG_MOD["Catalog & Inventory Module<br/>(/catalog, /inventory)"]
      WISH_MOD["Wishlist Module<br/>(/wishlist)"]
      ORDER_MOD["Orders Module<br/>(/orders)"]
      PAYMENT_MOD["Payments Module<br/>(/payments)"]
    end

    subgraph RealtimeLayer["Realtime Gateway"]
      WS_CATALOG["Socket.IO Gateway<br/>Namespace: /catalog<br/>Event: catalog.updated"]
    end
  end

  subgraph DataLayer["Persistence & External Services"]
    PRISMA["Prisma ORM Client"]
    PG[("PostgreSQL Database<br/>Port: 5432 · DB: aaspass")]
    SUPA_EXT[("Supabase Auth<br/>Identity Provider & JWT Issuer")]
    RAZORPAY["Razorpay Payment Gateway<br/>Order Creation & Signature Verification"]
  end

  MOB -->|"HTTPS REST & Socket.IO"| API
  VEN -->|"HTTPS REST & Socket.IO"| API
  MCP -->|"Tool Invocations & REST"| API
  BOOT --> ROOT
  ROOT --> Security
  ROOT --> DomainModules
  ROOT --> RealtimeLayer
  DomainModules --> PRISMA
  PRISMA --> PG
  Security -.->|"Verify Token"| SUPA_EXT
  PAYMENT_MOD -.->|"Payment Verification"| RAZORPAY
  CATALOG_MOD -->|"Broadcast updates"| WS_CATALOG
  STORE_MOD -->|"Broadcast updates"| WS_CATALOG
```

---

## 2. Platform Subsystem Breakdown

| Subsystem | Directory | Tech Stack | Primary Responsibilities |
|---|---|---|---|
| **Core API Server** | `server/` | NestJS 11, TypeScript, Prisma 7, PostgreSQL, Socket.IO | Master database access, transaction isolation, business domain services, role-based access control, real-time broadcasts. |
| **Customer Mobile App** | `mobile/` | React Native 0.86, Expo ~57, Expo Router, Zustand 5, TanStack Query 5 | Hyperlocal store locator, product search, cart state management, checkout, order tracking, address book, PDF invoice generation. |
| **Vendor Portal App** | `vendor/` | React Native 0.86, Expo ~57, Expo Router (native + Metro web), Zustand 5, TanStack Query 5, Socket.IO client | Store operational hours, delivery rules, catalog pricing, OCC-guarded inventory transactions, order queue progression, COD handling. |
| **MCP AI Server** | `mcp-server/` | Node.js, TypeScript, Model Context Protocol, WebSocket Gateway | AI agent runtime, context engine (snapshots & indexing), multi-provider LLM orchestration, 53 domain automation tools. |

---

## 3. Request Lifecycle Pipeline

Every inbound HTTP request to the API server passes through an ordered filter and guard pipeline before controller execution:

```
Incoming HTTP Request
  │
  ▼
┌───────────────────────────────────────┐
│ Global Exception Filter               │ ← Catches unhandled errors & formats uniform JSON response
└───────────────────────────────────────┘
  │
  ▼
┌───────────────────────────────────────┐
│ SupabaseAuthGuard                     │ ← Extracts Bearer JWT, validates with Supabase, binds payload
└───────────────────────────────────────┘
  │
  ▼
┌───────────────────────────────────────┐
│ RolesGuard / RBAC Decorators          │ ← Enforces @Roles(UserRole.STORE_OWNER, etc.)
└───────────────────────────────────────┘
  │
  ▼
┌───────────────────────────────────────┐
│ ValidationPipe                        │ ← Strips non-whitelisted fields, executes class-validator rules
└───────────────────────────────────────┘
  │
  ▼
┌───────────────────────────────────────┐
│ Controller Route Handler              │ ← Injects @CurrentUser(), extracts DTO params
└───────────────────────────────────────┘
  │
  ▼
┌───────────────────────────────────────┐
│ Domain Service                        │ ← Pure business logic, authorization invariants, OCC validation
└───────────────────────────────────────┘
  │
  ▼
┌───────────────────────────────────────┐
│ Prisma ORM ($transaction)             │ ← Atomic queries with ACID guarantees against PostgreSQL
└───────────────────────────────────────┘
  │
  ▼
┌───────────────────────────────────────┐
│ Realtime Notification (Conditional)   │ ← Emits catalog.updated via Socket.IO if stock/price/store altered
└───────────────────────────────────────┘
  │
  ▼
HTTP 200 / 201 / 204 JSON Response
```

---

## 4. Key Cross-System Data Flows

### A. Real-Time Catalog & Inventory Sync

```mermaid
sequenceDiagram
  autonumber
  actor Vendor as Store Owner (Vendor App)
  participant API as Core Server (NestJS)
  participant DB as PostgreSQL
  participant WS as Socket.IO (/catalog)
  actor Customer as Customer (Mobile App)

  Customer->>WS: Connect & subscribe to /catalog namespace
  Vendor->>API: PATCH /catalog/store-products/me/:id (New Price)
  API->>DB: UPDATE store_products SET selling_price = ...
  API->>WS: Emit "catalog.updated" (broadcast)
  WS-->>Customer: Receive "catalog.updated"
  Customer->>API: Invalidate cache & refetch GET /catalog/stores/:id/products
  API-->>Customer: Fresh store product details & prices
```

### B. Checkout & OCC Inventory Deduction

```mermaid
sequenceDiagram
  autonumber
  actor Customer as Customer (Mobile App)
  participant OrderMod as Orders Module
  participant InvMod as Inventory Module
  participant DB as PostgreSQL

  Customer->>OrderMod: POST /orders (items, addressId, paymentMethod)
  OrderMod->>DB: Begin Prisma Transaction ($transaction)
  OrderMod->>DB: Read & Snapshot Delivery Address
  loop For each item in cart
    OrderMod->>InvMod: Deduct stock with OCC version check
    InvMod->>DB: UPDATE inventories SET stock = stock - qty, version = version + 1 WHERE id = ... AND version = expectedVersion
    alt Version mismatch (concurrent order)
      DB-->>OrderMod: 0 rows updated / ConflictException
      OrderMod-->>Customer: 409 Conflict ("Stock changed, please refresh cart")
    end
  end
  OrderMod->>DB: INSERT INTO orders & order_items
  OrderMod->>DB: Commit Transaction
  OrderMod-->>Customer: 201 Created (Order confirmed)
```

---

## 5. Security Architecture

1. **Stateless JWT Authentication**:
   - Identity management is delegated to **Supabase Auth**.
   - Clients exchange user credentials directly with Supabase, receiving an asymmetric JWT signed by the project secret.
   - The NestJS server validates the JWT signature on every protected route via `SupabaseAuthGuard`.
2. **Role-Based Access Control (RBAC)**:
   - System users possess defined roles: `CUSTOMER`, `STORE_OWNER`, `STORE_STAFF`, `DELIVERY_PARTNER`, `ADMIN`.
   - Controllers apply `@Roles(...)` decorators guarded by `RolesGuard`.
3. **Data Isolation Invariants**:
   - Store owners can only query and mutate resources matching their authenticated identity (e.g. `/stores/me`, `/catalog/store-products/me`, `/inventory/me`).
   - Customers can only view and manage their personal addresses, carts, wishlists, and orders.
4. **Optimistic Concurrency Control (OCC)**:
   - All inventory mutations require an `expectedVersion` integer. Concurrent write conflicts fail immediately with conflict errors rather than producing corrupted stock ledgers.

---

## 6. Infrastructure & Deployment Environment

| Resource | Configuration | Purpose |
|---|---|---|
| **PostgreSQL** | Port `5432`, Database `aaspass`, Unicode UTF-8 | Master persistence for all relational tables, foreign keys, and indexes |
| **Prisma ORM** | Schema modules at `server/prisma/` | Type-safe query generation, migrations, and schema modeling |
| **Supabase Project** | Cloud or local Supabase instance | User identity, phone/email OTP, and JWT issuance |
| **Redis (Planned)** | Port `6379`, default namespace | Asynchronous BullMQ background worker queues and temporary guest cart caching |
| **Socket.IO** | Attached to HTTP server (:3000) | Push broadcasts for real-time customer storefront updates |
| **Metro (Expo)** | Customer app `8081`, vendor app `8090` (dev) | Expo bundler for native and web builds of both client apps; the backend API runs on `3000` |

---

## 7. Development & Schema Conventions

### Naming Conventions

| Domain Object | Convention | Example |
|---|---|---|
| **Database Tables** | `snake_case` (via `@@map`) | `store_products`, `inventory_transactions` |
| **Database Columns** | `snake_case` (via `@map`) | `selling_price`, `stock_quantity` |
| **Database Enums** | `snake_case` (via `@@map`) | `order_status`, `inventory_transaction_type` |
| **Prisma Models** | `PascalCase` | `StoreProduct`, `InventoryTransaction` |
| **Model Fields** | `camelCase` | `sellingPrice`, `stockQuantity` |
| **Enum Types** | `PascalCase` | `OrderStatus`, `AvailabilityStatus` |
| **Enum Values** | `UPPER_SNAKE_CASE` | `READY_FOR_PICKUP`, `OUT_OF_STOCK` |
| **Source Files** | `kebab-case.type.ts` | `stores.service.ts`, `api-client.ts` |
| **NestJS Modules** | `PascalCase` | `CatalogModule`, `InventoryModule` |
| **Primary Keys** | UUID v4 auto-generated | `@id @default(uuid()) @db.Uuid` |

### Database Integrity Rules
- Every table includes automated timestamp auditing: `createdAt` (`now()`) and `updatedAt`.
- Audit identity tracking via optional `createdBy` and `updatedBy` UUID references.
- Safe deletion prefers soft-deleting (`isActive` boolean or `deletedAt` timestamp).
- Cascade deletion is strictly restricted to transient join/bridge entities.
- All foreign keys have dedicated database indexes for optimal join performance.

