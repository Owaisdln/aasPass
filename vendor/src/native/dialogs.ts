import { Alert, Platform, type AlertButton } from "react-native";

const webText = (title: string, message?: string) => (message ? `${title}\n\n${message}` : title);

/**
 * Drop-in replacement for Alert.alert(title, message?, buttons?) that also
 * works on web.
 *
 * - Native (iOS/Android): calls Alert.alert unchanged.
 * - Web: Alert.alert is a no-op in react-native-web, so:
 *     - 0 or 1 button  -> window.alert, then runs that button's onPress.
 *     - 2+ buttons     -> window.confirm. OK runs the last non-cancel button,
 *                         Cancel runs the cancel button (if any).
 */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (Platform.OS !== "web") {
    Alert.alert(title, message, buttons);
    return;
  }
  if (typeof window === "undefined") return;

  if (!buttons || buttons.length <= 1) {
    window.alert(webText(title, message));
    buttons?.[0]?.onPress?.();
    return;
  }

  const cancel = buttons.find((b) => b.style === "cancel");
  const action =
    [...buttons].reverse().find((b) => b.style !== "cancel") ?? buttons[buttons.length - 1];
  if (window.confirm(webText(title, message))) action?.onPress?.();
  else cancel?.onPress?.();
}

type ConfirmOptions = {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
};

/**
 * Cross-platform yes/no confirmation.
 *
 * React Native's Alert.alert is a no-op on web (react-native-web ships an empty
 * implementation), so buttons that rely on it silently do nothing in the
 * browser. On web this falls back to the browser's native confirm dialog.
 *
 * Resolves true when the user confirms, false otherwise.
 */
export function confirmAction({
  title,
  message,
  confirmText = "OK",
  cancelText = "Cancel",
  destructive = false,
}: ConfirmOptions): Promise<boolean> {
  if (Platform.OS === "web") {
    const text = message ? `${title}\n\n${message}` : title;
    const confirmFn = typeof window !== "undefined" ? window.confirm : undefined;
    return Promise.resolve(confirmFn ? confirmFn(text) : true);
  }

  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: cancelText, style: "cancel", onPress: () => resolve(false) },
        {
          text: confirmText,
          style: destructive ? "destructive" : "default",
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
