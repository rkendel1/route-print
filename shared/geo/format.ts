/** Locale-independent formatting for figures printed on the artwork (no Intl: identical on every machine). */
export type Units = "km" | "mi";

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** 40.7831° N · 73.9712° W */
export function formatCoordinates(lat: number, lon: number, decimals = 4): string {
  return `${Math.abs(lat).toFixed(decimals)}° ${lat >= 0 ? "N" : "S"} · ${Math.abs(lon).toFixed(decimals)}° ${lon >= 0 ? "E" : "W"}`;
}

/** 40°47′59″N 73°58′16″W */
export function formatDms(lat: number, lon: number): string {
  const dms = (v: number) => {
    const a = Math.abs(v);
    let d = Math.floor(a);
    let m = Math.floor((a - d) * 60);
    let s = Math.round(((a - d) * 60 - m) * 60);
    if (s === 60) (s = 0), m++;
    if (m === 60) (m = 0), d++;
    return `${d}°${pad(m)}′${pad(s)}″`;
  };
  return `${dms(lat)}${lat >= 0 ? "N" : "S"} ${dms(lon)}${lon >= 0 ? "E" : "W"}`;
}

/** Thousands separated by a space (ISO 31-0), so no locale decides between "," and ".". */
const group = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, " ");

export function formatDistance(metres: number, units: Units): string {
  if (units === "mi") {
    const mi = metres / 1609.344;
    return `${mi < 10 ? mi.toFixed(2) : mi < 100 ? mi.toFixed(1) : group(mi.toFixed(0))} mi`;
  }
  const km = metres / 1000;
  return `${km < 10 ? km.toFixed(2) : km < 100 ? km.toFixed(1) : group(km.toFixed(0))} km`;
}

export function formatElevation(metres: number, units: Units): string {
  return units === "mi" ? `${group(Math.round(metres * 3.28084).toFixed(0))} ft` : `${group(Math.round(metres).toFixed(0))} m`;
}

export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "14 December 2026" from an ISO date or date-time (its UTC date). */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

/** 1:25 000 */
export function formatScale(denominator: number): string {
  const sig = denominator >= 1000 ? Math.round(denominator / 100) * 100 : Math.round(denominator);
  return `1:${group(String(sig))}`;
}
