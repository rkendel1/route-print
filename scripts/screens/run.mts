// Screenshots of the REAL native screens (native/App.tsx, rendered with react-native-web in Chromium at an iPhone's size)
// against RoutePrint's REAL FeltKit server (a development instance of feltkit/), whose OpenStreetMap requests go to a
// local replay of REAL Nominatim and Overpass responses recorded by `npm run evidence` (scripts/screens/replay-osm.mts).
// The web host is only for screenshots: the app's target is iOS/Android (`npx feltkit build ios`).
//
// Run: npm run screenshots   Writes docs/screenshots/*.png and docs/screenshots/screens.json.
// Needs the generated native project (`npx feltkit build ios`) and the replay data (`npm run evidence`); installs
// react-native-web into .feltkit/screens on first run. Uses the container's preinstalled Playwright.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { startDev } from "@feltdb/feltkit/server";
import { bundle } from "./bundle.mts";
import { startReplay } from "./replay-osm.mts";

// The container's preinstalled Playwright (require()-able from anywhere); not a dependency of this project, so typed here.
interface Locator { all(): Promise<Locator[]>; boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>; first(): Locator; locator(s: string): Locator; click(): Promise<void>; fill(v: string): Promise<void>; count(): Promise<number>; waitFor(o: { state?: string; timeout?: number }): Promise<void> }
interface Page {
  on(e: "pageerror", f: (e: Error) => void): void;
  on(e: "dialog", f: (d: { message(): string; dismiss(): Promise<void> }) => void): void;
  goto(u: string): Promise<unknown>;
  waitForFunction(f: () => boolean, a: undefined, o: { timeout: number }): Promise<unknown>;
  screenshot(o: { path: string }): Promise<unknown>;
  getByText(t: string | RegExp, o?: { exact?: boolean }): Locator;
  getByRole(r: string, o: { name: string; exact?: boolean }): Locator;
  getByPlaceholder(t: string): Locator;
  mouse: { wheel(x: number, y: number): Promise<void>; click(x: number, y: number): Promise<void> };
}
const { chromium } = createRequire(import.meta.url)("playwright") as {
  chromium: { launch(): Promise<{ newContext(o: object): Promise<{ newPage(): Promise<Page> }>; close(): Promise<void> }> };
};
const ROOT = new URL("../../", import.meta.url).pathname;
const WORK = join(ROOT, ".feltkit/screens");
const OUT = join(ROOT, "docs/screenshots");
const DEV_PORT = Number(process.env.PORT ?? 4288);
const HARNESS_PORT = DEV_PORT + 2;
const PLACE = process.env.PLACE ?? "Le Marais, Paris";
const GPX = process.env.GPX ?? "docs/evidence/gpx/central-park-loop.gpx";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

if (!existsSync(join(ROOT, ".feltkit/native/node_modules"))) throw new Error("No generated native project: run `npx feltkit build ios` first.");
if (!existsSync(join(WORK, "node_modules/react-native-web"))) {
  mkdirSync(WORK, { recursive: true });
  writeFileSync(join(WORK, "package.json"), '{"name":"route-print-screens","private":true}\n');
  execSync("npm install --no-audit --no-fund --legacy-peer-deps react-native-web@0.21 react-dom@19.3.0", { cwd: WORK, stdio: "inherit" });
}
await bundle(join(WORK, "app.js"));

const files = [{ path: "/cache/picked.gpx", text: readFileSync(resolve(ROOT, GPX), "utf8") }];

// ---------------------------------------------------------------- OSM replay and the real server
const osm = await startReplay();
Object.assign(process.env, { ROUTEPRINT_NOMINATIM_URL: osm.url, ROUTEPRINT_OVERPASS_URL: `${osm.url}/interpreter` });
rmSync(join(ROOT, ".feltkit/development"), { recursive: true, force: true });
const dev = await startDev({ projectDir: ROOT, port: DEV_PORT, logger: { info() {}, warn() {}, error: (...a: unknown[]) => console.error(...a), debug() {} } as never });
const BASE = `http://localhost:${DEV_PORT}`;
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(`${BASE}/`)).ok) break;
  } catch {}
  await sleep(300);
}

