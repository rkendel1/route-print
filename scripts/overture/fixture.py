"""Writes tests/fixtures/overture/*.parquet: a few rows in Overture's schema (the columns RoutePrint reads), with
geometry as plain WKB, for the server test of the Overture path (tests/overture.test.ts). Synthetic test data around
40.0,-74.0 ("Testville"), not real geography. Run: python3 scripts/overture/fixture.py"""
import pyarrow as pa, pyarrow.parquet as pq
from shapely.geometry import LineString, Polygon, MultiPolygon

OUT = "tests/fixtures/overture"
names = pa.struct([("primary", pa.string())])
source = pa.struct([("property", pa.string()), ("dataset", pa.string()), ("record_id", pa.string())])
flag = pa.struct([("values", pa.list_(pa.string())), ("between", pa.list_(pa.float64()))])
bbox = pa.struct([("xmin", pa.float32()), ("xmax", pa.float32()), ("ymin", pa.float32()), ("ymax", pa.float32())])

def bb(g):
    x0, y0, x1, y1 = g.bounds
    return {"xmin": x0, "xmax": x1, "ymin": y0, "ymax": y1}

def write(name, rows, extra):
    cols = {"id": pa.string(), "geometry": pa.binary(), "subtype": pa.string(), "class": pa.string(), "names": names, "sources": pa.list_(source), **extra, "bbox": bbox}
    data = {k: [r.get(k) for r in rows] for k in cols}
    data["geometry"] = [r["geometry"].wkb for r in rows]
    data["bbox"] = [bb(r["geometry"]) for r in rows]
    pq.write_table(pa.table(data, schema=pa.schema(cols)), f"{OUT}/{name}.parquet", compression="zstd")

osm = lambda ref, prop="": [{"property": prop, "dataset": "OpenStreetMap", "record_id": f"{ref}@1"}]
write("segment", [
    {"id": "s1", "geometry": LineString([(-74.009, 40.0), (-73.991, 40.0)]), "subtype": "road", "class": "primary", "names": {"primary": "Main Street"}, "sources": osm("w11")},
    {"id": "s2", "geometry": LineString([(-74.0, 39.991), (-74.0, 40.009)]), "subtype": "road", "class": "residential", "names": {"primary": "Elm Street"}, "sources": osm("w12")},
    {"id": "s3", "geometry": LineString([(-74.005, 39.995), (-74.004, 39.996)]), "subtype": "road", "class": "footway", "names": None, "sources": osm("w13")},
    {"id": "s4", "geometry": LineString([(-74.009, 40.005), (-73.991, 40.005)]), "subtype": "rail", "class": "standard_gauge", "names": None, "sources": osm("w14"), "rail_flags": [{"values": ["is_tunnel"], "between": None}]},
    {"id": "s5", "geometry": LineString([(-74.009, 40.006), (-73.991, 40.006)]), "subtype": "rail", "class": "standard_gauge", "names": None, "sources": osm("w15")},
], {"rail_flags": pa.list_(flag)})
lake = Polygon([(-74.008, 39.992), (-74.004, 39.992), (-74.004, 39.996), (-74.008, 39.996)], [[(-74.007, 39.993), (-74.005, 39.993), (-74.005, 39.995), (-74.007, 39.995)]])
write("water", [
    {"id": "w1", "geometry": lake, "subtype": "lake", "class": "lake", "names": {"primary": "Test Lake"}, "sources": osm("w21")},
    {"id": "w2", "geometry": Polygon([(-74.02, 40.008), (-73.98, 40.008), (-73.98, 40.02), (-74.02, 40.02)]), "subtype": "ocean", "class": "ocean", "names": None, "sources": None},
    {"id": "w3", "geometry": Polygon([(-74.02, 40.0), (-73.98, 40.0), (-73.98, 40.02), (-74.02, 40.02)]), "subtype": "physical", "class": "bay", "names": {"primary": "Test Bay"}, "sources": osm("r22")},
    {"id": "w4", "geometry": Polygon([(-74.003, 39.992), (-74.002, 39.992), (-74.002, 39.993), (-74.003, 39.993)]), "subtype": "human_made", "class": "swimming_pool", "names": None, "sources": osm("w23")},
], {})
write("land_use", [
    {"id": "l1", "geometry": MultiPolygon([Polygon([(-73.998, 39.992), (-73.994, 39.992), (-73.994, 39.996), (-73.998, 39.996)]), Polygon([(-73.993, 39.992), (-73.992, 39.992), (-73.992, 39.993), (-73.993, 39.993)])]), "subtype": "park", "class": "park", "names": {"primary": "Test Park"}, "sources": osm("r31")},
    {"id": "l2", "geometry": Polygon([(-73.998, 40.001), (-73.997, 40.001), (-73.997, 40.002), (-73.998, 40.002)]), "subtype": "residential", "class": "residential", "names": None, "sources": osm("w32")},
], {})
write("land", [
    {"id": "g1", "geometry": Polygon([(-73.996, 40.002), (-73.992, 40.002), (-73.992, 40.004), (-73.996, 40.004)]), "subtype": "forest", "class": "forest", "names": None, "sources": osm("w41")},
], {})
print("written")
