// `expo-sharing` in the web build: "sharing" a file downloads it.
import { names } from "./expo-file-system";

export const isAvailableAsync = async () => true;
export async function shareAsync(uri: string, _options?: unknown) {
  const a = document.createElement("a");
  a.href = uri;
  a.download = names.get(uri) ?? "routeprint.png";
  a.click();
}
