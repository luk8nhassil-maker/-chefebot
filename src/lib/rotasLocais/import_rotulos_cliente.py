"""Generate static customer-map labels from the public OSM area export."""
import json
import math
import sys
import xml.etree.ElementTree as ET

osm, base_svg, output = sys.argv[1:]
root = ET.parse(osm).getroot()
def tags(el):
    return {t.attrib["k"]: t.attrib["v"] for t in el.findall("tag")}
def project(lat, lng):
    return [round(197 + (lng + 44.451) * 25700, 1), round(385 - (lat + 4.211) * 25700, 1)]

nodes = {n.attrib["id"]: project(float(n.attrib["lat"]), float(n.attrib["lon"])) for n in root.findall("node")}
result = []
for e in ET.parse(base_svg).getroot():
    if e.tag.endswith("}text") and e.get("class") == "district" and e.text:
        result.append([e.text, float(e.get("x")), float(e.get("y")), 0])
for w in root.findall("way"):
    t = tags(w)
    name = t.get("name") or (t.get("ref", "").replace(";", " / ") if t.get("highway") in {"trunk", "primary"} else "")
    if not t.get("highway") or not name:
        continue
    refs = [nodes.get(n.attrib["ref"]) for n in w.findall("nd")]
    parts = [(a,b,math.dist(a,b)) for a,b in zip(refs,refs[1:]) if a is not None and b is not None and a != b]
    length = sum(p[2] for p in parts)
    if not length:
        continue
    count = max(1, math.ceil(length / 85))
    for i in range(count):
        remaining = length * (i + .5) / count
        for a,b,d in parts:
            if remaining <= d:
                p = [round(a[j] + (b[j] - a[j]) * remaining / d, 1) for j in (0,1)]
                result.append([name,*p,1 if t.get("highway") in {"trunk","primary","secondary"} else 2])
                break
            remaining -= d

# Only public, individually mapped numbers. A mapped building number is placed
# inside the rough footprint centre, not used as delivery/geocoding evidence.
for e in [*root.findall("node"),*root.findall("way")]:
    t = tags(e)
    number = t.get("addr:housenumber")
    if not number or not t.get("addr:street"):
        continue
    if e.tag == "node":
        p = nodes[e.attrib["id"]]
    else:
        all_refs = [n.attrib["ref"] for n in e.findall("nd")]
        if len(all_refs) < 4 or all_refs[0] != all_refs[-1] or any(n not in nodes for n in all_refs):
            continue
        refs = [nodes[n] for n in all_refs[:-1]]
        p = [round(sum(q[j] for q in refs) / len(refs), 1) for j in (0,1)]
    result.append([number,*p,3])
with open(output,"w",encoding="utf-8") as f:
    json.dump(sorted(result,key=lambda r:(r[3],r[0],r[1],r[2])),f,ensure_ascii=False,separators=(",",":"))
    f.write("\n")
