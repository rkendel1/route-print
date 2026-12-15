/// <reference types="node" />
/**
 * The pinned Overture release's spatial index (scripts/overture/index.mts), bundled into the server build so every
 * deployment carries exactly the index its code was tested with. ROUTEPRINT_OVERTURE_INDEX (a file) overrides it, for
 * tests against a local fixture.
 */
import { readFile } from "node:fs/promises";
import bundled from "../assets/overture/2026-11-18.0.json" with { type: "json" };
import { OVERTURE_RELEASE, type OvertureIndex } from "../shared/mapdata/overture.js";

let loaded: Promise<OvertureIndex> | null = null;

export function overtureIndex(): Promise<OvertureIndex> {
  loaded ??= (async () => {
    const path = process.env.ROUTEPRINT_OVERTURE_INDEX;
    const index = path ? (JSON.parse(await readFile(path, "utf8")) as OvertureIndex) : (bundled as unknown as OvertureIndex);
    if (index.release !== OVERTURE_RELEASE || !index.files.length) throw new Error(`Overture index ${path ?? "(bundled)"} is not for release ${OVERTURE_RELEASE}`);
    return index;
  })();
  loaded.catch(() => (loaded = null));
  return loaded;
}
