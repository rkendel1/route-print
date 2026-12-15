/// <reference types="node" />
/**
 * Scene → PNG, streamed: the rasteriser hands over strips, each row is filtered (the libpng "minimum sum of absolute
 * differences" heuristic over None/Sub/Up/Paeth) and deflated as it comes, and IDAT chunks are cut at fixed sizes. Only
 * the current strip, the previous row and zlib's window are in memory; the PNG goes to `out` as it is produced (or is
 * collected when no `out` is given). Same scene → same bytes (fixed zlib level, strategy and chunking).
 *
 * The PNG carries a pHYs chunk with the print's pixels per metre, so image software shows the physical size.
 */
import { Buffer } from "node:buffer";
import { createDeflate, crc32 } from "node:zlib";
import type { Writable } from "node:stream";
import type { Scene } from "../../shared/geo/scene.js";
import { rasterStrips } from "./raster.js";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IDAT_SIZE = 1 << 16;

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Filter one RGB row against the previous one; returns [filter type, filtered bytes]. */
function filterRow(row: Uint8Array, prev: Uint8Array | null, out: Uint8Array[]): Uint8Array {
  const n = row.length;
  let best: Uint8Array | null = null;
  let bestSum = Infinity;
  for (let type = 0; type <= 4; type++) {
    if (type === 2 && !prev) continue;
    const f = out[type]!;
    f[0] = type;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const x = row[i]!;
      const a = i >= 3 ? row[i - 3]! : 0;
      const b = prev ? prev[i]! : 0;
      const c = prev && i >= 3 ? prev[i - 3]! : 0;
      const v = type === 0 ? x : type === 1 ? x - a : type === 2 ? x - b : type === 3 ? x - ((a + b) >> 1) : x - paeth(a, b, c);
      const byte = v & 255;
      f[i + 1] = byte;
      sum += byte < 128 ? byte : 256 - byte;
      if (sum >= bestSum) break;
    }
    if (sum < bestSum) {
      bestSum = sum;
      best = f;
    }
  }
  return best!;
}

export interface PngResult {
  bytes: number;
  /** Set when no `out` stream was given. */
  buffer?: Buffer;
  width: number;
  height: number;
  ms: number;
}

/** Rasterise and encode. `ppi` goes into the pHYs chunk. */
export async function renderPng(scene: Scene, opts: { ppi?: number; out?: Writable; stripRows?: number } = {}): Promise<PngResult> {
  const t0 = performance.now();
  const W = scene.width, H = scene.height;
  const parts: Buffer[] = [];
  let written = 0;
  const write = async (b: Buffer) => {
    written += b.length;
    if (!opts.out) return void parts.push(b);
    if (!opts.out.write(b)) await new Promise<void>((r) => opts.out!.once("drain", () => r()));
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  await write(SIGNATURE);
  await write(chunk("IHDR", ihdr));
  if (opts.ppi) {
    const phys = Buffer.alloc(9);
    const ppm = Math.round(opts.ppi / 0.0254);
    phys.writeUInt32BE(ppm, 0);
    phys.writeUInt32BE(ppm, 4);
    phys[8] = 1;
    await write(chunk("pHYs", phys));
  }
  const deflate = createDeflate({ level: 6, memLevel: 8, strategy: 0, chunkSize: IDAT_SIZE });
  let pending: Buffer[] = [];
  let pendingLen = 0;
  const ready: Buffer[] = [];
  const cut = (final: boolean) => {
    if (!pendingLen) return;
    let all = Buffer.concat(pending, pendingLen);
    while (all.length >= IDAT_SIZE) {
      ready.push(chunk("IDAT", all.subarray(0, IDAT_SIZE)));
      all = all.subarray(IDAT_SIZE);
    }
    if (final && all.length) ready.push(chunk("IDAT", all)), (all = Buffer.alloc(0));
    pending = all.length ? [Buffer.from(all)] : [];
    pendingLen = all.length;
  };
  deflate.on("data", (d: Buffer) => {
    pending.push(d);
    pendingLen += d.length;
    if (pendingLen >= IDAT_SIZE) cut(false);
  });
  const ended = new Promise<void>((resolve, reject) => {
    deflate.on("end", resolve);
    deflate.on("error", reject);
  });
  const flushReady = async () => {
    while (ready.length) await write(ready.shift()!);
  };
  const rowBytes = W * 3;
  const scratch = Array.from({ length: 5 }, () => new Uint8Array(rowBytes + 1));
  let prev: Uint8Array | null = null;
  const prevCopy = new Uint8Array(rowBytes);
  for (const { rgb, rows } of rasterStrips(scene, opts.stripRows)) {
    const block = Buffer.alloc(rows * (rowBytes + 1));
    for (let r = 0; r < rows; r++) {
      const row = rgb.subarray(r * rowBytes, (r + 1) * rowBytes);
      block.set(filterRow(row, prev, scratch), r * (rowBytes + 1));
      prevCopy.set(row);
      prev = prevCopy;
    }
    // Wait for zlib to take the strip before drawing the next one: at most one strip is queued.
    await new Promise<void>((resolve, reject) => deflate.write(block, (e?: Error | null) => (e ? reject(e) : resolve())));
    await flushReady();
  }
  deflate.end();
  await ended;
  cut(true);
  await flushReady();
  await write(chunk("IEND", Buffer.alloc(0)));
  return { bytes: written, ...(opts.out ? {} : { buffer: Buffer.concat(parts) }), width: W, height: H, ms: Math.round(performance.now() - t0) };
}
