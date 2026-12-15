// A live OpenStreetMap client for scripts (not the server): Node's fetch through the environment's proxy, with every
// response kept on disk in .feltkit/osm-replay (keyed by request), so a rerun never asks OSM twice and the screenshot
// harness can replay the same real responses offline. Run with NODE_USE_ENV_PROXY=1 (npm run evidence does).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OsmClient, type FetchLike } from "../../shared/osm/client.ts";

export const ROOT = new URL("../../", import.meta.url).pathname;
export const REPLAY = join(ROOT, ".feltkit/osm-replay");

export const replayKey = (url: string, body?: string) => createHash("sha256").update(`${url}\n${body ?? ""}`).digest("hex").slice(0, 32);

export interface Exchange {
  url: string;
  body?: string;
  status: number;
  fetchedAt: string;
  ms: number;
  bytes: number;
  text: string;
}

export const log: Array<Omit<Exchange, "text"> & { cached: boolean }> = [];

/** fetch that records into / replays from .feltkit/osm-replay. With REPLAY_ONLY=1 it never touches the network. */
export const recordingFetch: FetchLike = async (url, init) => {
  mkdirSync(REPLAY, { recursive: true });
  const file = join(REPLAY, `${replayKey(url, init?.body)}.json`);
  if (existsSync(file)) {
    const ex = JSON.parse(readFileSync(file, "utf8")) as Exchange;
    log.push({ url: ex.url, ...(ex.body ? { body: ex.body } : {}), status: ex.status, fetchedAt: ex.fetchedAt, ms: ex.ms, bytes: ex.bytes, cached: true });
    return new Response(ex.text, { status: ex.status, headers: { "content-type": "application/json" } });
  }
  if (process.env.REPLAY_ONLY === "1") return new Response("{}", { status: 504 });
  const t0 = performance.now();
  const res = await fetch(url, { method: init?.method ?? "GET", headers: init?.headers, body: init?.body, signal: AbortSignal.timeout(init?.timeoutMs ?? 180_000) });
  const text = await res.text();
  const ex: Exchange = { url, ...(init?.body ? { body: init.body } : {}), status: res.status, fetchedAt: new Date().toISOString(), ms: Math.round(performance.now() - t0), bytes: Buffer.byteLength(text), text };
  if (res.ok) writeFileSync(file, JSON.stringify(ex));
  log.push({ url, ...(init?.body ? { body: init.body } : {}), status: res.status, fetchedAt: ex.fetchedAt, ms: ex.ms, bytes: ex.bytes, cached: false });
  return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
};

export const osm = new OsmClient(recordingFetch);

/** Find a recorded exchange by URL prefix / body (for the screenshot harness's replay server). */
export function replayed(url: string, body?: string): Exchange | null {
  const file = join(REPLAY, `${replayKey(url, body)}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Exchange) : null;
}
