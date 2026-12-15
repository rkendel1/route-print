"""Extract real OSM-derived geometry for a bounding box from Overture Maps (public S3, ODbL for OSM-derived themes)
and write it in Overpass JSON form ({"elements":[{"type":"way","id","tags","geometry"}]}), keeping OSM way ids from
Overture's `sources`. Usage: overture_extract.py <name> <south> <west> <north> <east> <outdir>"""
import io, json, sys, re, hashlib, concurrent.futures as cf
import requests, pyarrow.parquet as pq, shapely
from shapely import wkb
from shapely.geometry import box as sbox

BASE = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com"
REL = "release/2026-11-18.0"
S = requests.Session(); S.verify = "/root/.ccr/ca-bundle.crt"

class RangeFile(io.RawIOBase):
    def __init__(self, url):
        self.url, self.pos = url, 0
        self.size = int(S.head(url, timeout=60).headers["Content-Length"]); self.cache = {}
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos
    def read(self, n=-1):
        if n is None or n < 0: n = self.size - self.pos
        end = min(self.size, self.pos + n) - 1
        if end < self.pos: return b""
        r = S.get(self.url, headers={"Range": f"bytes={self.pos}-{end}"}, timeout=120); r.raise_for_status()
        self.pos += len(r.content); return r.content
    def readinto(self, b):
        d = self.read(len(b)); b[:len(d)] = d; return len(d)

def keys(prefix):
    out, token = [], None
    while True:
        u = f"{BASE}/?list-type=2&prefix={prefix}" + (f"&continuation-token={requests.utils.quote(token)}" if token else "")
        t = S.get(u, timeout=60).text
        out += re.findall(r"<Key>([^<]+\.parquet)</Key>", t)
        m = re.search(r"<NextContinuationToken>([^<]+)</NextContinuationToken>", t)
        if not m: return out
        token = m.group(1)

def stat(rg, md, name):
    for i in range(md.num_columns):
        c = rg.column(i)
        if c.path_in_schema == name and c.statistics is not None and c.statistics.has_min_max: return c.statistics.min, c.statistics.max
    return None

def rows(prefix, bb, cols):
    s, w, n, e = bb
    def one(key):
        f = pq.ParquetFile(RangeFile(f"{BASE}/{key}"))
        md = f.metadata; out = []
        for i in range(md.num_row_groups):
            rg = md.row_group(i)
            xmin, xmax, ymin, ymax = stat(rg, md, "bbox.xmin"), stat(rg, md, "bbox.xmax"), stat(rg, md, "bbox.ymin"), stat(rg, md, "bbox.ymax")
            if None in (xmin, xmax, ymin, ymax): continue
            if xmin[0] > e or xmax[1] < w or ymin[0] > n or ymax[1] < s: continue
            t = f.read_row_group(i, columns=cols + ["bbox"]).to_pylist()
            out += [r for r in t if not (r["bbox"]["xmin"] > e or r["bbox"]["xmax"] < w or r["bbox"]["ymin"] > n or r["bbox"]["ymax"] < s)]
        return out
    ks = keys(prefix); res = []
    with cf.ThreadPoolExecutor(16) as ex:
        for r in ex.map(one, ks): res += r
    return res

def osm_id(r):
    for src in r.get("sources") or []:
        m = re.match(r"^[wr](\d+)", src.get("record_id") or "")
        if m: return int(m.group(1))
    return int(hashlib.sha1(r["id"].encode()).hexdigest()[:12], 16)

def name(r): return ((r.get("names") or {}).get("primary")) or None

def ways(geom, clip):
    g = geom.intersection(clip) if not clip.contains(geom) else geom
    if g.is_empty: return []
    parts = getattr(g, "geoms", [g])
    out = []
    for p in parts:
        if p.geom_type == "Polygon": out.append(list(p.exterior.coords))
        elif p.geom_type == "LineString": out.append(list(p.coords))
        elif hasattr(p, "geoms"): out += ways(p, clip)
    return out

