import { CouponDiscountType, Prisma } from '@prisma/client';

import { CouponContext, CouponRules, evaluateCoupon, normalizeCouponCode } from './evaluate-coupon';

const D = (n: number) => new Prisma.Decimal(n);
const NOW = new Date('2026-11-23T10:00:00Z');
const STORE = 'store-1';

const percent = (overrides: Partial<CouponRules> = {}): CouponRules => ({
  discountType: CouponDiscountType.PERCENTAGE,
  percentOff: D(20),
  maxDiscountAmount: D(100),
  minOrderAmount: D(199),
  storeId: STORE,
  startsAt: new Date('2026-11-01T00:00:00Z'),
  endsAt: null,
  usageLimit: null,
  perUserLimit: 1,
  usedCount: 0,
  isActive: true,
  deletedAt: null,
  ...overrides,
});

const freeDelivery = (overrides: Partial<CouponRules> = {}): CouponRules =>
  percent({ discountType: CouponDiscountType.FREE_DELIVERY, percentOff: null, maxDiscountAmount: null, minOrderAmount: D(0), ...overrides });

const ctx = (overrides: Partial<CouponContext> = {}): CouponContext => ({
  storeId: STORE,
  subtotal: D(300),
  deliveryFee: D(25),
  isDelivery: true,
  userRedemptions: 0,
  now: NOW,
  ...overrides,
});

const discountOf = (r: ReturnType<typeof evaluateCoupon>) => (r.ok ? Number(r.discount) : r.reason);

describe('evaluateCoupon — percentage', () => {
  it('takes the percentage off the item total', () => {
    expect(discountOf(evaluateCoupon(percent(), ctx({ subtotal: D(300) })))).toBe(60);
  });

  it('caps the discount at maxDiscountAmount ("up to ₹100")', () => {
    expect(discountOf(evaluateCoupon(percent(), ctx({ subtotal: D(1000) })))).toBe(100);
  });

  it('has no cap when maxDiscountAmount is null', () => {
    expect(discountOf(evaluateCoupon(percent({ maxDiscountAmount: null }), ctx({ subtotal: D(1000) })))).toBe(200);
  });

  it('rounds down to paise', () => {
    expect(discountOf(evaluateCoupon(percent({ percentOff: D(15), minOrderAmount: D(0) }), ctx({ subtotal: D(33.33) })))).toBe(4.99);
  });

  it('tells the customer how much more to add below the minimum order', () => {
    const r = evaluateCoupon(percent(), ctx({ subtotal: D(150) }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toContain('₹49 more');
  });
});

describe('evaluateCoupon — free delivery', () => {
  it('discounts exactly the delivery fee', () => {
    expect(discountOf(evaluateCoupon(freeDelivery(), ctx({ deliveryFee: D(25) })))).toBe(25);
  });

  it('is refused for pickup orders', () => {
    expect(evaluateCoupon(freeDelivery(), ctx({ isDelivery: false })).ok).toBe(false);
  });

  it('is refused when delivery is already free', () => {
    const r = evaluateCoupon(freeDelivery(), ctx({ deliveryFee: D(0) }));
    expect(!r.ok && r.reason).toBe('Delivery is already free for this order.');
  });
});

describe('evaluateCoupon — eligibility', () => {
  it('platform coupons (storeId null) work at any store', () => {
    expect(evaluateCoupon(percent({ storeId: null }), ctx({ storeId: 'other-store' })).ok).toBe(true);
  });

  it('store coupons only work at their own store', () => {
    expect(evaluateCoupon(percent(), ctx({ storeId: 'other-store' })).ok).toBe(false);
  });

  it.each([
    ['inactive', percent({ isActive: false }), 'no longer active'],
    ['deleted', percent({ deletedAt: NOW }), 'no longer active'],
    ['not started', percent({ startsAt: new Date('2026-12-01T00:00:00Z') }), 'not active yet'],
    ['expired', percent({ endsAt: new Date('2026-11-20T00:00:00Z') }), 'expired'],
    ['fully redeemed', percent({ usageLimit: 10, usedCount: 10 }), 'fully redeemed'],
  ])('rejects a coupon that is %s', (_label, coupon, reason) => {
    const r = evaluateCoupon(coupon, ctx());
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toContain(reason);
  });

  it('enforces the per-customer limit', () => {
    expect(evaluateCoupon(percent(), ctx({ userRedemptions: 1 })).ok).toBe(false);
    expect(evaluateCoupon(percent({ perUserLimit: 3 }), ctx({ userRedemptions: 2 })).ok).toBe(true);
  });
});

describe('normalizeCouponCode', () => {
  it('is case-insensitive and trims spaces', () => {
    expect(normalizeCouponCode('  sharma20 ')).toBe('SHARMA20');
  });
});
