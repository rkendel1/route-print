/**
 * Saved compositions on the server, for people with an account (the app also keeps them on the phone without one).
 * A composition is stored whole: its geographic source (query, OSM place id, GPX points, Overpass query and fetch
 * time) is what lets it be re-edited and re-rendered later.
 */
import { fail, s } from "@feltdb/feltkit";
import { app, compositions } from "./app.js";
import { invalidComposition, type Composition } from "../shared/geo/composition.js";

const MAX_DOC = 4 * 1024 * 1024;

export const save = app.mutation({
  access: "artwork.write",
  args: { doc: s.string({ maxLength: MAX_DOC }) },
  handler: async (ctx, { doc }) => {
    const owner = ctx.auth.requirePrincipal().id;
    let c: Composition;
    try {
      c = JSON.parse(doc) as Composition;
    } catch {
      return fail("INVALID_ARGUMENT", "The composition is not JSON.");
    }
    const bad = invalidComposition(c);
    if (bad) return fail("INVALID_ARGUMENT", `The composition is not valid: ${bad}.`);
    const existing = (await ctx.db.find(compositions, { owner, clientId: c.id }))[0];
    const fields = { title: c.text.title.slice(0, 200), mode: c.mode, doc, updatedAt: Date.now() };
    if (existing) {
      await ctx.db.patch(compositions, existing.id, fields);
      return { id: existing.id };
    }
    return { id: await ctx.db.insert(compositions, { owner, clientId: c.id, ...fields }) };
  },
});

export const list = app.query({
  access: "artwork.read",
  handler: async (ctx) => {
    const owner = ctx.auth.requirePrincipal().id;
    const rows = await ctx.db.find(compositions, { owner });
    return rows.sort((a, b) => b.updatedAt - a.updatedAt).map((r) => ({ id: r.id, clientId: r.clientId, title: r.title, mode: r.mode, updatedAt: r.updatedAt }));
  },
});

export const get = app.query({
  access: "artwork.read",
  args: { id: s.string() },
  handler: async (ctx, { id }) => {
    const owner = ctx.auth.requirePrincipal().id;
    const r = await ctx.db.get(compositions, id);
    if (!r || r.owner !== owner) return fail("NOT_FOUND", "There is no such artwork.");
    return { id: r.id, doc: r.doc, updatedAt: r.updatedAt };
  },
});

export const remove = app.mutation({
  access: "artwork.write",
  args: { id: s.string() },
  handler: async (ctx, { id }) => {
    const owner = ctx.auth.requirePrincipal().id;
    const r = await ctx.db.get(compositions, id);
    if (!r || r.owner !== owner) return fail("NOT_FOUND", "There is no such artwork.");
    await ctx.db.delete(compositions, id);
    return { ok: true };
  },
});
