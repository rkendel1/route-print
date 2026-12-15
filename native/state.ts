/**
 * The composition being made (one at a time), its map data, and the person's settings. Module state with
 * useSyncExternalStore: small, and the same on every screen of the flow.
 */
import { useSyncExternalStore } from "react";
import { File, Paths } from "expo-file-system";
import type { Composition } from "../shared/geo/composition";
import type { Units } from "../shared/geo/format";
import type { GeoData, PackedGeo } from "../shared/geo/osm";

type Listener = () => void;
function store<T>(initial: T) {
  let value = initial;
  const ls = new Set<Listener>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      for (const l of ls) l();
    },
    subscribe: (l: Listener) => (ls.add(l), () => void ls.delete(l)),
  };
}

export const draft = store<Composition | null>(null);
export const useDraft = () => useSyncExternalStore(draft.subscribe, draft.get);
export function updateDraft(change: (c: Composition) => Composition) {
  const c = draft.get();
  if (c) draft.set({ ...change(c), updatedAt: new Date().toISOString() });
}

/** The map data currently loaded for the draft (it covers more than the frame, so small pans need no fetch). */
export const area = store<{ geo: GeoData | null; packed: PackedGeo | null; loading: boolean; error: string | null }>({ geo: null, packed: null, loading: false, error: null });
export const useArea = () => useSyncExternalStore(area.subscribe, area.get);

// ---------------------------------------------------------------- settings

interface Settings {
  units: Units;
}
const settingsFile = () => new File(Paths.document, "settings.json");
const settings = store<Settings>(
  (() => {
    try {
      const f = settingsFile();
      return { units: "km", ...(f.exists ? (JSON.parse(f.textSync()) as Partial<Settings>) : {}) } as Settings;
    } catch {
      return { units: "km" };
    }
  })(),
);
export const useSettings = () => useSyncExternalStore(settings.subscribe, settings.get);
export const getSettings = settings.get;
export function setSettings(change: Partial<Settings>) {
  const next = { ...settings.get(), ...change };
  settings.set(next);
  void (async () => {
    const f = settingsFile();
    if (!f.exists) f.create();
    await f.write(JSON.stringify(next));
  })().catch(() => {});
}
