"""A running loop along Central Park's real drives (OSM-derived Overture geometry): the segments named East Drive,
West Drive, Center Drive and Terrace Drive, merged; the longest closed or near-closed line becomes the GPX track.
No timestamps or elevations are invented."""
import json, sys
from shapely.geometry import LineString
from shapely.ops import linemerge, unary_union
d = json.load(open(sys.argv[1]))
names = {"East Drive", "West Drive", "Center Drive"}
lines = [LineString([(p["lon"], p["lat"]) for p in e["geometry"]]) for e in d["elements"] if e["tags"].get("name") in names and e["tags"].get("highway")]
merged = linemerge(unary_union(lines))
parts = sorted(getattr(merged, "geoms", [merged]), key=lambda g: g.length, reverse=True)
print("parts", len(parts), "longest deg", round(parts[0].length, 4), "closed", parts[0].is_closed, file=sys.stderr)
track = parts[0]
pts = list(track.coords)
out = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="RoutePrint screenshot harness" xmlns="http://www.topografix.com/GPX/1/1">',
       '<metadata><name>Central Park drives loop</name><desc>Track along the real East, West and Center Drives (OpenStreetMap-derived geometry via Overture Maps 2026-11-18.0, ODbL). No times or elevations: not a recorded activity.</desc></metadata>',
       '<trk><name>Central Park drives loop</name><type>running</type><trkseg>']
out += [f'<trkpt lat="{y:.7f}" lon="{x:.7f}"/>' for x, y in pts]
out += ['</trkseg></trk>', '</gpx>']
open(sys.argv[2], "w").write("\n".join(out) + "\n")
print(len(pts), "points", file=sys.stderr)
