/** On the web, a wide window gets the desktop layout and a narrow one (a phone's browser) the mobile layout. */
import { useWindowDimensions } from "react-native";

export const DESKTOP_MIN_WIDTH = 900;

export function useDesktop(): boolean {
  return useWindowDimensions().width >= DESKTOP_MIN_WIDTH;
}
