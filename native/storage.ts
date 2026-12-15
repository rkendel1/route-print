/**
 * Artwork kept on the phone: one JSON file per composition (the whole document, with its geographic source) and the
 * map data it was drawn from (packed OSM geometry), so it reopens and re-renders offline. No account needed.
 */
import { Directory, File, Paths } from "expo-file-system";
import { invalidComposition, type Composition } from "../shared/geo/composition";
import type { PackedGeo } from "../shared/geo/osm";

const dir = () => {
  const d = new Directory(Paths.document, "artwork");
  if (!d.exists) d.create();
  return d;
};
const docFile = (id: string) => new File(dir(), `${id}.json`);
const geoFile = (id: string) => new File(dir(), `${id}.geo.json`);

async function writeAtomic(target: File, text: string) {
  const tmp = new File(dir(), `${target.name}.tmp`);
  if (tmp.exists) tmp.delete();
  tmp.create();
  await tmp.write(text);
  if (target.exists) target.delete();
  await tmp.move(target);
}

export function listArtwork(): Composition[] {
  const out: Composition[] = [];
  for (const f of dir().list()) {
    if (!(f instanceof File) || !f.name.endsWith(".json") || f.name.endsWith(".geo.json")) continue;
    try {
      const c = JSON.parse(f.textSync()) as Composition;
      if (!invalidComposition(c)) out.push(c);
    } catch {
      // A damaged file is skipped, not shown broken.
    }
  }
  return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

export async function saveArtwork(c: Composition, geo: PackedGeo | null): Promise<void> {
  await writeAtomic(docFile(c.id), JSON.stringify(c));
  if (geo) await writeAtomic(geoFile(c.id), JSON.stringify(geo));
  notify();
}

export function loadGeo(id: string): PackedGeo | null {
  try {
    const f = geoFile(id);
    return f.exists ? (JSON.parse(f.textSync()) as PackedGeo) : null;
  } catch {
    return null;
  }
}

export function deleteArtwork(id: string): void {
  for (const f of [docFile(id), geoFile(id)]) if (f.exists) f.delete();
  notify();
}

const listeners = new Set<() => void>();
let version = 0;
function notify() {
  version++;
  for (const l of listeners) l();
}
export const subscribeArtwork = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const artworkVersion = () => version;
