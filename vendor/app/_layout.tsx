import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { ToastHost, showToast } from "../src/native/toast";
import { OfflineBanner } from "../src/native/offline-banner";
import { router, Stack } from "expo-router";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { onUnauthorized } from "../src/features/vendor/api/client";
import { hydrateConnection } from "../src/features/vendor/api/config";
import { refreshSupabaseToken } from "../src/features/vendor/api/auth";
import * as api from "../src/features/vendor/api/vendor";
import { useSession } from "../src/features/vendor/session";
import { palette } from "../src/native/ui";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
});

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([hydrateConnection(), useSession.persist.rehydrate()])
      .then(async () => {
        if (!active) return;
        const { session, token } = useSession.getState();
        if (session?.mode === "live" && !token?.startsWith("demo.")) {
          const refreshedToken = await refreshSupabaseToken();
          const currentSession = useSession.getState().session;
          if (refreshedToken && currentSession?.mode === "live" && active) {
            useSession.getState().signIn(currentSession, refreshedToken);
          }
        }
        if (active) setReady(true);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "App setup failed");
      });
    return () => {
      active = false;
    };
  }, []);

  // A saved login can expire (demo sessions last 12 hours) or be signed out
  // elsewhere. When the server rejects it, sign out and go back to sign-in
  // instead of leaving every screen showing an error.
  useEffect(() => {
    onUnauthorized(() => {
      const { session, signOut } = useSession.getState();
      if (session?.mode !== "live") return;
      signOut();
      queryClient.clear();
      router.replace("/");
      showToast("Please sign in again.", { tone: "info", title: "Your session expired" });
    });
    return () => onUnauthorized(null);
  }, []);

  if (!ready) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: palette.background,
          gap: 12,
        }}
      >
        {error ? (
          <Text style={{ color: palette.danger }}>{error}</Text>
        ) : (
          <ActivityIndicator size="large" color={palette.primary} />
        )}
      </View>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <OrderUpdatesListener />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.background },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="connect" options={{ presentation: "modal" }} />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="orders/[orderId]" />
        <Stack.Screen name="products/new" />
        <Stack.Screen name="products/[productId]" />
        <Stack.Screen name="store/hours" />
        <Stack.Screen name="store/delivery" />
        <Stack.Screen name="store/offers" />
      </Stack>
      <OfflineBanner />
      <ToastHost />
    </QueryClientProvider>
  );
}

function OrderUpdatesListener() {
  const client = useQueryClient();

  useEffect(
    () =>
      api.subscribeToOrderUpdates(
        () => {
          void client.invalidateQueries({ queryKey: ["vendor"] });
        },
        () => {
          void client.invalidateQueries({ queryKey: ["vendor"] });
          showToast("Review it and accept, reject, or suggest a replacement.", {
            tone: "info",
            title: "New order received",
            durationMs: 6000,
          });
        },
      ),
    [client],
  );

  return null;
}
