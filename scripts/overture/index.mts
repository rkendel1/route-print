/**
 * Builds RoutePrint's spatial index of one Overture Maps release: for each GeoParquet file of the themes RoutePrint
 * draws, its size and the bounding box of each row group (from the files' own column statistics). The server reads it
 * to fetch only the row groups an artwork's area touches (feltkit/mapdata/overture.ts). Built once per release; the
 * output is committed (assets/overture/<release>.json) so a print can be re-rendered from the same pinned data.
 *
 *   NODE_USE_ENV_PROXY=1 node --import tsx scripts/overture/index.mts [release]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { asyncBufferFromUrl, parquetMetadataAsync } from "hyparquet";
import { OVERTURE_BASE, OVERTURE_RELEASE, OVERTURE_TYPES, type OvertureIndex } from "../../shared/mapdata/overture.ts";

const release = process.argv[2] ?? OVERTURE_RELEASE;

async function keys(prefix: string): Promise<string[]> {
  const out: string[] = [];
  let token: string | undefined;
  for (;;) {
    const u = `${OVERTURE_BASE}/?list-type=2&prefix=${encodeURIComponent(prefix)}${token ? `&continuation-token=${encodeURIComponent(token)}` : ""}`;
    const t = await (await fetch(u)).text();
    out.push(...[...t.matchAll(/<Key>([^<]+\.parquet)<\/Key>/g)].map((m) => m[1]!));
    const m = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(t);
    if (!m) return out;
    token = m[1];
  }
}

const r4 = (n: number, up: boolean) => (up ? Math.ceil(n * 1e4) : Math.floor(n * 1e4)) / 1e4;

const index: OvertureIndex = { release, base: OVERTURE_BASE, built: new Date().toISOString(), files: [] };
for (const type of OVERTURE_TYPES) {
  const ks = await keys(`release/${release}/${type}/`);
  let done = 0;
  const work = ks.map((key) => async () => {
    const file = await asyncBufferFromUrl({ url: `${OVERTURE_BASE}/${key}` });
    const md = await parquetMetadataAsync(file);
    const col = (rg: (typeof md.row_groups)[number], name: string) => rg.columns.find((c) => c.meta_data?.path_in_schema.join(".") === name)?.meta_data?.statistics;
    let row = 0;
    const groups: [number, number, number, number, number, number][] = [];
    for (const rg of md.row_groups) {
      const n = Number(rg.num_rows);
      const xmin = col(rg, "bbox.xmin")?.min_value, xmax = col(rg, "bbox.xmax")?.max_value, ymin = col(rg, "bbox.ymin")?.min_value, ymax = col(rg, "bbox.ymax")?.max_value;
      if ([xmin, xmax, ymin, ymax].every((v) => typeof v === "number")) groups.push([r4(xmin as number, false), r4(ymin as number, false), r4(xmax as number, true), r4(ymax as number, true), row, row + n]);
      row += n;
    }
    index.files.push({ type, key, bytes: file.byteLength, groups });
    if (++done % 16 === 0) console.log(type, done, "/", ks.length);
  });
  for (let i = 0; i < work.length; i += 8) await Promise.all(work.slice(i, i + 8).map((w) => w()));
}
index.files.sort((a, b) => (a.key < b.key ? -1 : 1));
mkdirSync("assets/overture", { recursive: true });
writeFileSync(`assets/overture/${release}.json`, JSON.stringify(index));
console.log("files", index.files.length, "row groups", index.files.reduce((n, f) => n + f.groups.length, 0));
