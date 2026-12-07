#!/usr/bin/env python3
"""Bandingkan public/data hasil bangun ulang dengan versi yang di-commit (git HEAD).

Berkas non-geometri wilayah harus identik. Geometri batas kabupaten/kecamatan dibentuk dengan
buffer untuk menutup celah antar-desa, dan hasilnya bisa bergeser di desimal terakhir antarversi
GEOS/PROJ; untuk itu dicek dengan toleransi: atribut sama, beda luas < 0,1%, jarak Hausdorff < 20 m.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[1]
TOLERAN = {"public/data/wilayah/kecamatan.geojson", "public/data/wilayah/kabupaten.geojson"}


def di_head(path: str) -> str:
    return subprocess.run(["git", "show", f"HEAD:{path}"], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def main() -> int:
    berubah = subprocess.run(["git", "diff", "--name-only", "--", "public/data", "data/QA.md"],
                             cwd=ROOT, check=True, capture_output=True, text=True).stdout.split()
    gagal = []
    for path in berubah:
        if path not in TOLERAN:
            gagal.append(f"{path}: berbeda dari yang di-commit")
            continue
        lama = json.loads(di_head(path))["features"]
        baru = json.loads((ROOT / path).read_text())["features"]
        if [f["properties"] for f in lama] != [f["properties"] for f in baru]:
            gagal.append(f"{path}: atribut berbeda")
            continue
        for a, b in zip(lama, baru):
            ga, gb = shape(a["geometry"]), shape(b["geometry"])
            beda_luas = abs(ga.area - gb.area) / ga.area
            hausdorff_m = ga.hausdorff_distance(gb) * 111_000
            if beda_luas > 0.001 or hausdorff_m > 20:
                gagal.append(f"{path} {a['properties']}: beda luas {beda_luas:.4%}, Hausdorff {hausdorff_m:.0f} m")
        print(f"{path}: beda kecil dalam toleransi" if not gagal else "", end="\n" if not gagal else "")
    for g in gagal:
        print("GAGAL", g)
    return 1 if gagal else 0


if __name__ == "__main__":
    sys.exit(main())
