/// <reference types="node" />
/**
 * Print files: a saved composition rendered at full print resolution with the shared engine, the PNG made by the
 * strip rasteriser (feltkit/render/), stored in the files service. This is the function the commerce layer calls to
 * get a print file for an order (native/order/README.md): `render:print` with the product's size and ppi. Server-side
 * code renders directly with renderComposition (feltkit/render/composition.ts).
 */
import { fail, s } from "@feltdb/feltkit";
import { app, compositions, renders } from "./app.js";
import { api } from "./_generated/api.js";
import { renderComposition } from "./render/composition.js";
import { invalidComposition, type Composition } from "../shared/geo/composition.js";
import { pageInches, printSize, PRINT_SIZES, type PrintArea } from "../shared/geo/print.js";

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
    const c = JSON.parse(doc) as Composition;
    const bad = invalidComposition(c);
    if (bad) return fail("FAILED_PRECONDITION", `The saved composition is not valid: ${bad}.`);
    const page = pageInches(printSize(a.sizeId ?? c.sizeId), a.orientation ?? c.orientation);
    const ppi = a.ppi ?? 300;
    const area: PrintArea = a.area ?? { widthPx: Math.round(page.widthIn * ppi), heightPx: Math.round(page.heightIn * ppi), widthIn: page.widthIn, heightIn: page.heightIn };
    let r;
    try {
      r = await renderComposition(ctx, c, { ...area, format: a.format, ...(a.sizeId ? { sizeId: a.sizeId } : {}), ...(a.orientation ? { orientation: a.orientation } : {}) });
    } catch (e) {
      if (e instanceof RangeError) return fail("INVALID_ARGUMENT", e.message);
      throw e;
    }
    const { bytes, quality } = r;
    const sha256 = r.sha256!;
    const name = `${(c.text.title || "routeprint").replace(/[^A-Za-z0-9]+/g, "-").slice(0, 60)}-${area.widthPx}x${area.heightPx}.${a.format}`;
    const file = await ctx.services.files.upload({ name, contentType: a.format === "png" ? "image/png" : "image/svg+xml", content: bytes, metadata: { compositionId: a.compositionId, widthPx: area.widthPx, heightPx: area.heightPx } });
    await ctx.runMutation(api.render.remember, { compositionId: a.compositionId, fileId: file.id, format: a.format, widthPx: area.widthPx, heightPx: area.heightPx, widthIn: area.widthIn, heightIn: area.heightIn, bytes: bytes.length, sha256, quality: JSON.stringify(quality) });
    const link = await ctx.services.files.link(file.id, { expiresInSeconds: 3600, disposition: "attachment" });
    return { fileId: file.id, url: link.url, expiresAt: link.expiresAt, bytes: bytes.length, sha256, widthPx: area.widthPx, heightPx: area.heightPx, widthIn: area.widthIn, heightIn: area.heightIn, quality, extent: r.extent, osmFetchedAt: r.osmFetchedAt };
  },
});
