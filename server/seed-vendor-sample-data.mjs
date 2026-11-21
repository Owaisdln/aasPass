import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import dotenv from 'dotenv';
import pg from 'pg';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDirectory = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(serverDirectory, '.env') });

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required in server/.env');
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

const owners = [
  { shopId: 'sharma-fresh', email: 'rahul@aaspass.test' },
  { shopId: 'green-basket', email: 'ayesha@aaspass.test' },
  { shopId: 'city-daily', email: 'priya@aaspass.test' },
];

const shops = [
  {
    id: 'sharma-fresh',
    name: 'Sharma Fresh Mart',
    slug: 'sharma-fresh-mart',
    description:
      'Daily groceries, dairy and household essentials for Indiranagar.',
    phone: '9845012345',
    email: 'orders@sharmafresh.in',
    gstNumber: '29ABCDE1234F1Z5',
    addressLine1: '12, 100 Feet Road',
    addressLine2: 'HAL 2nd Stage, Indiranagar',
    city: 'Bengaluru',
    pincode: '560038',
  },
  {
    id: 'green-basket',
    name: 'Green Basket Market',
    slug: 'green-basket-market',
    description: 'Fresh produce and everyday groceries in Koramangala.',
    phone: '9000000002',
    email: 'orders@greenbasket.demo',
    gstNumber: null,
    addressLine1: '24, 5th Block',
    addressLine2: 'Koramangala',
    city: 'Bengaluru',
    pincode: '560095',
  },
  {
    id: 'city-daily',
    name: 'City Daily Needs',
    slug: 'city-daily-needs',
    description: 'Household essentials and pantry staples in Jayanagar.',
    phone: '9000000003',
    email: 'orders@citydaily.demo',
    gstNumber: null,
    addressLine1: '18, 3rd Block',
    addressLine2: 'Jayanagar',
    city: 'Bengaluru',
    pincode: '560011',
  },
];

const categories = [
  { name: 'Dairy & Bakery', slug: 'aaspass-demo-dairy-bakery', sortOrder: 1 },
  { name: 'Staples', slug: 'aaspass-demo-staples', sortOrder: 2 },
  { name: 'Snacks & Drinks', slug: 'aaspass-demo-snacks-drinks', sortOrder: 3 },
];

const units = [
  { name: 'Millilitre', symbol: 'ml' },
  { name: 'Gram', symbol: 'g' },
  { name: 'Kilogram', symbol: 'kg' },
  { name: 'Piece', symbol: 'pc' },
];

const masterProducts = [
  {
    id: 'mp-milk',
    name: 'Nandini Toned Milk',
    category: 'Dairy & Bakery',
    unit: 'ml',
    unitValue: 500,
    sku: 'DEMO-NAN-TM-500',
  },
  {
    id: 'mp-curd',
    name: 'Nandini Fresh Curd',
    category: 'Dairy & Bakery',
    unit: 'g',
    unitValue: 400,
    sku: 'DEMO-NAN-CD-400',
  },
  {
    id: 'mp-bread',
    name: 'Modern Whole Wheat Bread',
    category: 'Dairy & Bakery',
    unit: 'g',
    unitValue: 400,
    sku: 'DEMO-MOD-WW-400',
  },
  {
    id: 'mp-atta',
    name: 'Aashirvaad Shudh Chakki Atta',
    category: 'Staples',
    unit: 'kg',
    unitValue: 5,
    sku: 'DEMO-AAS-AT-5',
  },
  {
    id: 'mp-dal',
    name: 'Tata Sampann Toor Dal',
    category: 'Staples',
    unit: 'kg',
    unitValue: 1,
    sku: 'DEMO-TAT-TD-1',
  },
  {
    id: 'mp-chips',
    name: "Lay's Magic Masala Chips",
    category: 'Snacks & Drinks',
    unit: 'g',
    unitValue: 52,
    sku: 'DEMO-LAY-MM-52',
  },
  {
    id: 'mp-tea',
    name: 'Red Label Tea',
    category: 'Snacks & Drinks',
    unit: 'g',
    unitValue: 250,
    sku: 'DEMO-RED-TE-250',
  },
  {
    id: 'mp-biscuit',
    name: 'Parle-G Gold Biscuits',
    category: 'Snacks & Drinks',
    unit: 'g',
    unitValue: 200,
    sku: 'DEMO-PAR-GG-200',
  },
];

const storeProducts = [
  {
    id: 'sp-milk',
    masterProduct: 'mp-milk',
    mrp: 27,
    sellingPrice: 26,
    displayOrder: 0,
    isFeatured: true,
  },
  {
    id: 'sp-curd',
    masterProduct: 'mp-curd',
    mrp: 35,
    sellingPrice: 33,
    displayOrder: 1,
  },
  {
    id: 'sp-atta',
    masterProduct: 'mp-atta',
    mrp: 295,
    sellingPrice: 259,
    displayOrder: 2,
    isFeatured: true,
  },
  {
    id: 'sp-dal',
    masterProduct: 'mp-dal',
    mrp: 189,
    sellingPrice: 172,
    displayOrder: 3,
  },
  {
    id: 'sp-chips',
    masterProduct: 'mp-chips',
    mrp: 20,
    sellingPrice: 20,
    displayOrder: 4,
    availabilityStatus: 'OUT_OF_STOCK',
  },
  {
    id: 'sp-tea',
    masterProduct: 'mp-tea',
    mrp: 155,
    sellingPrice: 139,
    displayOrder: 5,
    trackInventory: false,
  },
];

