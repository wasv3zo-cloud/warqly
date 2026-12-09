"""Packs desktop/src + package.json into app.asar (no Node tooling needed).
Usage: python pack_asar.py <folder with src/ and package.json> <out app.asar>"""
import json, os, struct, sys

root, dest = sys.argv[1], sys.argv[2]
blobs, off = [], 0


def node(d):
    global off
    files = {}
    for n in sorted(os.listdir(d)):
        p = os.path.join(d, n)
        if os.path.isdir(p):
            files[n] = node(p)
        else:
            b = open(p, "rb").read()
            files[n] = {"size": len(b), "offset": str(off)}
            off += len(b)
            blobs.append(b)
    return {"files": files}


hj = json.dumps(node(root), separators=(",", ":"), ensure_ascii=False).encode()
hb = hj + b"\0" * ((4 - len(hj) % 4) % 4)  # Chromium pickle header, 4-byte aligned
with open(dest, "wb") as f:
    f.write(struct.pack("<IIII", 4, len(hb) + 8, len(hb) + 4, len(hj)) + hb + b"".join(blobs))
