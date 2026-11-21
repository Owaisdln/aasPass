# Module — Orders

> [← Back to Server Index](./README.md)

---

## Purpose

The `OrdersModule` manages customer order placement and cancellation, plus store-owner order fulfillment and item replacement proposals. It snapshots prices and delivery addresses, updates inventory atomically with Optimistic Concurrency Control (OCC), maintains audit histories, and emits authenticated real-time order updates.

All routes are protected by `SupabaseAuthGuard`.

---

## Module Structure

```
src/modules/orders/
├── orders.module.ts
├── controllers/
│   └── orders.controller.ts
├── dto/
│   ├── create-order.dto.ts
│   ├── update-order-status.dto.ts
│   ├── cancel-order.dto.ts
│   ├── order-item-response.dto.ts
│   └── order-response.dto.ts
├── mappers/
│   └── orders.mapper.ts
├── services/
│   └── orders.service.ts
└── types/
    └── orders.types.ts
```

---

## Module Registration (`orders.module.ts`)

| Property | Value |
|---|---|
| **Imports** | `PrismaModule`, `AuthModule` |
| **Controllers** | `OrdersController` |
| **Providers** | `OrdersService`, `OrdersMapper` |
| **Exports** | `OrdersService` |

`AuthModule` is imported to provide `SupabaseAuthGuard` and `@AuthenticatedUser()`. `RealtimeModule` supplies the authenticated `OrdersUpdatesGateway`. `OrdersService` is exported for cross-module business logic consumption.

---

## Prisma Type Utilities (`src/modules/orders/types/orders.types.ts`)

#### `ORDER_WITH_ITEMS_INCLUDE`

```typescript
export const ORDER_WITH_ITEMS_INCLUDE = {
  items: {
    orderBy: { createdAt: 'asc' },
    include: {
      replacements: { orderBy: { requestedAt: 'desc' } },
    },
  },
  payment: { select: { paymentMethod: true } },
} as const satisfies Prisma.OrderInclude;
```

#### `OrderWithItems`

```typescript
export type OrderWithItems = Prisma.OrderGetPayload<{
  include: typeof ORDER_WITH_ITEMS_INCLUDE;
}>;
```

Derived type for an `Order` record joined with its `OrderItem[]` array ordered by creation time ascending.

---

## Data Transfer Objects

### `CreateOrderDto` (`dto/create-order.dto.ts`)

| Field | Type | Validations | Notes |
|---|---|---|---|
| `addressId` | `string` | `@IsUUID()` | Delivery address UUID owned by the authenticated user |
| `fulfillmentType` | `FulfillmentType` | `@IsEnum(FulfillmentType)` | Enum: `DELIVERY` \| `PICKUP` |
| `notes` | `string` (optional) | `@IsOptional()`, `@IsString()`, `@Length(1, 1000)` | Delivery instructions / order notes |

### `CancelOrderDto` (`dto/cancel-order.dto.ts`)

| Field | Type | Validations | Notes |
|---|---|---|---|
| `reason` | `string` (optional) | `@IsOptional()`, `@IsString()`, `@Length(1, 500)` | Cancellation reason |

### `UpdateOrderStatusDto` (`dto/update-order-status.dto.ts`)

