// `react-native` in the web build: react-native-web, plus the few things that need a browser answer.
import { Dimensions, useWindowDimensions as useViewport } from "react-native-web";
export * from "react-native-web";

/** Below the desktop breakpoint the app is a centred column (index.html), and screens size themselves from this. */
export function useWindowDimensions() {
  const d = useViewport();
  const width = d.width || Dimensions.get("window").width;
  return { ...d, width: width < 900 ? Math.min(width, 560) : width };
}

type Button = { text?: string; style?: string; onPress?: () => void };
export const Alert = {
  // react-native-web's Alert does nothing.
  alert(title: string, message?: string, buttons?: Button[]) {
    const text = message ? `${title}\n\n${message}` : title;
    if (!buttons || buttons.length <= 1) {
      window.alert(text);
      buttons?.[0]?.onPress?.();
    } else if (window.confirm(text)) buttons.find((b) => b.style !== "cancel")?.onPress?.();
    else buttons.find((b) => b.style === "cancel")?.onPress?.();
  },
};

export const Linking = {
  async openURL(url: string) {
    // A new tab; if the browser blocks it (checkout opens after async work), this tab.
    const tab = window.open(url, "_blank");
    if (tab) tab.opener = null;
    else window.location.assign(url);
  },
};

export const TurboModuleRegistry = { get: () => null, getEnforcing: () => ({}) };