const HTML = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RoutePrint (native screens, browser harness)</title>
<style>html,body,#root{height:100%;margin:0}body{background:#f4f1ea;font-family:-apple-system,system-ui,sans-serif}#root{display:flex}</style></head>
<body><div id="root"></div><script type="module" src="/app.js"></script></body></html>`;
const harness = createServer(async (req, res) => {
  const url = new URL(req.url!, `http://localhost:${HARNESS_PORT}`);
  if (url.pathname === "/") return res.writeHead(200, { "content-type": "text/html" }).end(HTML);
  if (url.pathname === "/app.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(await readFile(join(WORK, "app.js")));
  if (url.pathname === "/fixture/files.json") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(files));
  const upstream = await fetch(`${BASE}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: req.method === "GET" || req.method === "HEAD" ? undefined : (req as unknown as BodyInit), duplex: "half" } as RequestInit);
  res.writeHead(upstream.status, Object.fromEntries([...upstream.headers].filter(([k]) => !["content-encoding", "content-length", "transfer-encoding"].includes(k))));
  if (!upstream.body) return res.end();
  for await (const chunk of upstream.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
  res.end();
});
await new Promise<void>((r) => harness.listen(HARNESS_PORT, "127.0.0.1", r));

// ---------------------------------------------------------------- the screens
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const app = await context.newPage();
const errors: string[] = [];
const steps: Array<{ file: string; caption: string }> = [];
app.on("pageerror", (e) => errors.push(e.message));
app.on("dialog", (d) => (errors.push(`dialog: ${d.message()}`), void d.dismiss()));

async function shot(name: string, caption: string) {
  await sleep(500);
  const file = `${String(steps.length + 1).padStart(2, "0")}-${name}.png`;
  await app.screenshot({ path: join(OUT, file) });
  steps.push({ file, caption });
  console.log(`${file}  ${caption}`);
}
const tap = async (name: string | RegExp) => {
  await app.getByText(name, { exact: typeof name === "string" }).locator("visible=true").first().click();
  await sleep(400);
};
// Pushed screens stay mounted beside the visible one (as in a native stack), so pick the control that is on screen.
const onScreen = async (role: "tab" | "button", name: string) => {
  for (const el of await app.getByRole(role, { name, exact: true }).all()) {
    const box = await el.boundingBox();
    if (box && box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y < 844) return box;
  }
  return null;
};
const press = async (role: "tab" | "button", name: string) => {
  const box = await onScreen(role, name);
  if (!box) throw new Error(`${role} “${name}” is not on screen`);
  await app.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await sleep(500);
};
const waitText = (text: string | RegExp, timeout = 30_000) => app.getByText(text).locator("visible=true").first().waitFor({ timeout });
const mapLoaded = async () => {
  await sleep(600);
  await app.getByText("Loading OpenStreetMap data…").locator("visible=true").first().waitFor({ state: "detached", timeout: 60_000 }).catch(() => {});
  await sleep(800);
};
const back = async (times = 1) => {
  for (let i = 0; i < times; i++) await press("button", "Back");
};

let failure: string | null = null;
try {
  await app.goto(`http://localhost:${HARNESS_PORT}/?picked=${GPX.split("/").pop()}`);
  await app.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true, undefined, { timeout: 30_000 });
  await sleep(800);
  await shot("create", "Create: Places or Journeys");

  await tap("Places");
  await app.getByPlaceholder("e.g. Le Marais, Paris").fill(PLACE);
  await press("button", "Search");
  await waitText(/OSM (relation|way|node) \d+/);
  await shot("place-results", `Place search (Nominatim): “${PLACE}”, with OSM ids`);

  await app.getByText(/OSM (relation|way|node) \d+/).first().click();
  await mapLoaded();
  await shot("adjust", "Choose the area: the engine's own vector map of OSM data (pan, pinch, +/−, nudge)");

  await tap("Next: style");
  await mapLoaded();
  await shot("style", "Style, size and orientation, with the live poster preview");
  await tap("Classic");
  await mapLoaded();
  await app.mouse.wheel(0, 500);
  await shot("style-classic", "Classic style; print sizes from the catalogue");

  await tap("Next: text");
  await shot("text", "Words on the print: title, subtitle, coordinates, date, dedication");

  await press("button", "Preview");
  await mapLoaded();
  await shot("preview", "Preview: the print as rendered by the shared engine, with OSM attribution on it");
  await app.mouse.wheel(0, 700);
  await shot("preview-quality", "Print quality check for the chosen size, source data and actions");
  await tap("Save");
  await tap("Order a print");
  await waitText("Order a print");
  await shot("order", "Order a print: the integration point for the commerce layer (no checkout here)");

  for (let i = 0; i < 8 && (await onScreen("button", "Back")); i++) await back();
  await press("tab", "My Artwork");
  await shot("my-artwork", "My Artwork: saved on the phone, reopen, duplicate, delete, export");
  await press("tab", "Orders");
  await shot("orders", "Orders tab: the shell the commerce layer fills");
  await press("tab", "Create");
  await tap("Journeys");
  await shot("journey-start", "Journeys: import a GPX file (document picker) or draw a route");
  await press("button", "Import GPX");
  await waitText("Facts from your data");
  await mapLoaded();
  await sleep(1500);
  await shot("journey-stats", "Imported GPX: distance, duration, elevation (only if the file has it), start/end names");
  await app.mouse.wheel(0, 700);
  await shot("journey-details", "Journey title, activity and units");
  await tap("Next: style");
  await mapLoaded();
  await tap("Next: text");
  await press("button", "Preview");
  await mapLoaded();
  await shot("journey-preview", "Journey preview: the route over its real map, with stats from the file");

  for (let i = 0; i < 8 && (await onScreen("button", "Back")); i++) await back();
  await press("tab", "Settings");
  await shot("settings", "Settings: units, data and licences");
  await tap("Map data, attribution and licences");
  await shot("attribution", "Data and licences: OpenStreetMap attribution, ODbL, what is not included");
} catch (e) {
  failure = e instanceof Error ? e.message : String(e);
  await app.screenshot({ path: join(OUT, "failure.png") }).catch(() => {});
} finally {
  writeFileSync(join(OUT, "screens.json"), JSON.stringify({ at: new Date().toISOString(), ok: !failure, failure, place: PLACE, gpx: GPX, steps, errors, osmReplay: { served: osm.served, misses: osm.misses } }, null, 2) + "\n");
  console.log(errors.length ? `errors: ${errors.join(" | ")}` : "no page errors");
  console.log(`osm replay: ${osm.served.length} served, misses: ${osm.misses.join("; ") || "none"}`);
  if (failure) console.log(`FAILED: ${failure}`);
  await browser.close();
  harness.close();
  osm.close();
  await dev.close();
  process.exit(failure ? 1 : 0);
}
