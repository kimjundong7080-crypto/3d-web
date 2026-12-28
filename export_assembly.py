"""Export FreeCAD AssemblyExample to web-ready STL parts + joint constraints JSON.

Usage (FreeCAD python):
  "C:/Program Files/FreeCAD 26.3/bin/python.exe" export_assembly.py
"""
import FreeCAD
import json
import os

SRC = r"C:\Program Files\FreeCAD 26.3\data\examples\AssemblyExample.FCStd"
OUT = r"C:\temp\assembly_web"

PARTS = [
    "BasePin", "Base", "Boom", "Stick", "Bucket",
    "BucketLink1", "BucketLink2",
    "BoomCylinderOuter", "BoomCylinderInner",
    "StickCylinderOuter", "StickCylinderInner",
    "BucketCylinderOuter", "BucketCylinderInner",
]
COLORS = [
    0x8fb4cf, 0x7db0d4, 0xe09f7d, 0x9bc78a, 0xc9a8e0,
    0xe6c97a, 0xd9b26a, 0x7dc4c4, 0x6fb3b3,
    0xb7c77a, 0xa9bd6e, 0xe39a9a, 0xd98c8c,
]


def main():
    os.makedirs(OUT, exist_ok=True)
    doc = FreeCAD.openDocument(SRC)
    objs = {o.Name: o for o in doc.Objects}

    parts_json = []
    mn = [1e18] * 3
    mx = [-1e18] * 3
    for i, name in enumerate(PARTS):
        o = objs.get(name)
        if o is None or not hasattr(o, "Shape") or o.Shape.isNull():
            print("MISSING", name)
            continue
        shp = o.Shape  # already in solved (constrained) assembly coordinates
        bb = shp.BoundBox
        center = [round((bb.XMin + bb.XMax) / 2, 3), round((bb.YMin + bb.YMax) / 2, 3), round((bb.ZMin + bb.ZMax) / 2, 3)]
        size = [round(bb.XLength, 3), round(bb.YLength, 3), round(bb.ZLength, 3)]
        fn = os.path.join(OUT, name + ".stl")
        shp.exportStl(fn)
        parts_json.append({
            "name": name,
            "file": name + ".stl",
            "center": center,
            "size": size,
            "color": COLORS[i % len(COLORS)],
        })
        for k in range(3):
            mn[k] = min(mn[k], center[k] - size[k] / 2)
            mx[k] = max(mx[k], center[k] + size[k] / 2)
        print("OK", name, size, os.path.getsize(fn))

    joints_json = []
    grounded = None
    for o in doc.Objects:
        if type(o).__name__ != "FeaturePython":
            continue
        jt = getattr(o, "JointType", "")
        if not jt:
            # GroundedJoint has ObjectToGround
            g = getattr(o, "ObjectToGround", None)
            if g is not None:
                grounded = g.Name
                joints_json.append({"name": o.Name, "type": "Grounded", "part1": g.Name, "part2": None})
            continue
        r1 = getattr(o, "Reference1", None)
        r2 = getattr(o, "Reference2", None)
        p1 = getattr(r1[0], "Name", None) if r1 else None
        p2 = getattr(r2[0], "Name", None) if r2 else None
        joints_json.append({
            "name": o.Name,
            "type": jt,
            "part1": p1,
            "part2": p2,
            "suppressed": bool(getattr(o, "Suppressed", False)),
        })

    center = [round((mn[k] + mx[k]) / 2, 3) for k in range(3)]
    data = {
        "units": "mm",
        "source": "FreeCAD AssemblyExample.FCStd (original joints solved)",
        "center": center,
        "parts": parts_json,
        "joints": joints_json,
        "grounded": grounded,
    }
    with open(os.path.join(OUT, "assembly.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print("joints:", len(joints_json), "grounded:", grounded)
    FreeCAD.closeDocument(doc.Name)


if __name__ == "__main__":
    main()