const inventoryRows = [
  {
    product: 'sp-milk',
    stockQuantity: 48,
    reservedQuantity: 4,
    lowStockThreshold: 10,
  },
  {
    product: 'sp-curd',
    stockQuantity: 6,
    reservedQuantity: 1,
    lowStockThreshold: 8,
  },
  {
    product: 'sp-atta',
    stockQuantity: 14,
    reservedQuantity: 1,
    lowStockThreshold: 5,
  },
  {
    product: 'sp-dal',
    stockQuantity: 22,
    reservedQuantity: 0,
    lowStockThreshold: 5,
  },
  {
    product: 'sp-chips',
    stockQuantity: 0,
    reservedQuantity: 0,
    lowStockThreshold: 10,
  },
];

const inventoryTransactions = [
  {
    id: 'tx-1',
    inventoryProduct: 'sp-milk',
    transactionType: 'RESTOCK',
    quantity: 60,
    balanceAfterTransaction: 60,
    referenceType: 'MANUAL',
    notes: 'Morning delivery',
    minutesAgo: 300,
  },
  {
    id: 'tx-2',
    inventoryProduct: 'sp-milk',
    transactionType: 'SALE',
    quantity: 12,
    balanceAfterTransaction: 48,
    referenceType: 'ORDER',
    notes: null,
    minutesAgo: 90,
  },
];

const weekDays = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
];
const atTime = (time) => new Date(`1970-01-01T${time}:00.000Z`);

