// `expo-document-picker` in the web build: the browser's file dialog.
import { putCache } from "./expo-file-system";

type Result = { canceled: true; assets: null } | { canceled: false; assets: Array<{ uri: string; name: string; size: number; mimeType: string }> };

export function getDocumentAsync(_options?: unknown): Promise<Result> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".gpx,application/gpx+xml";
    input.oncancel = () => resolve({ canceled: true, assets: null });
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve({ canceled: true, assets: null });
      f.arrayBuffer().then((buf) => {
        const uri = "/cache/picked.gpx";
        putCache(uri, new Uint8Array(buf));
        resolve({ canceled: false, assets: [{ uri, name: f.name, size: f.size, mimeType: f.type }] });
      }, reject);
    };
    input.click();
  });
}
