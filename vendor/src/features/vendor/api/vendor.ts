// One adapter per backend capability. Live sessions call the real aasPass API;
// sample-store sessions read and write an in-memory copy of the demo data.
import * as demo from "../demo-data";
import { io } from "socket.io-client";
import type {
  AdjustInventoryInput,
  Category,
  CreateInventoryInput,
  CreateMasterProductInput,
  CreateStoreInput,
  CreateStoreProductInput,
  DeliverySettings,
  Inventory,
  InventoryTransaction,
  MasterProduct,
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Store,
  StoreHour,
  StoreHourInput,
  StoreProduct,
  Unit,
  UpdateDeliverySettingsInput,
  UpdateStoreInput,
  UpdateStoreProductInput,
  Coupon,
  CreateCouponInput,
  UpdateCouponInput,
} from "../model";
import { applyStockChange, nextOrderStatuses, validatePrice } from "../rules";
import { isLive, useSession } from "../session";
import { apiFetch, getApiAccessToken } from "./client";
import { getConnection, onConnectionChange } from "./config";

type BackendOrderResponse = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  fulfillmentType: "DELIVERY" | "PICKUP";
  subtotal: number;
  discountAmount: number;
  couponCode?: string | null;
  taxAmount: number;
  deliveryFee: number;
  totalAmount: number;
  deliveryReceiverName: string;
  deliveryPhone: string;
  deliveryHouseNo: string;
  deliveryStreet: string;
  deliveryArea: string;
  deliveryLandmark: string | null;
  deliveryCity: string;
  deliveryPincode: string;
  deliveryInstructions: string | null;
  placedAt: string;
  items: {
    id: string;
    storeProductId: string;
    quantity: number;
    productNameSnapshot: string;
    unitSnapshot: string;
    mrpSnapshot: number;
    sellingPriceSnapshot: number;
    subtotal: number;
    fulfillmentStatus: NonNullable<Order["items"][number]["fulfillmentStatus"]>;
    replacements: NonNullable<Order["items"][number]["replacements"]>;
  }[];
};

