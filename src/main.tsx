// The web host for RoutePrint. The app itself is native/App.tsx, shared with iOS and Android; this file is the
// counterpart of the host `feltkit build ios|android` generates: it makes the client, reports the connection and
// renders <App>. Browser versions of the native modules are in src/web/.
import { useCallback, useEffect, useState } from "react";
import { AppRegistry } from "react-native";
import { createClient, FeltKitProvider, type NativeConnection } from "@feltdb/feltkit/native";
import { loadFiles } from "./web/expo-file-system";

const client = createClient({ url: location.origin });

async function start() {
  // Saved artwork and settings are read synchronously by the screens, so they are loaded before the app is imported.
  await loadFiles();
  const { default: App } = await import("../native/App");

  function Root() {
    const [state, setState] = useState<"connecting" | "online" | "offline">("connecting");
    const connect = useCallback(() => {
      client.session().then(
        () => setState("online"),
        () => setState("offline"),
      );
    }, []);
    useEffect(() => {
      connect();
      window.addEventListener("online", connect);
      return () => window.removeEventListener("online", connect);
    }, [connect]);
    const connection = (state === "offline" ? { state, message: "Cannot reach RoutePrint.", retry: connect } : { state, retry: connect }) as NativeConnection;
    return (
      <FeltKitProvider client={client}>
        <App link={null} onLinkHandled={() => {}} url={null} onUrlHandled={() => {}} connection={connection} />
      </FeltKitProvider>
    );
  }

  AppRegistry.registerComponent("RoutePrint", () => Root);
  AppRegistry.runApplication("RoutePrint", { rootTag: document.getElementById("root") });
}

void start();
