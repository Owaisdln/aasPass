// Bundled photos for each product category. Used for the Home category tiles
// and as the fallback when a product's own photo is missing or can't load.
export const categoryImages: Record<string, number> = {
  "Fruits & Vegetables": require("../assets/fresh-basket.jpg"),
  "Dairy, Bread & Eggs": require("../assets/milk.jpg"),
  "Snacks & Drinks": require("../assets/snacks.jpg"),
  Staples: require("../assets/bread.jpg"),
  "Personal Care": require("../assets/personal-care.jpg"),
  Household: require("../assets/household.jpg"),
  Health: require("../assets/pharmacy-kit.jpg"),
};

/** Generic grocery photo when the category is unknown. */
export const defaultProductImage: number = require("../assets/fresh-basket.jpg");

// Store categories don't always match the names above exactly
// ("Dairy & Bakery", "Beverages"…), so fall back to keyword matching.
const keywordImages: [RegExp, string][] = [
  [/dairy|milk|egg|curd|paneer/i, "Dairy, Bread & Eggs"],
  [/fruit|vegetable|veg\b|fresh/i, "Fruits & Vegetables"],
  [/snack|drink|beverage|juice|chip/i, "Snacks & Drinks"],
  [/staple|rice|atta|flour|dal|grain|bread|bakery/i, "Staples"],
  [/personal|care|beauty|hygiene/i, "Personal Care"],
  [/household|clean|home/i, "Household"],
  [/health|pharma|medic|wellness/i, "Health"],
];

/** Bundled photo that best matches a category name. */
export function categoryImageFor(category: string | undefined): number {
  if (!category) return defaultProductImage;
  const exact = categoryImages[category];
  if (exact) return exact;
  const match = keywordImages.find(([pattern]) => pattern.test(category));
  return (match && categoryImages[match[1]]) ?? defaultProductImage;
}
