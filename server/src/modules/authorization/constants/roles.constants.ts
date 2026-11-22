/**
 * Role codes stored in the `roles.code` column.
 *
 * CUSTOMER and STORE_OWNER are created by seed-db.mjs.
 * ADMIN is required for managing the global catalog (categories, brands,
 * units, master products, product images). Create a role row with
 * code 'ADMIN' and assign it to platform administrators.
 */
export const AppRole = {
  CUSTOMER: 'CUSTOMER',
  STORE_OWNER: 'STORE_OWNER',
  ADMIN: 'ADMIN',
} as const;

export type AppRoleCode = (typeof AppRole)[keyof typeof AppRole];
