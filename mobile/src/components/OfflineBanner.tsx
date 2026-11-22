import { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { getConnection, onConnectionChange } from "../api/config";
import { useAppStore } from "../store";

const ONLINE_CHECK_MS = 20_000;
const OFFLINE_CHECK_MS = 5_000;
const PING_TIMEOUT_MS = 5_000;

/** True when the backend answers its health route within the timeout. */
const pingBackend = async (apiUrl: string) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  try {
    const response = await fetch(`${apiUrl}/`, { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Thin bar shown at the top while the aasPass server can't be reached.
 * Re-checks every few seconds; when the connection comes back it hides and
 * refreshes the data on screen so nothing stays stale.
 */
export function OfflineBanner() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const [offline, setOffline] = useState(false);
  const offlineRef = useRef(false);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const check = async () => {
      if (timer) clearTimeout(timer);
      const { apiUrl } = getConnection();
      // No backend configured (local demo data) -> nothing to be offline from.
      const reachable = apiUrl ? await pingBackend(apiUrl) : true;
      if (stopped) return;

      if (!reachable !== offlineRef.current) {
        offlineRef.current = !reachable;
        setOffline(!reachable);
        if (reachable) {
          // Back online: reload what's on screen.
          void queryClient.invalidateQueries();
          void useAppStore.getState().syncOrders().catch(() => undefined);
        }
      }
      timer = setTimeout(() => void check(), reachable ? ONLINE_CHECK_MS : OFFLINE_CHECK_MS);
    };

    void check();
    const unsubscribeConnection = onConnectionChange(() => void check());
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      unsubscribeConnection();
      appState.remove();
    };
  }, [queryClient]);

  if (!offline) return null;
  return (
    <View pointerEvents="none" style={[styles.banner, { paddingTop: insets.top + 6 }]}>
      <Text style={styles.text}>{"Can't reach aasPass. Check your internet — retrying…"}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    backgroundColor: "#B42318",
    paddingBottom: 8,
    paddingHorizontal: 16,
  },
  text: { color: "#FFFFFF", fontSize: 13, fontWeight: "700", textAlign: "center" },
});
