/**
 * seed-coupons.mjs
 * Creates the platform-wide coupons (valid at every store). There is no
 * admin app yet, so platform offers are managed here. Store owners create
 * their own store coupons from the vendor app.
 *
 * Safe to re-run: coupons are matched by code and updated in place.
 *
 * Run from: server/
 *   node seed-coupons.mjs
 */

import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import * as dotenv from "dotenv";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(rootDir, ".env") });

if (!process.env.DATABASE_URL) {
  console.error("Missing DATABASE_URL. Add it to server/.env.");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

const platformCoupons = [
  {
    code: "WELCOME20",
    title: "20% off your order",
    description: "20% off on items, up to ₹100. Minimum order ₹199.",
    discountType: "PERCENTAGE",
    percentOff: 20,
    maxDiscountAmount: 100,
    minOrderAmount: 199,
    perUserLimit: 1,
  },
  {
    code: "FREEDEL",
    title: "Free delivery",
    description: "No delivery fee on orders above ₹149.",
    discountType: "FREE_DELIVERY",
    percentOff: null,
    maxDiscountAmount: null,
    minOrderAmount: 149,
    perUserLimit: 3,
  },
];

try {
  for (const coupon of platformCoupons) {
    const data = { ...coupon, storeId: null, isActive: true, deletedAt: null };
    const saved = await prisma.coupon.upsert({
      where: { code: coupon.code },
      create: data,
      update: data,
    });
    console.log(`✓ ${saved.code}: ${saved.title} (platform-wide)`);
  }
} finally {
  await prisma.$disconnect();
  await pool.end();
}