| Field | Type | Validations | Notes |
|---|---|---|---|
| `status` | `OrderStatus` | `@IsEnum(OrderStatus)` | Enum: `PENDING`, `CONFIRMED`, `PREPARING`, `READY_FOR_PICKUP`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`, `FAILED` |
| `remarks` | `string` (optional) | `@IsOptional()`, `@IsString()` | Optional store status-history note |

### `OrderItemResponseDto` (`dto/order-item-response.dto.ts`)

| Field | Type | Description |
|---|---|---|
| `id` | `string` | Order item UUID |
| `orderId` | `string` | Associated order UUID |
| `storeProductId` | `string` | Store product UUID |
| `quantity` | `number` | Quantity ordered |
| `productNameSnapshot` | `string` | Snapshot of product name at purchase time |
| `unitSnapshot` | `string` | Snapshot of unit (symbol/value) at purchase time |
| `mrpSnapshot` | `number` | Snapshot of Maximum Retail Price |
| `sellingPriceSnapshot` | `number` | Snapshot of effective selling price |
| `gstRateSnapshot` | `number` | Snapshot of GST percentage |
| `subtotal` | `number` | `sellingPriceSnapshot * quantity` |
| `fulfillmentStatus` | `FulfillmentStatus` | Item status: `PENDING`, `CONFIRMED`, `REPLACED`, `CANCELLED`, `DELIVERED` |
| `createdAt` | `Date` | Creation timestamp |
| `updatedAt` | `Date` | Last update timestamp |

### `OrderResponseDto` (`dto/order-response.dto.ts`)

| Field | Type | Description |
|---|---|---|
| `id` | `string` | Order UUID |
| `userId` | `string` | Customer user UUID |
| `storeId` | `string` | Vendor store UUID |
| `addressId` | `string` | Delivery address UUID |
| `orderNumber` | `string` | Human-readable tracking number (e.g. `ORD-LXYZ123-A4B5C6`) |
| `status` | `OrderStatus` | Overall order status |
| `paymentStatus` | `PaymentStatus` | Payment state (`PENDING`, `PAID`, `FAILED`, etc.) |
| `fulfillmentType` | `FulfillmentType` | `DELIVERY` \| `PICKUP` |
| `subtotal` | `number` | Sum of item subtotals |
| `discountAmount` | `number` | Discount amount applied |
| `taxAmount` | `number` | Calculated GST tax total |
| `deliveryFee` | `number` | Delivery charge based on store settings |
| `totalAmount` | `number` | `subtotal - discountAmount + taxAmount + deliveryFee` |
| `deliveryReceiverName` | `string` | Snapshot of receiver name |
| `deliveryPhone` | `string` | Snapshot of receiver contact number |
| `deliveryEmail` | `string \| null` | Snapshot of receiver email |
| `deliveryHouseNo` | `string` | Snapshot of house / flat number |
| `deliveryStreet` | `string` | Snapshot of street address |
| `deliveryArea` | `string` | Snapshot of locality / area |
| `deliveryLandmark` | `string \| null` | Snapshot of landmark |
| `deliveryCity` | `string` | Snapshot of city |
| `deliveryState` | `string` | Snapshot of state |
| `deliveryCountry` | `string` | Snapshot of country |
| `deliveryPincode` | `string` | Snapshot of postal code |
| `deliveryLatitude` | `number \| null` | Geolocation latitude |
| `deliveryLongitude` | `number \| null` | Geolocation longitude |
| `deliveryInstructions` | `string \| null` | Customer delivery notes |
| `placedAt` | `Date` | Timestamp when order was placed |
| `version` | `number` | OCC version token |
| `confirmedAt` | `Date \| null` | Merchant confirmation timestamp |
| `packedAt` | `Date \| null` | Packing completion timestamp |
| `outForDeliveryAt` | `Date \| null` | Dispatch timestamp |
| `deliveredAt` | `Date \| null` | Delivery completion timestamp |
| `cancelledAt` | `Date \| null` | Cancellation timestamp |
| `createdAt` | `Date` | Creation timestamp |
| `updatedAt` | `Date` | Last update timestamp |
| `paymentMethod` | `PaymentMethod \| null` | Method used for the order payment, when available |
| `items` | `OrderItemResponseDto[]` | Array of order line items, including replacement proposals |

---

## Mappers (`src/modules/orders/mappers/orders.mapper.ts`)

`OrdersMapper` is a static transformation class:

- `toItemResponse(item: OrderItem): OrderItemResponseDto` — Maps Decimal fields (`mrpSnapshot`, `sellingPriceSnapshot`, `gstRateSnapshot`, `subtotal`) to JavaScript `number` via `Number(decimal)`.
- `toResponse(order: OrderWithItems): OrderResponseDto` — Maps full order payload including Decimals (`subtotal`, `discountAmount`, `taxAmount`, `deliveryFee`, `totalAmount`, `deliveryLatitude`, `deliveryLongitude`) and mapped `items[]`.

---

## Service (`src/modules/orders/services/orders.service.ts`)

### `create(userId: string, dto: CreateOrderDto): Promise<OrderResponseDto>`

Executes order placement inside an interactive Prisma `$transaction`:

1. **Cart Lookup:** Finds active cart (`CartStatus.ACTIVE`, non-deleted, non-empty) for `userId`. Throws `BadRequestException` if missing or empty.
2. **Store Check:** Verifies the associated store is active, non-deleted, and manually online (`isOpen === true`).
3. **Address Verification:** Validates delivery address belongs to user and is non-deleted.
4. **Delivery Settings Check:** Fetches `StoreDeliverySetting`:
   - If `fulfillmentType === DELIVERY` and `!isDeliveryAvailable`, throws `BadRequestException`.
   - If `fulfillmentType === PICKUP` and `!isPickupAvailable`, throws `BadRequestException`.
   - Checks `cart.subtotal >= minimumOrderAmount`.
5. **Product & Availability Validation:** Fetches all store products in cart. Ensures all products and master products are non-deleted and `availabilityStatus === 'AVAILABLE'`.
6. **Price & Tax Computation:** Computes `subtotal` and GST `taxAmount` for each item.
7. **Atomic Inventory Deduction (OCC):**
   - Iterates over cart items. If `trackInventory === true`, checks `inventory.stockQuantity >= requiredQuantity`.
   - Executes `updateMany` filtering by `id`, `version`, and `stockQuantity >= requiredQuantity`. Decrements `stockQuantity`, increments `version`, updates `lastStockUpdate`. Throws `ConflictException` if concurrent stock modification occurs.
   - Appends `InventoryTransaction` (`transactionType: SALE`, `referenceType: ORDER`, `source: 'ORDER_PLACEMENT'`).
8. **Delivery Fee Calculation:** Calculates `deliveryFee` based on `freeDeliveryAbove` threshold and `deliveryCharge`.
9. **Order Number Generation:** Generates unique `orderNumber` via `ORD-${timestamp}-${random}` with uniqueness retry.
10. **Order Creation:** Creates `Order` with full 13-field delivery address snapshot, `OrderItem` snapshots, and initial `OrderStatusHistory` entry (`newStatus: PENDING`).
11. **Cart Status Update:** Updates `Cart.status = CartStatus.CHECKED_OUT`.
12. Returns formatted `OrderResponseDto` and emits `order.created` to the owning store room.

---

### `findAll(userId: string): Promise<OrderResponseDto[]>`

Retrieves all non-deleted orders placed by the user, ordered by `placedAt desc`, with items included.

---

### `findOne(userId: string, orderId: string): Promise<OrderResponseDto>`

Retrieves a single order by ID for the user with items included. Throws `NotFoundException` if not found.

---

### `cancel(userId: string, orderId: string, reason?: string): Promise<OrderResponseDto>`

Cancels an order inside an interactive Prisma `$transaction`:

1. Finds order scoped by `userId` and `deletedAt: null`.
2. Validates order status is in cancellable state (`PENDING`, `CONFIRMED`, `PREPARING`). Throws `ConflictException` if in un-cancellable state.
3. **Inventory Restoration:** Iterates through order items. For products with `trackInventory === true`, increments `stockQuantity` via `updateMany` OCC, increments `version`, and appends `InventoryTransaction` (`transactionType: RETURN`, `referenceType: ORDER`, `referenceId: order.id`, `source: 'ORDER_CANCELLATION'`).
4. **Order Status Update:** Updates `Order` status to `CANCELLED`, sets `cancelledAt: new Date()`, increments `version`, and appends `OrderStatusHistory` entry.
5. Returns updated `OrderResponseDto`.

---

## Endpoints

All endpoints are hosted at `/orders` and protected by `SupabaseAuthGuard`.

### `POST /orders`

| Property | Value |
|---|---|
| **Guard** | `SupabaseAuthGuard` (class-level) |
| **Auth Required** | Yes |
| **Request Body** | `CreateOrderDto` |
| **Response** | `OrderResponseDto` (201 Created) |

Places a new order from the user's active cart.

**Request Body:**
```json
{
  "addressId": "d3b07384-d113-4608-ad07-28d8b9487c53",
  "fulfillmentType": "DELIVERY",
  "notes": "Please leave at front door"
}
```

**Error Responses:**

| Status | Condition |
|---|---|
| `400 Bad Request` | Validation failure; active cart empty/missing; delivery/pickup unavailable; subtotal below minimum |
| `401 Unauthorized` | Missing or invalid Bearer token |
| `404 Not Found` | Delivery address not found |
| `409 Conflict` | Product unavailable; insufficient stock; concurrent stock modification |

---

### `GET /orders`

| Property | Value |
|---|---|
| **Guard** | `SupabaseAuthGuard` (class-level) |
| **Auth Required** | Yes |
| **Response** | `OrderResponseDto[]` |

Retrieves all orders placed by the user, newest first.

**Error Responses:**

| Status | Condition |
|---|---|
| `401 Unauthorized` | Missing or invalid Bearer token |

---

### `GET /orders/:id`

| Property | Value |
|---|---|
| **Guard** | `SupabaseAuthGuard` (class-level) |
| **Auth Required** | Yes |
| **Path Param** | `id` — Order UUID |
| **Response** | `OrderResponseDto` |

Retrieves a single order by ID.

**Error Responses:**

| Status | Condition |
|---|---|
| `401 Unauthorized` | Missing or invalid Bearer token |
| `404 Not Found` | Order not found or belongs to another user |

---

### `POST /orders/:id/cancel`

| Property | Value |
|---|---|
| **Guard** | `SupabaseAuthGuard` (class-level) |
| **Auth Required** | Yes |
| **Path Param** | `id` — Order UUID |
| **Request Body** | `CancelOrderDto` |
| **Response** | `OrderResponseDto` |

Cancels an order and restores inventory stock.

**Request Body:**
```json
{
  "reason": "Changed my mind"
}
```

**Error Responses:**

| Status | Condition |
|---|---|
| `401 Unauthorized` | Missing or invalid Bearer token |
| `404 Not Found` | Order not found or belongs to another user |
| `409 Conflict` | Order is in non-cancellable status (e.g. `OUT_FOR_DELIVERY`, `DELIVERED`) |

---

### Store-owner endpoints

These routes use the same `SupabaseAuthGuard`; each route is scoped to the authenticated user's store.

| Method and route | Purpose |
|---|---|
| `GET /orders/store/me` | List the store's orders, newest first |
| `GET /orders/store/me/:id` | Retrieve an order belonging to the store |
| `PATCH /orders/store/me/:id/status` | Apply an allowed status transition; body includes `status` and optional `remarks` |
| `POST /orders/store/me/:orderId/items/:orderItemId/replacements` | Propose an in-store replacement; body includes `replacementStoreProductId` and optional `merchantReason` |
| `POST /orders/:orderId/replacements/:replacementId/respond` | Customer accepts or declines; body includes `accept` and optional `customerResponse` |

Missing or foreign-store orders return `404`; invalid transitions, dispatch with a pending replacement, and stock/version conflicts return `409`.

### Fulfillment and replacement behavior

- Store orders are resolved through the authenticated user's `Store.ownerId`; a vendor cannot view or mutate another store's orders.
- Vendor status transitions follow the fulfillment flow. Rejecting a pending order cancels it, restores tracked stock, and cancels pending replacement proposals.
- The store may propose one available, sufficiently stocked product as a replacement for an eligible order item. Dispatch is blocked until each proposal receives a customer response.
- Customer acceptance deducts replacement stock and returns original stock. Declining returns original stock and removes that line's subtotal and tax from the order total.
- Order mutations are transactional and use inventory/order version checks. Every successful update emits `order.updated` to the store and customer rooms.

### Real-time updates

The Socket.IO namespace is `/orders`. Clients authenticate with their Supabase access token in the socket handshake. The gateway joins authenticated users to their customer room and, when they own a store, to that store's room. It emits `order.created` to the store and `order.updated` to both the store and customer. Events contain identifiers only; clients refetch order details through guarded REST endpoints. In-app socket alerts require the app to be running; push notifications while backgrounded or closed are not implemented.

---

*End of Module — Orders*