async function seed() {
  const result = await prisma.$transaction(
    async (tx) => {
      const role = await tx.role.findUnique({ where: { code: 'STORE_OWNER' } });
      if (!role)
        throw new Error(
          'STORE_OWNER role is missing; seed the base database first.',
        );

      const ownerByShop = new Map();
      for (const owner of owners) {
        const user = await tx.user.findUnique({
          where: { email: owner.email },
          include: { ownedStore: true },
        });
        if (!user || user.deletedAt) {
          throw new Error(
            `Required existing test account is unavailable: ${owner.email}`,
          );
        }
        if (
          user.ownedStore &&
          user.ownedStore.slug !==
            shops.find((shop) => shop.id === owner.shopId)?.slug
        ) {
          throw new Error(
            `${owner.email} already owns another store; refusing to reassign it.`,
          );
        }
        if (user.roleId !== role.id) {
          await tx.user.update({
            where: { id: user.id },
            data: { roleId: role.id },
          });
        }
        ownerByShop.set(owner.shopId, user);
      }

      const categoryByName = new Map();
      for (const category of categories) {
        const row = await tx.category.upsert({
          where: { slug: category.slug },
          update: {},
          create: { ...category, isActive: true },
        });
        categoryByName.set(category.name, row);
      }

      const unitBySymbol = new Map();
      for (const unit of units) {
        const row = await tx.unit.upsert({
          where: { symbol: unit.symbol },
          update: {},
          create: { ...unit, isActive: true },
        });
        unitBySymbol.set(unit.symbol, row);
      }

      const masterProductById = new Map();
      for (const product of masterProducts) {
        const category = categoryByName.get(product.category);
        const unit = unitBySymbol.get(product.unit);
        const row = await tx.masterProduct.upsert({
          where: { slug: product.id },
          update: {},
          create: {
            name: product.name,
            slug: product.id,
            sku: product.sku,
            categoryId: category.id,
            unitId: unit.id,
            unitValue: product.unitValue,
            gstRate: 5,
            isVeg: true,
            isFeatured: false,
            status: 'ACTIVE',
          },
        });
        masterProductById.set(product.id, row);
      }

      const storeIds = new Map();
      for (const shop of shops) {
        const owner = ownerByShop.get(shop.id);
        const existingBySlug = await tx.store.findUnique({
          where: { slug: shop.slug },
        });
        if (existingBySlug && existingBySlug.ownerId !== owner.id) {
          throw new Error(
            `Store slug ${shop.slug} belongs to another account; refusing to modify it.`,
          );
        }

        const store =
          existingBySlug ??
          (await tx.store.create({
            data: {
              ownerId: owner.id,
              name: shop.name,
              slug: shop.slug,
              description: shop.description,
              phone: shop.phone,
              email: shop.email,
              gstNumber: shop.gstNumber,
              addressLine1: shop.addressLine1,
              addressLine2: shop.addressLine2,
              city: shop.city,
              state: 'Karnataka',
              country: 'India',
              pincode: shop.pincode,
              latitude: 12.9719,
              longitude: 77.6412,
              timezone: 'Asia/Kolkata',
              status: 'ACTIVE',
              verificationStatus: 'VERIFIED',
              verifiedAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
              isOpen: true,
              createdBy: owner.id,
              updatedBy: owner.id,
            },
          }));
        storeIds.set(shop.id, store.id);

        for (const [index, weekDay] of weekDays.entries()) {
          await tx.storeHour.upsert({
            where: { storeId_weekDay: { storeId: store.id, weekDay } },
            update: {},
            create: {
              storeId: store.id,
              weekDay,
              openingTime: atTime(index === 6 ? '08:00' : '07:00'),
              closingTime: atTime(index === 6 ? '14:00' : '22:00'),
              isClosed: false,
              createdBy: owner.id,
              updatedBy: owner.id,
            },
          });
        }

        await tx.storeDeliverySetting.upsert({
          where: { storeId: store.id },
          update: {},
          create: {
            storeId: store.id,
            isDeliveryAvailable: true,
            isPickupAvailable: true,
            minimumOrderAmount: 149,
            deliveryRadiusKm: 4,
            deliveryCharge: 25,
            freeDeliveryAbove: 499,
            estimatedDeliveryTime: 25,
            createdBy: owner.id,
            updatedBy: owner.id,
          },
        });
      }

      let storeProductCount = 0;
      let inventoryCount = 0;
      let transactionCount = 0;
      for (const shop of shops) {
        const storeId = storeIds.get(shop.id);
        const owner = ownerByShop.get(shop.id);
        const storeProductById = new Map();
        for (const product of storeProducts) {
          const masterProduct = masterProductById.get(product.masterProduct);
          const storeProduct = await tx.storeProduct.upsert({
            where: {
              storeId_masterProductId: {
                storeId,
                masterProductId: masterProduct.id,
              },
            },
            update: {},
            create: {
              storeId,
              masterProductId: masterProduct.id,
              mrp: product.mrp,
              sellingPrice: product.sellingPrice,
              availabilityStatus: product.availabilityStatus ?? 'AVAILABLE',
              trackInventory: product.trackInventory ?? true,
              isFeatured: product.isFeatured ?? false,
              displayOrder: product.displayOrder,
              createdBy: owner.id,
              updatedBy: owner.id,
            },
          });
          if (storeProduct.deletedAt) {
            throw new Error(
              `Sample product ${product.id} was previously deleted from ${shop.name}.`,
            );
          }
          storeProductById.set(product.id, storeProduct);
          storeProductCount += 1;
        }

        const inventoryByProduct = new Map();
        for (const entry of inventoryRows) {
          const storeProduct = storeProductById.get(entry.product);
          const inventory = await tx.inventory.upsert({
            where: { storeProductId: storeProduct.id },
            update: {},
            create: {
              storeProductId: storeProduct.id,
              stockQuantity: entry.stockQuantity,
              reservedQuantity: entry.reservedQuantity,
              lowStockThreshold: entry.lowStockThreshold,
              reorderLevel: entry.lowStockThreshold * 2,
              version: 1,
              lastStockUpdate: new Date(Date.now() - 90 * 60 * 1000),
              createdBy: owner.id,
              updatedBy: owner.id,
            },
          });
          inventoryByProduct.set(entry.product, inventory);
          inventoryCount += 1;
        }

        for (const transaction of inventoryTransactions) {
          const inventory = inventoryByProduct.get(
            transaction.inventoryProduct,
          );
          const source = `vendor-demo:${shop.id}:${transaction.id}`;
          const existing = await tx.inventoryTransaction.findFirst({
            where: { source },
          });
          if (!existing) {
            await tx.inventoryTransaction.create({
              data: {
                inventoryId: inventory.id,
                transactionType: transaction.transactionType,
                quantity: transaction.quantity,
                balanceAfterTransaction: transaction.balanceAfterTransaction,
                referenceType: transaction.referenceType,
                source,
                notes: transaction.notes,
                createdBy: owner.id,
                createdAt: new Date(
                  Date.now() - transaction.minutesAgo * 60 * 1000,
                ),
              },
            });
            transactionCount += 1;
          }
        }
      }

      return {
        shops: shops.length,
        categories: categories.length,
        units: units.length,
        masterProducts: masterProducts.length,
        storeProducts: storeProductCount,
        inventories: inventoryCount,
        inventoryTransactions: transactionCount,
      };
    },
    { maxWait: 10000, timeout: 30000 },
  );

  console.log(
    'Vendor sample data persisted to the configured PostgreSQL database:',
  );
  console.log(JSON.stringify(result, null, 2));
  console.log(
    'Existing test accounts promoted to STORE_OWNER: rahul@aaspass.test, ayesha@aaspass.test, priya@aaspass.test',
  );
  console.log(
    'Sample orders were not seeded; vendor order management remains sample-only.',
  );
}

seed()
  .catch((error) => {
    console.error('Vendor sample-data seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
