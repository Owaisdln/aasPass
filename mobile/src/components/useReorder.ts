import { useState } from "react";
import { Alert } from "react-native";
import { router } from "expo-router";
import Toast from "react-native-toast-message";
import { useAppStore } from "../store";

/**
 * Re-adds a past order's items to the cart, then opens the cart.
 * Asks before replacing a cart that holds items from another store, and
 * reports items skipped (out of stock) or reduced (limited by stock).
 */
export function useReorder() {
  const reorder = useAppStore((state) => state.reorder);
  const syncOrders = useAppStore((state) => state.syncOrders);
  const [isReordering, setIsReordering] = useState(false);

  const run = async (orderId: string, forceSwitch = false): Promise<void> => {
    setIsReordering(true);
    try {
      // Make sure we repeat what the store actually fulfilled (replacements).
      await syncOrders().catch(() => undefined);
      const result = await reorder(orderId, forceSwitch);
      if (result.status === "conflict") {
        Alert.alert(
          "Replace your cart?",
          "Your cart has items from another store. Reordering will replace them with this order's items.",
          [
            { text: "Keep cart", style: "cancel" },
            { text: "Replace", style: "destructive", onPress: () => void run(orderId, true) },
          ],
        );
        return;
      }
      if (result.status === "unavailable") {
        Toast.show({ type: "error", text1: "These items are out of stock right now" });
        return;
      }
      const notes = [
        result.skipped ? `${result.skipped} unavailable` : "",
        result.reduced ? `${result.reduced} limited by stock` : "",
      ].filter(Boolean);
      Toast.show({
        type: "success",
        text1: `Added ${result.added} item${result.added === 1 ? "" : "s"} to cart`,
        ...(notes.length ? { text2: notes.join(" · ") } : {}),
      });
      router.push("/cart");
    } catch (error) {
      Toast.show({
        type: "error",
        text1: "Could not reorder",
        text2: error instanceof Error ? error.message : "Please try again.",
      });
    } finally {
      setIsReordering(false);
    }
  };

  return { reorder: run, isReordering };
}
