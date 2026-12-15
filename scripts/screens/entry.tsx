// Browser host for the real native screens (native/App.tsx), for screenshots only. It mirrors the generated
// .feltkit/native/host.tsx (the same createNativeClient, the same App props); only the host differs: react-native-web
// instead of iOS, and the documents folder seeded from /fixture/ (saved artwork, a GPX file to "pick").
import { AppRegistry, AppState } from "react-native";
import { createNativeClient, FeltKitProvider } from "@feltdb/feltkit/native";
import { seedFile } from "expo-file-system";
import App from "../../native/App";

const fixture = (await (await fetch("/fixture/files.json")).json()) as Array<{ path: string; text: string }>;
for (const f of fixture) seedFile(f.path, f.text);
(globalThis as unknown as { __pickedName?: string }).__pickedName = new URLSearchParams(location.search).get("picked") ?? "picked.gpx";

const memory = new Map<string, string>();
const secureStore = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), deleteItemAsync: async (k: string) => void memory.delete(k) };
const client = createNativeClient({ url: location.origin, secureStore, fetch: globalThis.fetch.bind(globalThis), appState: AppState });
await client.session();
const connection = { state: "online" as const, retry() {} };

function Root() {
  return (
    <FeltKitProvider client={client}>
      <App link={null} onLinkHandled={() => {}} url={null} onUrlHandled={() => {}} connection={connection} />
    </FeltKitProvider>
  );
}
AppRegistry.registerComponent("app", () => Root);
AppRegistry.runApplication("app", { rootTag: document.getElementById("root") });
(window as unknown as { __ready: boolean }).__ready = true;
