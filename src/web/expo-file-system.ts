// `expo-file-system` in the web build: the surface native/ uses (File, Directory, Paths), kept in IndexedDB. Files are
// mirrored in memory so the synchronous reads work; loadFiles() fills the mirror before the app starts.
const files = new Map<string, Uint8Array>();
const dirs = new Set<string>(["/doc", "/cache"]);
const urls = new Map<string, string>();
const enc = new TextEncoder();
const dec = new TextDecoder();
let db: IDBDatabase | null = null;

const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => fail(r.error))));
const persisted = (path: string) => path.startsWith("/doc/");

export async function loadFiles(): Promise<void> {
  try {
    const open = indexedDB.open("routeprint", 1);
    open.onupgradeneeded = () => void open.result.createObjectStore("files");
    db = await done(open);
    const store = db.transaction("files").objectStore("files");
    const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
    keys.forEach((k, i) => {
      const path = String(k);
      files.set(path, values[i] as Uint8Array);
      dirs.add(path.slice(0, path.lastIndexOf("/")));
    });
  } catch (e) {
    console.warn("RoutePrint: browser storage is unavailable; artwork will not survive a reload.", e);
  }
}

function change(work: (s: IDBObjectStore) => void): Promise<void> {
  if (!db) return Promise.resolve();
  const tx = db.transaction("files", "readwrite");
  work(tx.objectStore("files"));
  return new Promise((ok, fail) => ((tx.oncomplete = () => ok()), (tx.onerror = tx.onabort = () => fail(tx.error))));
}
function forget(path: string) {
  const u = urls.get(path);
  if (u) URL.revokeObjectURL(u);
  urls.delete(path);
}
const join = (parent: Directory | string, name: string) => `${typeof parent === "string" ? parent : parent.path}/${name}`.replace(/\/+/g, "/");

/** For expo-sharing and expo-document-picker on the web. */
export const names = new Map<string, string>();
export function putCache(path: string, bytes: Uint8Array) {
  files.set(path, bytes);
  forget(path);
}

export class Directory {
  path: string;
  constructor(parent: Directory | string, name?: string) {
    this.path = name ? join(parent, name) : typeof parent === "string" ? parent : parent.path;
  }
  get exists() {
    return dirs.has(this.path);
  }
  create() {
    dirs.add(this.path);
  }
  list(): Array<File | Directory> {
    return [...files.keys()].filter((p) => p.startsWith(this.path + "/") && !p.slice(this.path.length + 1).includes("/")).map((p) => new File(p));
  }
}

export class File {
  path: string;
  constructor(parent: Directory | string, name?: string) {
    this.path = name ? join(parent, name) : typeof parent === "string" ? parent : parent.path;
  }
  get name() {
    return this.path.split("/").pop()!;
  }
  get exists() {
    return files.has(this.path);
  }
  get size() {
    return files.get(this.path)?.length ?? 0;
  }
  get uri() {
    let u = urls.get(this.path);
    if (!u) {
      u = URL.createObjectURL(new Blob([files.get(this.path) as BlobPart]));
      urls.set(this.path, u);
      names.set(u, this.name);
    }
    return u;
  }
  create() {
    files.set(this.path, new Uint8Array());
  }
  delete() {
    const path = this.path;
    files.delete(path);
    forget(path);
    if (persisted(path)) void change((s) => void s.delete(path));
  }
  textSync() {
    return dec.decode(files.get(this.path) ?? new Uint8Array());
  }
  async text() {
    return this.textSync();
  }
  async bytes() {
    return new Uint8Array(files.get(this.path) ?? new Uint8Array());
  }
  async write(content: string | Uint8Array, options?: { encoding?: string }) {
    const bytes = typeof content !== "string" ? content : options?.encoding === "base64" ? Uint8Array.from(atob(content), (c) => c.charCodeAt(0)) : enc.encode(content);
    const path = this.path;
    files.set(path, bytes);
    forget(path);
    if (persisted(path)) await change((s) => void s.put(bytes, path));
  }
  async move(target: File) {
    const from = this.path;
    const bytes = files.get(from)!;
    files.delete(from);
    files.set(target.path, bytes);
    forget(from);
    forget(target.path);
    this.path = target.path;
    if (persisted(from) || persisted(target.path))
      await change((s) => {
        s.delete(from);
        if (persisted(target.path)) s.put(bytes, target.path);
      });
  }
}

export const Paths = { document: new Directory("/doc"), cache: new Directory("/cache") };
