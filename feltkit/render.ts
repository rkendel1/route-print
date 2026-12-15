/// <reference types="node" />
/**
 * Print files: a saved composition rendered at full print resolution with the shared engine, the PNG made by the
 * strip rasteriser (feltkit/render/), stored in the files service. This is the function the commerce layer calls to
 * get a print file for an order (native/order/README.md): `render:print` with the product's size and ppi.
 */
import { createHash } from "node:crypto";
import { PassThrough } from "node:stream";
import { fail, s } from "@feltdb/feltkit";
import { app, compositions, renders } from "./app.js";
import { api } from "./_generated/api.js";
import { loadArea } from "./geo.js";
import { renderPng } from "./render/png.js";
import { expand } from "../shared/geo/bbox.js";
import { compositionExtent, invalidComposition, type Composition } from "../shared/geo/composition.js";
import { unpackGeo } from "../shared/geo/osm.js";
import { pageInches, printSize, PRINT_SIZES, type PrintArea } from "../shared/geo/print.js";
import { renderArea } from "../shared/geo/render.js";

export const record = app.query({
  access: "render.write",
  visibility: "internal",
  args: { id: s.string() },
  handler: async (ctx, { id }) => {
    const owner = ctx.auth.requirePrincipal().id;
    const r = await ctx.db.get(compositions, id);
    return r && r.owner === owner ? r.doc : null;
  },
});

export const remember = app.mutation({
  access: "render.write",
  visibility: "internal",
  args: { compositionId: s.string(), fileId: s.string(), format: s.enum(["png", "svg"]), widthPx: s.integer(), heightPx: s.integer(), widthIn: s.number(), heightIn: s.number(), bytes: s.integer(), sha256: s.string(), quality: s.string() },
  handler: async (ctx, a) => {
    const owner = ctx.auth.requirePrincipal().id;
    return ctx.db.insert(renders, { owner, ...a, createdAt: Date.now() });
  },
});

/**
 * Render a saved composition as a print file. `sizeId`/`orientation` override the composition's own (a product
 * chosen at checkout); `ppi` 72–300; or pass an exact `area` (pixels and inches) as the commerce layer's product
 * template specifies. The geometry is re-fetched for the composition's exact extent (from cache when fresh).
 */
export const print = app.action({
  access: "render.write",
  quota: [{ per: "principal", limit: 6, windowMs: 60_000 }],
  args: {
    compositionId: s.string(),
    format: s.enum(["png", "svg"]),
    sizeId: s.optional(s.enum(PRINT_SIZES.map((p) => p.id) as [string, ...string[]])),
    orientation: s.optional(s.enum(["portrait", "landscape"])),
    ppi: s.optional(s.integer({ minimum: 72, maximum: 300 })),
    area: s.optional(s.object({ widthPx: s.integer({ minimum: 16, maximum: 12000 }), heightPx: s.integer({ minimum: 16, maximum: 12000 }), widthIn: s.number({ minimum: 1, maximum: 60 }), heightIn: s.number({ minimum: 1, maximum: 60 }) })),
  },
  handler: async (ctx, a) => {
    const doc = await ctx.runQuery(api.render.record, { id: a.compositionId });
    if (!doc) return fail("NOT_FOUND", "There is no such artwork.");
    const c = { ...(JSON.parse(doc) as Composition) };
    const bad = invalidComposition(c);
    if (bad) return fail("FAILED_PRECONDITION", `The saved composition is not valid: ${bad}.`);
    if (a.sizeId) c.sizeId = a.sizeId;
    if (a.orientation) c.orientation = a.orientation;
    const page = pageInches(printSize(c.sizeId), c.orientation);
    const ppi = a.ppi ?? 300;
    const area: PrintArea = a.area ?? { widthPx: Math.round(page.widthIn * ppi), heightPx: Math.round(page.heightIn * ppi), widthIn: page.widthIn, heightIn: page.heightIn };
    const { bbox } = compositionExtent(c);
    const { geo } = await loadArea(ctx, expand(bbox, 0.02), c.detail);
    let result;
    try {
      result = renderArea(c, unpackGeo(geo), area);
    } catch (e) {
      return fail("INVALID_ARGUMENT", e instanceof Error ? e.message : String(e));
    }
    const { scene, svg, quality } = result;
    let bytes: Buffer;
    if (a.format === "svg") bytes = Buffer.from(svg, "utf8");
    else {
      const sink = new PassThrough();
      const parts: Buffer[] = [];
      sink.on("data", (d: Buffer) => parts.push(d));
      await renderPng(scene, { ppi: area.widthPx / area.widthIn, out: sink });
      sink.end();
      bytes = Buffer.concat(parts);
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const name = `${(c.text.title || "routeprint").replace(/[^A-Za-z0-9]+/g, "-").slice(0, 60)}-${area.widthPx}x${area.heightPx}.${a.format}`;
    const file = await ctx.services.files.upload({ name, contentType: a.format === "png" ? "image/png" : "image/svg+xml", content: bytes, metadata: { compositionId: a.compositionId, widthPx: area.widthPx, heightPx: area.heightPx } });
    await ctx.runMutation(api.render.remember, { compositionId: a.compositionId, fileId: file.id, format: a.format, widthPx: area.widthPx, heightPx: area.heightPx, widthIn: area.widthIn, heightIn: area.heightIn, bytes: bytes.length, sha256, quality: JSON.stringify(quality) });
    const link = await ctx.services.files.link(file.id, { expiresInSeconds: 3600, disposition: "attachment" });
    return { fileId: file.id, url: link.url, expiresAt: link.expiresAt, bytes: bytes.length, sha256, widthPx: area.widthPx, heightPx: area.heightPx, widthIn: area.widthIn, heightIn: area.heightIn, quality, extent: scene.extent, osmFetchedAt: geo.fetchedAt };
  },
});