const mapBackendOrder = (order: BackendOrderResponse): Order => ({
  id: order.id,
  orderNumber: order.orderNumber,
  status: order.status,
  paymentStatus: order.paymentStatus,
  paymentMethod: order.paymentMethod,
  fulfillmentType: order.fulfillmentType,
  subtotal: order.subtotal,
  discountAmount: order.discountAmount,
  couponCode: order.couponCode ?? null,
  taxAmount: order.taxAmount,
  deliveryFee: order.deliveryFee,
  totalAmount: order.totalAmount,
  deliveryReceiverName: order.deliveryReceiverName,
  deliveryPhone: order.deliveryPhone,
  deliveryHouseNo: order.deliveryHouseNo,
  deliveryStreet: order.deliveryStreet,
  deliveryArea: order.deliveryArea,
  deliveryLandmark: order.deliveryLandmark,
  deliveryCity: order.deliveryCity,
  deliveryPincode: order.deliveryPincode,
  deliveryInstructions: order.deliveryInstructions,
  placedAt: order.placedAt,
  items: order.items.map((item) => ({
    id: item.id,
    storeProductId: item.storeProductId,
    quantity: item.quantity,
    productNameSnapshot: item.productNameSnapshot,
    unitSnapshot: item.unitSnapshot,
    mrpSnapshot: item.mrpSnapshot,
    sellingPriceSnapshot: item.sellingPriceSnapshot,
    subtotal: item.subtotal,
    fulfillmentStatus: item.fulfillmentStatus,
    replacements: item.replacements,
  })),
});

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
type DemoDatabase = {
  store: Store | null;
  hours: StoreHour[];
  delivery: DeliverySettings;
  masterProducts: MasterProduct[];
  products: StoreProduct[];
  inventory: Inventory[];
  transactions: InventoryTransaction[];
  orders: Order[];
};
const DEFAULT_DEMO_SHOP_ID = "sharma-fresh";
const createDemoDatabase = (shop: demo.DemoVendorShop): DemoDatabase => ({
  store: clone(shop.store),
  hours: clone(demo.demoHours),
  delivery: clone(demo.demoDelivery),
  masterProducts: clone(demo.demoMasterProducts),
  products: clone(demo.demoStoreProducts).map((product) => ({
    ...product,
    storeId: shop.store.id,
  })),
  inventory: clone(demo.demoInventory),
  transactions: clone(demo.demoTransactions),
  orders: clone(demo.demoOrders),
});
const demoDatabases = new Map(
  demo.demoVendorShops.map((shop) => [shop.id, createDemoDatabase(shop)]),
);
const getDemoDatabase = () => {
  const session = useSession.getState().session;
  const shopId =
    session?.mode === "demo" ? (session.demoShopId ?? DEFAULT_DEMO_SHOP_ID) : DEFAULT_DEMO_SHOP_ID;
  const database = demoDatabases.get(shopId);
  if (!database) throw new Error(`Unknown sample shop: ${shopId}`);
  return database;
};
const db = {
  get store() {
    return getDemoDatabase().store;
  },
  set store(value: Store | null) {
    getDemoDatabase().store = value;
  },
  get hours() {
    return getDemoDatabase().hours;
  },
  set hours(value: StoreHour[]) {
    getDemoDatabase().hours = value;
  },
  get delivery() {
    return getDemoDatabase().delivery;
  },
  set delivery(value: DeliverySettings) {
    getDemoDatabase().delivery = value;
  },
  get masterProducts() {
    return getDemoDatabase().masterProducts;
  },
  get products() {
    return getDemoDatabase().products;
  },
  set products(value: StoreProduct[]) {
    getDemoDatabase().products = value;
  },
  get inventory() {
    return getDemoDatabase().inventory;
  },
  set inventory(value: Inventory[]) {
    getDemoDatabase().inventory = value;
  },
  get transactions() {
    return getDemoDatabase().transactions;
  },
  set transactions(value: InventoryTransaction[]) {
    getDemoDatabase().transactions = value;
  },
  get orders() {
    return getDemoDatabase().orders;
  },
};
const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(clone(v)), 150));
const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 9)}`;
const stamp = () => new Date().toISOString();
const body = (data: unknown) => JSON.stringify(data);

// ---------------- Store profile (/stores/me) ----------------
export const getMyStore = async (): Promise<Store | null> => {
  if (!isLive()) return wait(db.store);
  try {
    return await apiFetch<Store>("/stores/me");
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
};
export const createStore = async (input: CreateStoreInput): Promise<Store> => {
  if (isLive()) return apiFetch<Store>("/stores", { method: "POST", body: body(input) });
  db.store = {
    ...demo.demoStore,
    ...input,
    id: uid("store"),
    status: "PENDING",
    verificationStatus: "PENDING",
    verifiedAt: null,
  } as Store;
  return wait(db.store);
};
export const updateStore = async (input: UpdateStoreInput): Promise<Store> => {
  if (isLive()) return apiFetch<Store>("/stores/me", { method: "PATCH", body: body(input) });
  db.store = { ...(db.store as Store), ...input, updatedAt: stamp() };
  return wait(db.store);
};

export const setStoreActive = async (isActive: boolean): Promise<Store> => {
  if (isLive())
    return apiFetch<Store>("/stores/me/availability", {
      method: "PATCH",
      body: body({ isActive }),
    });
  if (!db.store) throw new Error("Create your store first.");
  if (db.store.status === "SUSPENDED" || db.store.status === "CLOSED")
    throw new Error("Suspended or permanently closed stores cannot be activated by their owner.");
  if (isActive && db.store.verificationStatus === "REJECTED")
    throw new Error("Stores with rejected verification cannot be activated.");
  if (!isActive && db.store.status === "PENDING")
    throw new Error("The store is not live yet. Activate it before setting it inactive.");
  db.store = {
    ...db.store,
    status: isActive ? "ACTIVE" : "TEMPORARILY_CLOSED",
    updatedAt: stamp(),
  };
  return wait(db.store);
};

export const setStoreOpen = async (isOpen: boolean): Promise<Store> => {
  if (isLive())
    return apiFetch<Store>("/stores/me/open-status", {
      method: "PATCH",
      body: body({ isOpen }),
    });
  if (!db.store) throw new Error("Create your store first.");
  if (isOpen && (db.store.status !== "ACTIVE" || db.store.verificationStatus === "REJECTED"))
    throw new Error("Only active stores without rejected verification can be opened.");
  db.store = { ...db.store, isOpen, updatedAt: stamp() };
  return wait(db.store);
};

// ---------------- Hours (/stores/me/hours) ----------------
const toHHMM = (v: string | null) =>
  v ? (v.includes("T") ? v.slice(11, 16) : v.slice(0, 5)) : null;
export const getHours = async (): Promise<StoreHour[]> => {
  const rows = isLive() ? await apiFetch<StoreHour[]>("/stores/me/hours") : await wait(db.hours);
  return rows.map((h) => ({
    ...h,
    openingTime: toHHMM(h.openingTime),
    closingTime: toHHMM(h.closingTime),
  }));
};
export const saveHours = async (hours: StoreHourInput[]): Promise<StoreHour[]> => {
  if (isLive())
    return apiFetch<StoreHour[]>("/stores/me/hours", { method: "PUT", body: body({ hours }) });
  db.hours = hours.map((h, i) => ({
    id: `hour-${i}`,
    weekDay: h.weekDay,
    isClosed: h.isClosed,
    openingTime: h.isClosed ? null : (h.openingTime ?? null),
    closingTime: h.isClosed ? null : (h.closingTime ?? null),
  }));
  return wait(db.hours);
};

// ---------------- Delivery (/stores/me/delivery-settings) ----------------
export const getDelivery = async (): Promise<DeliverySettings> =>
  isLive() ? apiFetch("/stores/me/delivery-settings") : wait(db.delivery);
export const updateDelivery = async (
  input: UpdateDeliverySettingsInput,
): Promise<DeliverySettings> => {
  if (isLive())
    return apiFetch("/stores/me/delivery-settings", { method: "PATCH", body: body(input) });
  db.delivery = { ...db.delivery, ...input };
  return wait(db.delivery);
};

// ---------------- Coupons & offers (/coupons/store/me) ----------------
// Sample-store mode keeps coupons in memory for the session.
let demoCoupons: Coupon[] = [];

export const getCoupons = async (): Promise<Coupon[]> =>
  isLive() ? apiFetch("/coupons/store/me") : wait(demoCoupons);

export const createCoupon = async (input: CreateCouponInput): Promise<Coupon> => {
  const payload = { ...input, code: input.code.trim().toUpperCase(), title: input.title.trim() };
  if (isLive()) return apiFetch("/coupons/store/me", { method: "POST", body: body(payload) });
  if (demoCoupons.some((c) => c.code === payload.code)) {
    throw new Error("This coupon code is already in use. Pick another code.");
  }
  const coupon: Coupon = {
    id: `demo-coupon-${Date.now()}`,
    code: payload.code,
    title: payload.title,
    description: payload.description ?? null,
    discountType: payload.discountType,
    percentOff: payload.discountType === "PERCENTAGE" ? (payload.percentOff ?? 0) : null,
    maxDiscountAmount: payload.discountType === "PERCENTAGE" ? (payload.maxDiscountAmount ?? null) : null,
    minOrderAmount: payload.minOrderAmount ?? 0,
    storeId: db.store?.id ?? null,
    startsAt: new Date().toISOString(),
    endsAt: payload.endsAt ?? null,
    usageLimit: payload.usageLimit ?? null,
    perUserLimit: payload.perUserLimit ?? 1,
    usedCount: 0,
    isActive: true,
    createdAt: new Date().toISOString(),
  };
  demoCoupons = [coupon, ...demoCoupons];
  return wait(coupon);
};

export const updateCoupon = async (id: string, input: UpdateCouponInput): Promise<Coupon> => {
  if (isLive())
    return apiFetch(`/coupons/store/me/${encodeURIComponent(id)}`, { method: "PATCH", body: body(input) });
  const coupon = demoCoupons.find((c) => c.id === id);
  if (!coupon) throw new Error("Coupon not found");
  Object.assign(coupon, input);
  return wait(coupon);
};

// ---------------- Catalog (/catalog) ----------------
export const getMasterProducts = async (): Promise<MasterProduct[]> =>
  isLive() ? apiFetch("/catalog/master-products") : wait(db.masterProducts);
export const createMasterProduct = async (
  input: CreateMasterProductInput,
): Promise<MasterProduct> => {
  const productInput = {
    ...input,
    name: input.name.trim(),
    sku: input.sku.trim(),
    description: input.description?.trim() || null,
    barcode: input.barcode?.trim() || null,
    hsnCode: input.hsnCode?.trim() || null,
  };
  if (isLive())
    return apiFetch("/catalog/master-products", {
      method: "POST",
      body: body(productInput),
    });

  if (db.masterProducts.some((product) => product.sku === productInput.sku))
    throw new Error("A catalogue product with this SKU already exists.");
  const product: MasterProduct = {
    ...productInput,
    id: uid("mp"),
    brandId: productInput.brandId ?? null,
    slug:
      productInput.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || uid("product"),
    gstRate: productInput.gstRate.toFixed(2),
    unitValue: productInput.unitValue.toFixed(2),
    isVeg: productInput.isVeg ?? null,
    isFeatured: productInput.isFeatured ?? false,
    status: "ACTIVE",
  };
  db.masterProducts.push(product);
  return wait(product);
};
export const getCategories = async (): Promise<Category[]> =>
  isLive() ? apiFetch("/catalog/categories") : wait(demo.demoCategories);
export const getUnits = async (): Promise<Unit[]> =>
  isLive() ? apiFetch("/catalog/units") : wait(demo.demoUnits);

// ---------------- Store products (/catalog/store-products/me) ----------------
export const getStoreProducts = async (): Promise<StoreProduct[]> =>
  isLive() ? apiFetch("/catalog/store-products/me") : wait(db.products);
export const createStoreProduct = async (input: CreateStoreProductInput): Promise<StoreProduct> => {
  const err = validatePrice(input.mrp, input.sellingPrice);
  if (err) throw new Error(err);
  if (isLive())
    return apiFetch("/catalog/store-products/me", { method: "POST", body: body(input) });
  if (db.products.some((p) => p.masterProductId === input.masterProductId))
    throw new Error("This product is already in your store");
  const row: StoreProduct = {
    id: uid("sp"),
    storeId: db.store?.id ?? "",
    masterProductId: input.masterProductId,
    mrp: input.mrp.toFixed(2),
    sellingPrice: input.sellingPrice.toFixed(2),
    availabilityStatus: input.availabilityStatus ?? "AVAILABLE",
    trackInventory: input.trackInventory ?? true,
    isFeatured: input.isFeatured ?? false,
    displayOrder: input.displayOrder ?? db.products.length,
    createdAt: stamp(),
    updatedAt: stamp(),
  };
  db.products.push(row);
  return wait(row);
};
export const updateStoreProduct = async (
  id: string,
  input: UpdateStoreProductInput,
): Promise<StoreProduct> => {
  const current = db.products.find((p) => p.id === id);
  const mrp = input.mrp ?? (current ? Number(current.mrp) : undefined);
  const sp = input.sellingPrice ?? (current ? Number(current.sellingPrice) : undefined);
  if (mrp !== undefined && sp !== undefined) {
    const err = validatePrice(mrp, sp);
    if (err) throw new Error(err);
  }
  if (isLive())
    return apiFetch(`/catalog/store-products/me/${id}`, { method: "PATCH", body: body(input) });
  if (!current) throw new Error("Product not found");
  Object.assign(current, {
    ...input,
    ...(input.mrp !== undefined ? { mrp: input.mrp.toFixed(2) } : {}),
    ...(input.sellingPrice !== undefined ? { sellingPrice: input.sellingPrice.toFixed(2) } : {}),
    updatedAt: stamp(),
  });
  return wait(current);
};

export type ProductImageFile = {
  uri: string;
  fileName?: string | null | undefined;
  file?: Blob;
};

export const uploadStoreProductImage = async (
  id: string,
  image: ProductImageFile,
): Promise<StoreProduct> => {
  if (!isLive()) {
    const current = db.products.find((product) => product.id === id);
    if (!current) throw new Error("Product not found");
    current.imageKey = image.uri;
    current.updatedAt = stamp();
    return wait(current);
  }

  const formData = new FormData();
  if (image.file) {
    formData.append("file", image.file, image.fileName ?? "product-image");
  } else {
    const response = await fetch(image.uri);
    if (!response.ok) throw new Error("The selected image could not be read.");
    formData.append("file", await response.blob(), image.fileName ?? "product-image");
  }
  return apiFetch(`/catalog/store-products/me/${id}/image`, {
    method: "POST",
    body: formData,
  });
};

export const removeStoreProductImage = async (id: string): Promise<void> => {
  if (isLive()) return apiFetch(`/catalog/store-products/me/${id}/image`, { method: "DELETE" });
  const current = db.products.find((product) => product.id === id);
  if (!current) throw new Error("Product not found");
  current.imageKey = null;
  current.updatedAt = stamp();
};

export const storeProductImageUrl = (imageKey: string | null | undefined): string | undefined => {
  if (!imageKey) return undefined;
  if (/^(file|blob|data):/.test(imageKey)) return imageKey;
  const { supabaseUrl } = getConnection();
  const bucket = process.env["EXPO_PUBLIC_SUPABASE_CATALOG_BUCKET"] || "aaspass-catalog";
  if (!supabaseUrl) return undefined;
  const encodedKey = imageKey.split("/").map(encodeURIComponent).join("/");
  return `${supabaseUrl}/storage/v1/object/public/${bucket}/${encodedKey}`;
};

export const deleteStoreProduct = async (id: string): Promise<void> => {
  if (isLive()) return apiFetch(`/catalog/store-products/me/${id}`, { method: "DELETE" });
  db.products = db.products.filter((p) => p.id !== id);
  db.inventory = db.inventory.filter((i) => i.storeProductId !== id);
};

// ---------------- Inventory (/inventory/me) ----------------
export const getInventory = async (): Promise<Inventory[]> =>
  isLive() ? apiFetch("/inventory/me") : wait(db.inventory);
export const createInventory = async (input: CreateInventoryInput): Promise<Inventory> => {
  if (isLive()) return apiFetch("/inventory/me", { method: "POST", body: body(input) });
  const row: Inventory = {
    id: uid("inv"),
    storeProductId: input.storeProductId,
    stockQuantity: input.stockQuantity ?? 0,
    reservedQuantity: 0,
    lowStockThreshold: input.lowStockThreshold ?? 5,
    reorderLevel: input.reorderLevel ?? 10,
    version: 1,
    lastStockUpdate: stamp(),
  };
  db.inventory.push(row);
  if (row.stockQuantity > 0)
    db.transactions.unshift({
      id: uid("tx"),
      inventoryId: row.id,
      transactionType: "RESTOCK",
      quantity: row.stockQuantity,
      balanceAfterTransaction: row.stockQuantity,
      referenceType: "MANUAL",
      notes: "Opening stock",
      createdAt: stamp(),
    });
  return wait(row);
};
export const updateInventory = async (
  id: string,
  input: { lowStockThreshold?: number; reorderLevel?: number },
): Promise<Inventory> => {
  if (isLive()) return apiFetch(`/inventory/me/${id}`, { method: "PATCH", body: body(input) });
  const row = db.inventory.find((i) => i.id === id);
  if (!row) throw new Error("Stock record not found");
  Object.assign(row, input);
  return wait(row);
};
export const adjustInventory = async (
  id: string,
  input: AdjustInventoryInput,
): Promise<Inventory> => {
  if (isLive())
    return apiFetch(`/inventory/me/${id}/adjust`, { method: "POST", body: body(input) });
  const row = db.inventory.find((i) => i.id === id);
  if (!row) throw new Error("Stock record not found");
  if (row.version !== input.expectedVersion)
    throw new Error("Stock changed elsewhere. Refresh and try again.");
  const result = applyStockChange(
    row.stockQuantity,
    row.reservedQuantity,
    input.transactionType,
    input.quantity,
  );
  if ("error" in result) throw new Error(result.error);
  Object.assign(row, {
    stockQuantity: result.stock,
    version: row.version + 1,
    lastStockUpdate: stamp(),
  });
  db.transactions.unshift({
    id: uid("tx"),
    inventoryId: id,
    transactionType: input.transactionType,
    quantity: input.quantity,
    balanceAfterTransaction: result.stock,
    referenceType: input.referenceType ?? "MANUAL",
    notes: input.notes ?? null,
    createdAt: stamp(),
  });
  return wait(row);
};
export const getTransactions = async (id: string): Promise<InventoryTransaction[]> =>
  isLive()
    ? apiFetch(`/inventory/me/${id}/transactions`)
    : wait(db.transactions.filter((t) => t.inventoryId === id));

// ---------------- Orders ----------------
export const isLiveMode = () => isLive();
export const ORDERS_ARE_PREVIEW = false;
export const getOrders = async (): Promise<Order[]> =>
  isLive()
    ? (await apiFetch<BackendOrderResponse[]>("/orders/store/me")).map(mapBackendOrder)
    : wait([...db.orders].sort((a, b) => b.placedAt.localeCompare(a.placedAt)));
export const getOrder = async (id: string): Promise<Order | null> =>
  isLive()
    ? mapBackendOrder(await apiFetch<BackendOrderResponse>(`/orders/store/me/${id}`))
    : wait(db.orders.find((o) => o.id === id) ?? null);
export const setOrderStatus = async (id: string, status: OrderStatus): Promise<Order> => {
  if (isLive()) {
    const updated = await apiFetch<BackendOrderResponse>(`/orders/store/me/${id}/status`, {
      method: "PATCH",
      body: body({ status }),
    });
    return mapBackendOrder(updated);
  }
  const order = db.orders.find((o) => o.id === id);
  if (!order) throw new Error("Order not found");
  if (!nextOrderStatuses(order.status, order.fulfillmentType).includes(status))
    throw new Error("That step isn't allowed now");
  order.status = status;
  if (status === "DELIVERED" && order.paymentMethod === "COD") order.paymentStatus = "PAID";
  return wait(order);
};
export const markCodPaid = async (id: string): Promise<Order> => {
  if (isLive()) throw new Error("Cash collection updates are not available yet.");
  const order = db.orders.find((o) => o.id === id);
  if (!order) throw new Error("Order not found");
  order.paymentStatus = "PAID";
  return wait(order);
};

export const proposeOrderItemReplacement = async (
  orderId: string,
  orderItemId: string,
  replacementStoreProductId: string,
  merchantReason?: string,
): Promise<Order> => {
  if (!isLive()) throw new Error("Replacement requests are only available for live orders.");
  const updated = await apiFetch<BackendOrderResponse>(
    `/orders/store/me/${orderId}/items/${orderItemId}/replacements`,
    {
      method: "POST",
      body: body({ replacementStoreProductId, merchantReason }),
    },
  );
  return mapBackendOrder(updated);
};

export const subscribeToOrderUpdates = (
  onUpdate: () => void,
  onNewOrder?: () => void,
): (() => void) => {
  let socket: ReturnType<typeof io> | null = null;
  let connectedWith = "";
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const connect = (force = false) => {
    const { apiUrl } = getConnection();
    const token = getApiAccessToken();
    const key = isLive() && apiUrl && token ? `${apiUrl}|${token}` : "";
    // The session store changes often (hydration, store edits); only rebuild
    // the socket when the server address or token actually changed.
    if (!force && key === connectedWith && (socket || !key)) return;

    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    socket?.disconnect();
    socket = null;
    connectedWith = key;
    if (!key) return;

    socket = io(`${apiUrl}/orders`, {
      auth: { token },
      transports: ["websocket"],
      reconnection: true,
    });
    socket.on("order.created", onNewOrder ?? onUpdate);
    socket.on("order.updated", onUpdate);
    // Refresh lists after reconnecting so nothing missed while offline is lost.
    socket.io.on("reconnect", onUpdate);
    socket.on("disconnect", (reason) => {
      // The server drops sockets whose token expired, and socket.io does not
      // auto-reconnect after a server-side disconnect. Retry shortly, by which
      // time Supabase will usually have refreshed the token.
      if (reason === "io server disconnect" && !stopped) {
        retryTimer = setTimeout(() => connect(true), 5000);
      }
    });
  };
  const unsubscribeSession = useSession.subscribe(() => connect());
  const unsubscribeConnection = onConnectionChange(() => connect());
  connect();

  return () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    unsubscribeSession();
    unsubscribeConnection();
    socket?.disconnect();
  };
};
