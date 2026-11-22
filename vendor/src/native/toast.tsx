import { useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { palette } from "./palette";

export type ToastTone = "success" | "error" | "info";

type Toast = {
  id: number;
  message: string;
  title?: string | undefined;
  tone: ToastTone;
  durationMs: number;
};

type ToastState = {
  toasts: Toast[];
  push: (toast: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
};

let nextId = 1;

const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (toast) =>
    // Keep at most 3 on screen; newest at the bottom.
    set((state) => ({ toasts: [...state.toasts, { ...toast, id: nextId++ }].slice(-3) })),
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

/**
 * Shows a short, non-blocking message that disappears on its own.
 * Use for confirmations ("Saved") and errors; use a dialog only when the user
 * must choose (e.g. "Remove product?").
 */
export function showToast(
  message: string,
  options: { tone?: ToastTone; title?: string; durationMs?: number } = {},
) {
  const tone = options.tone ?? "success";
  useToastStore.getState().push({
    message,
    title: options.title,
    tone,
    durationMs: options.durationMs ?? (tone === "error" ? 4500 : 2500),
  });
}

const toneStyle: Record<ToastTone, { bg: string; fg: string; bar: string }> = {
  success: { bg: palette.ink, fg: "#FFFFFF", bar: palette.primary },
  error: { bg: palette.dangerSoft, fg: palette.danger, bar: palette.danger },
  info: { bg: palette.warningSoft, fg: palette.ink, bar: palette.warning },
};

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useToastStore((state) => state.dismiss);
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(16)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: 0, duration: 180, useNativeDriver: true }),
    ]).start();
    const timer = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() =>
        dismiss(toast.id),
      );
    }, toast.durationMs);
    return () => clearTimeout(timer);
  }, [dismiss, opacity, toast.durationMs, toast.id, translateY]);

  const colors = toneStyle[toast.tone];
  return (
    <Animated.View style={{ opacity, transform: [{ translateY }] }}>
      <Pressable
        accessibilityRole="alert"
        onPress={() => dismiss(toast.id)}
        style={[styles.toast, { backgroundColor: colors.bg, borderLeftColor: colors.bar }]}
      >
        {toast.title ? (
          <Text style={[styles.title, { color: colors.fg }]}>{toast.title}</Text>
        ) : null}
        <Text style={[styles.message, { color: colors.fg }]}>{toast.message}</Text>
      </Pressable>
    </Animated.View>
  );
}

/** Mount once near the root, after the navigator, so toasts float above screens. */
export function ToastHost() {
  const toasts = useToastStore((state) => state.toasts);
  const insets = useSafeAreaInsets();
  if (!toasts.length) return null;
  return (
    <View pointerEvents="box-none" style={[styles.host, { bottom: insets.bottom + 72 }]}>
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: "absolute", left: 16, right: 16, gap: 8 },
  toast: {
    borderRadius: 12,
    borderLeftWidth: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  title: { fontSize: 14, fontWeight: "800", marginBottom: 2 },
  message: { fontSize: 14, fontWeight: "600" },
});
