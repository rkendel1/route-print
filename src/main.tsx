// RoutePrint is a native app (native/App.tsx). This web page only says so: the instance's web root, for people who
// open its address in a browser. The screens and the engine live in native/ and shared/geo/.
import { createRoot } from "react-dom/client";

function Page() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 560, margin: "15vh auto", padding: 24, color: "#1c1c1c" }}>
      <h1 style={{ letterSpacing: "0.2em" }}>ROUTEPRINT</h1>
      <p>Turn the places that matter into art. RoutePrint is an iPhone and Android app; this server gives it map data and print files.</p>
      <p style={{ color: "#666", fontSize: 14 }}>
        Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, available under the Open Database License.
      </p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Page />);
