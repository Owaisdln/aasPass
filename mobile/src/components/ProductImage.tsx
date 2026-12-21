import { useState } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import { categoryImageFor } from "../categoryImages";
import type { Product } from "../model";

/**
 * Product photo with a graceful fallback: if the product has no photo, or the
 * photo fails to load (e.g. image storage is unreachable), show the bundled
 * photo for its category instead of an empty box.
 */
export function ProductImage({
  product,
  style,
}: {
  product: Pick<Product, "image" | "category">;
  style: StyleProp<ImageStyle>;
}) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const fallback = categoryImageFor(product.category);
  const useRemote = Boolean(product.image) && product.image !== failedUri;

  return (
    <Image
      source={useRemote ? { uri: product.image } : fallback}
      style={style}
      resizeMode="contain"
      onError={() => {
        if (product.image) setFailedUri(product.image);
      }}
    />
  );
}