def main():
    nm, s, w, n, e, outdir = sys.argv[1], *map(float, sys.argv[2:6]), sys.argv[6]
    bb = (s, w, n, e); clip = sbox(w, s, e, n); els = []
    def add(r, tags, geom):
        for i, coords in enumerate(ways(geom, clip)):
            if len(coords) < 2: continue
            els.append({"type": "way", "id": osm_id(r) * 10 + i if i else osm_id(r), "tags": {k: v for k, v in tags.items() if v}, "geometry": [{"lat": round(y, 7), "lon": round(x, 7)} for x, y in coords]})
    # Roads and rail
    HW = {"motorway","trunk","primary","secondary","tertiary","residential","unclassified","living_street","pedestrian","service","footway","path","cycleway","track","steps","bridleway"}
    RAIL = {"standard_gauge": "rail", "light_rail": "light_rail", "tram": "tram", "narrow_gauge": "narrow_gauge"}
    for r in rows(f"{REL}/theme=transportation/type=segment/", bb, ["id", "geometry", "subtype", "class", "names", "sources", "road_flags", "rail_flags"]):
        geom = wkb.loads(r["geometry"]); flags = json.dumps(r.get("road_flags") or r.get("rail_flags") or [])
        tunnel = "yes" if "is_tunnel" in flags else None
        if r["subtype"] == "road" and r["class"] in HW: add(r, {"highway": r["class"], "name": name(r), "tunnel": tunnel}, geom)
        elif r["subtype"] == "rail" and r["class"] in RAIL: add(r, {"railway": RAIL[r["class"]], "name": name(r), "tunnel": tunnel}, geom)
    # Water
    for r in rows(f"{REL}/theme=base/type=water/", bb, ["id", "geometry", "subtype", "class", "names", "sources"]):
        geom = wkb.loads(r["geometry"]); line = geom.geom_type in ("LineString", "MultiLineString")
        if line and r["class"] in ("river", "canal", "stream"): add(r, {"waterway": r["class"], "name": name(r)}, geom)
        elif not line: add(r, {"natural": "water", "name": name(r)}, geom)
    # Parks and green space
    PARK = {"park", "garden", "golf_course", "nature_reserve", "pitch"}; GRASS = {"grass", "meadow", "recreation_ground", "cemetery", "village_green"}
    for r in rows(f"{REL}/theme=base/type=land_use/", bb, ["id", "geometry", "subtype", "class", "names", "sources"]):
        geom = wkb.loads(r["geometry"])
        if geom.geom_type not in ("Polygon", "MultiPolygon"): continue
        if r["class"] in PARK: add(r, {"leisure": r["class"], "name": name(r)}, geom)
        elif r["class"] in GRASS: add(r, {"landuse": r["class"], "name": name(r)}, geom)
    # Woods and beaches
    for r in rows(f"{REL}/theme=base/type=land/", bb, ["id", "geometry", "subtype", "class", "names", "sources"]):
        geom = wkb.loads(r["geometry"])
        if geom.geom_type in ("Polygon", "MultiPolygon") and r["class"] in ("wood", "forest", "beach", "sand"):
            add(r, {"natural": "wood" if r["class"] in ("wood", "forest") else r["class"], "name": name(r)}, geom)
    out = {"version": 0.6, "generator": f"Overture Maps {REL.split('/')[1]} (OSM-derived, ODbL), converted for RoutePrint's screenshot replay", "osm3s": {"timestamp_osm_base": "2026-11-18T00:00:00Z", "copyright": "The data included in this document is from www.openstreetmap.org. The data is made available under ODbL."}, "elements": els}
    json.dump(out, open(f"{outdir}/{nm}.json", "w"))
    from collections import Counter
    c = Counter(next((f"{k}={v}" for k, v in el["tags"].items() if k in ("highway","railway","waterway","natural","leisure","landuse")), "?") for el in els)
    print(nm, len(els), "ways", dict(c.most_common(12)))

main()
