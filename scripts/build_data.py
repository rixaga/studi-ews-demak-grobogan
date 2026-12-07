#!/usr/bin/env python3
"""Bangun data dasbor Studi EWS Demak & Grobogan dari berkas di data/sumber/.

Masukan
- data/sumber/calon_sirene.csv: calon titik sirene, disalin dari "list calon sirene grobogan demak.xlsx"
  (koordinat derajat desimal WGS84, kolom X = bujur, Y = lintang).
- data/sumber/wilayah_boundaries_kel_33.21.sql (Demak) dan _33.15.sql (Grobogan):
  poligon desa/kelurahan dari cahyadsn/wilayah_boundaries (lisensi MIT).
- data/penduduk_desa.csv: jumlah penduduk per desa/kelurahan. Kolom `penduduk` boleh kosong;
  selama belum lengkap, cakupan penduduk tidak dihitung dan dasbor menulis "belum ada data".

Keluaran (public/data/)
- titik.geojson, sirine_buffer_1km.geojson, cakupan_sirine.json,
  wilayah/kabupaten.geojson, wilayah/kecamatan.geojson, wilayah/desa.geojson, dan data/QA.md.

Metode cakupan: radius 1 km dibuat di UTM zona 49S (EPSG:32749). Penduduk desa dianggap
tersebar rata di poligonnya, jadi penduduk tercover = penduduk x (luas irisan / luas desa).
Total gabungan memakai union radius agar tidak dihitung dua kali.
"""

from __future__ import annotations

import csv
import json
import re
import warnings
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Point, Polygon, mapping, shape
from shapely.ops import transform, unary_union

ROOT = Path(__file__).resolve().parents[1]
SUMBER = ROOT / "data" / "sumber"
OUT = ROOT / "public" / "data"
PENDUDUK = ROOT / "data" / "penduduk_desa.csv"
RADIUS_M = 1000
SIMPLIFY_DERAJAT = 0.00004  # kira-kira 4 m, hanya untuk tampilan peta

KABUPATEN = {"33.21": "Demak", "33.15": "Grobogan"}
# Nama kecamatan dari db/kec/wilayah_boundaries_kec_33.sql (cahyadsn/wilayah_boundaries).
KECAMATAN = {
    "33.15.01": "Kedungjati", "33.15.02": "Karangrayung", "33.15.03": "Penawangan", "33.15.04": "Toroh",
    "33.15.05": "Geyer", "33.15.06": "Pulokulon", "33.15.07": "Kradenan", "33.15.08": "Gabus",
    "33.15.09": "Ngaringan", "33.15.10": "Wirosari", "33.15.11": "Tawangharjo", "33.15.12": "Grobogan",
    "33.15.13": "Purwodadi", "33.15.14": "Brati", "33.15.15": "Klambu", "33.15.16": "Godong",
    "33.15.17": "Gubug", "33.15.18": "Tegowanu", "33.15.19": "Tanggungharjo",
    "33.21.01": "Mranggen", "33.21.02": "Karangawen", "33.21.03": "Guntur", "33.21.04": "Sayung",
    "33.21.05": "Karangtengah", "33.21.06": "Wonosalam", "33.21.07": "Dempet", "33.21.08": "Gajah",
    "33.21.09": "Karanganyar", "33.21.10": "Mijen", "33.21.11": "Demak", "33.21.12": "Bonang",
    "33.21.13": "Wedung", "33.21.14": "Kebonagung",
}
warnings.filterwarnings("ignore", category=DeprecationWarning)

ke_utm = Transformer.from_crs("EPSG:4326", "EPSG:32749", always_xy=True).transform
ke_wgs = Transformer.from_crs("EPSG:32749", "EPSG:4326", always_xy=True).transform

BARIS = re.compile(r"\('(33\.\d\d\.\d\d\.\d{4})','((?:[^']|'')*)',(-?[\d.]+),(-?[\d.]+),'(\[.*?\])'\)", re.S)


def kedalaman(x) -> int:
    d = 0
    while isinstance(x, list):
        d += 1
        x = x[0]
    return d


def balik(cincin):
    # Kolom path cahyadsn berurutan [lintang, bujur]; dibalik ke [bujur, lintang].
    return [[p[1], p[0]] for p in cincin]


