// The document picker, for the browser harness: "picks" the GPX file the harness seeded at /cache/picked.gpx (a real
// track derived from OpenStreetMap by scripts/real-data.mts), as expo-document-picker returns a file copied to the cache.
import { File } from "expo-file-system";

export async function getDocumentAsync(_options?: unknown) {
  const f = new File("/cache/picked.gpx");
  if (!f.exists) return { canceled: true, assets: null };
  const name = (globalThis as unknown as { __pickedName?: string }).__pickedName ?? "picked.gpx";
  return { canceled: false, assets: [{ uri: f.path, name, size: f.size, mimeType: "application/gpx+xml" }] };
}