def baca_sql(path: Path) -> list[dict]:
    hasil = []
    for kode, nama, _lat, _lng, teks in BARIS.findall(path.read_text(encoding="utf-8")):
        data = json.loads(teks)
        if kedalaman(data) == 3:
            geom = {"type": "Polygon", "coordinates": [balik(c) for c in data]}
        else:
            geom = {"type": "MultiPolygon", "coordinates": [[balik(c) for c in poli] for poli in data]}
        hasil.append({"kode": kode, "nama": nama.replace("''", "'"), "geom": shape(geom).buffer(0)})
    return hasil


def simpan(path: Path, data: object, rapat: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    teks = json.dumps(data, ensure_ascii=False, separators=(",", ":")) if rapat else json.dumps(data, ensure_ascii=False, indent=1)
    path.write_text(teks + "\n", encoding="utf-8")


def bulat(geom, digit: int = 6):
    return json.loads(json.dumps(mapping(geom)), parse_float=lambda x: round(float(x), digit))


def tampil(geom):
    return bulat(geom.simplify(SIMPLIFY_DERAJAT, preserve_topology=True), 5)


def rapatkan(geoms) -> object:
    """Gabung poligon desa tanpa celah: poligon sumber tidak saling menempel rapat, jadi union
    biasa meninggalkan ribuan lubang kecil yang tergambar sebagai garis batas palsu. Celah ditutup
    dengan buffer +/- di UTM (30 m), lalu lubang dan serpihan kecil dibuang."""
    g = transform(ke_utm, unary_union(geoms)).buffer(30, join_style="mitre").buffer(-30, join_style="mitre")
    bagian = [g] if g.geom_type == "Polygon" else list(g.geoms)
    bersih = [Polygon(p.exterior, [r for r in p.interiors if Polygon(r).area > 250_000])
              for p in bagian if p.area > 250_000]
    return transform(ke_wgs, unary_union(bersih)).buffer(0)


def main() -> int:
    # --- wilayah ---
    desa = []
    for kab_kode in KABUPATEN:
        for d in baca_sql(SUMBER / f"wilayah_boundaries_kel_{kab_kode}.sql"):
            kec_kode = d["kode"][:8]
            desa.append({
                "kode": d["kode"],
                "desa": re.sub(r"\s+", " ", d["nama"].strip()),
                "jenis": "Kelurahan" if d["kode"].split(".")[3].startswith("1") else "Desa",
                "kecamatan": KECAMATAN[kec_kode],
                "kode_kec": kec_kode,
                "kabupaten": KABUPATEN[kab_kode],
                "geom": d["geom"],
            })
    desa.sort(key=lambda k: k["kode"])
    for k in desa:
        k["geom_utm"] = transform(ke_utm, k["geom"])
        k["luas_km2"] = k["geom_utm"].area / 1e6

    kecamatan = []
    for kode in sorted({k["kode_kec"] for k in desa}):
        anggota = [k for k in desa if k["kode_kec"] == kode]
        kecamatan.append({"kode": kode, "kecamatan": KECAMATAN[kode], "kabupaten": anggota[0]["kabupaten"],
                          "geom": rapatkan([k["geom"] for k in anggota])})
    kabupaten = [
        {"kode": kode, "kabupaten": nama,
         "geom": rapatkan([k["geom"] for k in desa if k["kode"].startswith(kode)])}
        for kode, nama in KABUPATEN.items()
    ]

    # --- penduduk ---
    if not PENDUDUK.exists():
        with PENDUDUK.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(["kode", "kabupaten", "kecamatan", "desa", "penduduk", "sumber"])
            for k in desa:
                w.writerow([k["kode"], k["kabupaten"], k["kecamatan"], k["desa"], "", ""])
    penduduk: dict[str, float] = {}
    sumber_penduduk = set()
    with PENDUDUK.open(encoding="utf-8") as fh:
        for baris in csv.DictReader(fh):
            if (baris.get("penduduk") or "").strip():
                penduduk[baris["kode"]] = float(baris["penduduk"].replace(".", "").replace(",", "."))
                if (baris.get("sumber") or "").strip():
                    sumber_penduduk.add(baris["sumber"].strip())

    # --- titik ---
    fitur = []
    catatan_qa = []
    with (SUMBER / "calon_sirene.csv").open(encoding="utf-8") as fh:
        titik = list(csv.DictReader(fh))
    for t in titik:
        lon, lat = round(float(t["lon"]), 7), round(float(t["lat"]), 7)
        pt = Point(lon, lat)
        kel = next((k for k in desa if k["geom"].contains(pt)), None)
        if kel is None:
            kel = min(desa, key=lambda k: k["geom"].distance(pt))
            catatan_qa.append(f"{t['id']}: di luar poligon desa; desa terdekat {kel['desa']}.")
        cek = []
        if kel["kecamatan"].lower() != t["kecamatan"].lower():
            cek.append(f"kecamatan pada tabel {t['kecamatan']}, poligon {kel['kecamatan']}")
        if kel["desa"].lower() != t["desa"].lower():
            cek.append(f"desa pada tabel {t['desa']}, poligon {kel['desa']}")
        if kel["kabupaten"].lower() != t["kabupaten"].lower():
            cek.append(f"kabupaten pada tabel {t['kabupaten']}, poligon {kel['kabupaten']}")
        if cek:
            tabel = next((k for k in desa if k["desa"].lower() == t["desa"].lower()
                          and k["kecamatan"].lower() == t["kecamatan"].lower()), None)
            if tabel is not None:
                m = tabel["geom_utm"].distance(Point(*ke_utm(lon, lat)))
                cek.append(f"titik berjarak {m:.0f} m dari poligon Desa {tabel['desa']} (Kec. {tabel['kecamatan']}), "
                           "kemungkinan karena ketelitian batas")
        cek_teks = ("; ".join(cek)) + "." if cek else ""
        cek_teks = cek_teks[:1].upper() + cek_teks[1:]
        if cek_teks:
            catatan_qa.append(f"{t['id']} ({t['lokasi']}): {cek_teks}")
        props = {
            "id": t["id"],
            "jenis": "sirine",
            "nama": f"Sirene {t['desa']}",
            "kabupaten": t["kabupaten"],
            "kecamatan": t["kecamatan"],
            "desa": t["desa"],
            "desa_poligon": kel["desa"],
            "jenis_desa_poligon": kel["jenis"],
            "kecamatan_poligon": kel["kecamatan"],
            "lokasi": t["lokasi"],
            "lon": lon,
            "lat": lat,
            "cek_wilayah": cek_teks,
        }
        fitur.append({"type": "Feature", "id": t["id"], "properties": props,
                      "geometry": {"type": "Point", "coordinates": [lon, lat]}})

    # jarak ke sirene lain terdekat (melihat tumpang tindih radius)
    utm = {f["id"]: Point(*ke_utm(*f["geometry"]["coordinates"])) for f in fitur}
    for f in fitur:
        lain = [(utm[f["id"]].distance(p), i) for i, p in utm.items() if i != f["id"]]
        jarak, terdekat = min(lain)
        f["properties"]["sirene_terdekat"] = next(g["properties"]["nama"] for g in fitur if g["id"] == terdekat)
        f["properties"]["jarak_sirene_terdekat_km"] = round(jarak / 1000, 2)

    # --- radius & cakupan ---
    buffer_fitur = []
    cakupan = []
    lingkaran = {}
    for f in fitur:
        c = utm[f["id"]].buffer(RADIUS_M, quad_segs=32)
        lingkaran[f["id"]] = c
        buffer_fitur.append({"type": "Feature", "properties": {"id": f["id"], "nama": f["properties"]["nama"]},
                             "geometry": bulat(transform(ke_wgs, c))})
        rinci = []
        total = 0.0
        lengkap = True
        for k in desa:
            if not k["geom_utm"].intersects(c):
                continue
            irisan = c.intersection(k["geom_utm"]).area
            if irisan <= 1:
                continue
            porsi = irisan / k["geom_utm"].area
            pend = penduduk.get(k["kode"])
            tercover = pend * porsi if pend is not None else None
            if tercover is None:
                lengkap = False
            else:
                total += tercover
            rinci.append({"kode": k["kode"], "desa": k["desa"], "jenis": k["jenis"], "kecamatan": k["kecamatan"],
                          "kabupaten": k["kabupaten"], "luas_irisan_km2": round(irisan / 1e6, 3),
                          "porsi_desa": round(porsi, 4), "penduduk_desa": pend,
                          "penduduk_tercover": round(tercover, 1) if tercover is not None else None})
        rinci.sort(key=lambda r: -r["luas_irisan_km2"])
        cakupan.append({"id": f["id"], "nama": f["properties"]["nama"], "kabupaten": f["properties"]["kabupaten"],
                        "luas_wilayah_km2": round(sum(r["luas_irisan_km2"] for r in rinci), 3),
                        "penduduk_tercover": round(total, 1) if lengkap and rinci else None,
                        "desa": rinci})
        f["properties"]["jumlah_desa_1km"] = len(rinci)
        f["properties"]["penduduk_tercover"] = cakupan[-1]["penduduk_tercover"]

    def gabungan(ids: list[str]) -> dict:
        g = unary_union([lingkaran[i] for i in ids])
        luas = 0.0
        n = 0
        total = 0.0
        lengkap = True
        for k in desa:
            if not k["geom_utm"].intersects(g):
                continue
            irisan = g.intersection(k["geom_utm"]).area
            if irisan <= 1:
                continue
            luas += irisan
            n += 1
            if k["kode"] in penduduk:
                total += penduduk[k["kode"]] * irisan / k["geom_utm"].area
            else:
                lengkap = False
        return {"luas_km2": round(luas / 1e6, 3), "desa_tercakup": n,
                "penduduk_tercover": round(total, 1) if lengkap else None}

    ringkas_kab = {}
    for nama in KABUPATEN.values():
        ids = [f["id"] for f in fitur if f["properties"]["kabupaten"] == nama]
        r = gabungan(ids)
        r.update({"sirene": len(ids), "jumlah_desa": sum(1 for k in desa if k["kabupaten"] == nama)})
        ringkas_kab[nama] = r
    semua = gabungan([f["id"] for f in fitur])

    # --- tulis ---
    simpan(OUT / "titik.geojson", {"type": "FeatureCollection",
                                    "crs_catatan": "WGS84 (EPSG:4326), dari kolom X/Y list calon sirene Demak & Grobogan.",
                                    "features": fitur})
    simpan(OUT / "sirine_buffer_1km.geojson", {"type": "FeatureCollection", "features": buffer_fitur}, rapat=True)
    simpan(OUT / "cakupan_sirine.json", {
        "metode": "Radius 1 km di UTM 49S. Penduduk desa dianggap rata di poligonnya (porsi luas). Total gabungan memakai union radius.",
        "ada_penduduk": semua["penduduk_tercover"] is not None,
        "sumber_penduduk": sorted(sumber_penduduk),
        "gabungan": semua,
        "kabupaten": ringkas_kab,
        "sirine": cakupan,
    })
    simpan(OUT / "wilayah" / "desa.geojson", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"kode": k["kode"], "desa": k["desa"], "jenis": k["jenis"], "kecamatan": k["kecamatan"],
                                           "kabupaten": k["kabupaten"], "luas_km2": round(k["luas_km2"], 3),
                                           "penduduk": penduduk.get(k["kode"])},
         "geometry": tampil(k["geom"])} for k in desa]}, rapat=True)
    simpan(OUT / "wilayah" / "kecamatan.geojson", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"kode": k["kode"], "kecamatan": k["kecamatan"], "kabupaten": k["kabupaten"]},
         "geometry": tampil(k["geom"])} for k in kecamatan]}, rapat=True)
    simpan(OUT / "wilayah" / "kabupaten.geojson", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"kode": k["kode"], "kabupaten": k["kabupaten"]}, "geometry": tampil(k["geom"])}
        for k in kabupaten]}, rapat=True)

    qa = ["# QA data Demak & Grobogan", "",
          f"- Calon sirene: {len(fitur)} ({', '.join(f'{n} {r['sirene']}' for n, r in ringkas_kab.items())}).",
          f"- Desa/kelurahan: {len(desa)} ({', '.join(f'{n} {r['jumlah_desa']}' for n, r in ringkas_kab.items())}), "
          f"kecamatan: {len(kecamatan)}.",
          f"- Penduduk desa terisi: {len(penduduk)} dari {len(desa)}.",
          f"- Radius sirene 1 km: {semua['desa_tercakup']} desa/kelurahan tersentuh, luas gabungan {semua['luas_km2']:.2f} km².",
          "", "## Catatan titik", ""]
    qa += [f"- {c}" for c in catatan_qa] or ["- Semua titik berada di desa, kecamatan, dan kabupaten yang sama dengan tabel sumber."]
    (ROOT / "data" / "QA.md").write_text("\n".join(qa) + "\n", encoding="utf-8")
    print("\n".join(qa))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
