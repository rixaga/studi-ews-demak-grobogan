import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";
import "./peta.css";

type TitikProps = {
  id: string;
  jenis: "sirine";
  nama: string;
  kabupaten: string;
  kecamatan: string;
  desa: string;
  desa_poligon: string;
  jenis_desa_poligon: string;
  kecamatan_poligon: string;
  lokasi: string;
  lon: number;
  lat: number;
  cek_wilayah: string;
  sirene_terdekat: string;
  jarak_sirene_terdekat_km: number;
  jumlah_desa_1km: number;
  penduduk_tercover: number | null;
};

type Gabungan = { luas_km2: number; desa_tercakup: number; penduduk_tercover: number | null };
type Cakupan = {
  metode: string;
  ada_penduduk: boolean;
  sumber_penduduk: string[];
  gabungan: Gabungan;
  kabupaten: Record<string, Gabungan & { sirene: number; jumlah_desa: number }>;
  sirine: {
    id: string;
    nama: string;
    kabupaten: string;
    luas_wilayah_km2: number;
    penduduk_tercover: number | null;
    desa: { desa: string; jenis: string; kecamatan: string; kabupaten: string; porsi_desa: number; luas_irisan_km2: number; penduduk_tercover: number | null }[];
  }[];
};

const KABUPATEN = ["Demak", "Grobogan"];
const CITRA_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const REF_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";
const INARISK_URL =
  "https://gis.bnpb.go.id/server/rest/services/inarisk/INDEKS_BAHAYA_BANJIR/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image";
const KUNCI_BASEMAP = "studi-ews-demak-grobogan-basemap";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const asset = (path: string) => `${import.meta.env.BASE_URL}${path}`;
const angka = (n: number, digit = 0) => n.toLocaleString("id-ID", { maximumFractionDigits: digit, minimumFractionDigits: digit });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

async function ambil<T>(path: string): Promise<T> {
  const r = await fetch(asset(path));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

// ---------- data ----------

const [titik, buffer, cakupan, kabupaten, kecamatan, desa, ikonSirene] = await Promise.all([
  ambil<GeoJSON.FeatureCollection<GeoJSON.Point, TitikProps>>("data/titik.geojson"),
  ambil<GeoJSON.FeatureCollection>("data/sirine_buffer_1km.geojson"),
  ambil<Cakupan>("data/cakupan_sirine.json"),
  ambil<GeoJSON.FeatureCollection>("data/wilayah/kabupaten.geojson"),
  ambil<GeoJSON.FeatureCollection>("data/wilayah/kecamatan.geojson"),
  ambil<GeoJSON.FeatureCollection>("data/wilayah/desa.geojson"),
  (async () => {
    const img = new Image();
    img.src = asset("icons/sirene_hasil_survei.png");
    await img.decode();
    return img;
  })(),
]).catch((e: unknown) => {
  const b = $("load-error");
  b.hidden = false;
  b.textContent = `Data gagal dimuat: ${e instanceof Error ? e.message : String(e)}`;
  throw e;
});

function keImageData(img: HTMLImageElement): ImageData {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext("2d");
  if (!g) throw new Error("kanvas");
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, img.width, img.height);
}

// ---------- batas ----------

type BBox = [number, number, number, number];
function bbox(x: unknown, awal: BBox = [180, 90, -180, -90]): BBox {
  const b = awal;
  const jalan = (y: unknown): void => {
    if (Array.isArray(y) && typeof y[0] === "number") {
      b[0] = Math.min(b[0], y[0]);
      b[2] = Math.max(b[2], y[0]);
      b[1] = Math.min(b[1], y[1] as number);
      b[3] = Math.max(b[3], y[1] as number);
    } else if (Array.isArray(y)) y.forEach(jalan);
  };
  jalan(x);
  return b;
}
function bboxTitik(kab?: string): BBox {
  const b: BBox = [180, 90, -180, -90];
  for (const f of buffer.features) {
    const p = titik.features.find((t) => t.properties.id === f.properties?.id)?.properties;
    if (!kab || p?.kabupaten === kab) bbox((f.geometry as GeoJSON.Polygon).coordinates, b);
  }
  return b;
}
function bboxKabupaten(): BBox {
  const b: BBox = [180, 90, -180, -90];
  for (const f of kabupaten.features) bbox((f.geometry as GeoJSON.Polygon).coordinates, b);
  return b;
}

// ---------- sidebar ----------

function isiRingkasan(): void {
  for (const k of KABUPATEN) $(`n-${k.toLowerCase()}`).textContent = String(cakupan.kabupaten[k]?.sirene ?? 0);
  const g = cakupan.gabungan;
  $("n-desa").textContent = String(g.desa_tercakup);
  $("n-pop").textContent = g.penduduk_tercover != null ? angka(Math.round(g.penduduk_tercover)) : "—";
  const perKab = KABUPATEN.map((k) => `${k} ${cakupan.kabupaten[k].desa_tercakup} dari ${cakupan.kabupaten[k].jumlah_desa}`).join(", ");
  $("ringkas-catatan").textContent =
    (cakupan.ada_penduduk ? "Total gabungan tanpa hitung ganda. " : "Penduduk per desa belum diisi, jadi penduduk tercover belum dihitung. ") +
    `Desa/kelurahan tersentuh radius: ${perKab}. Luas gabungan radius dalam kedua kabupaten ${angka(g.luas_km2, 2)} km².`;
  $("info-penduduk").textContent = cakupan.sumber_penduduk.join("; ") || (cakupan.ada_penduduk ? "Tidak tercantum" : "Belum ada");

  $("cakupan-list").innerHTML = KABUPATEN.map((kab) => {
    const isi = cakupan.sirine
      .filter((s) => s.kabupaten === kab)
      .map((s) => {
        const ds = s.desa.map((d) => `${esc(d.desa)}${d.kabupaten !== kab ? ` (${esc(d.kabupaten)})` : ""} ${angka(d.porsi_desa * 100)}%`).join(", ");
        const pend = s.penduduk_tercover != null ? `${angka(Math.round(s.penduduk_tercover))} jiwa` : "penduduk belum ada";
        return `<details class="cakupan-baris" data-id="${esc(s.id)}">
          <summary><strong>${esc(s.nama)}</strong><span>${angka(s.luas_wilayah_km2, 2)} km² · ${s.desa.length} desa · ${pend}</span></summary>
          <p class="hint">Porsi luas desa di dalam radius: ${ds}</p>
        </details>`;
      })
      .join("");
    return `<p class="cakupan-kab">${esc(kab)}</p>${isi}`;
  }).join("");
  $("cakupan-metode").textContent =
    cakupan.metode + " Luas radius dihitung hanya di dalam poligon Demak dan Grobogan; bagian yang keluar ke kabupaten/kota lain (misalnya Kota Semarang dekat Mranggen) tidak ikut.";
}

// ---------- peta ----------

const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/liberty",
  bounds: bboxTitik(),
  fitBoundsOptions: { padding: 40 },
  minZoom: 4,
  attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-right");
map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

const LAPISAN_KAMI: string[] = [];
function tambah(layer: maplibregl.LayerSpecification): void {
  map.addLayer(layer);
  LAPISAN_KAMI.push(layer.id);
}

function pasangLapisan(): void {
  // Garis batas administrasi peta dasar (merah marun putus-putus) mirip batas kita; disembunyikan.
  for (const l of map.getStyle().layers) {
    if ((l as { "source-layer"?: string })["source-layer"] === "boundary") map.setLayoutProperty(l.id, "visibility", "none");
  }
  if (!map.hasImage("ikon-sirine")) map.addImage("ikon-sirine", keImageData(ikonSirene), { pixelRatio: 2 });
  map.addSource("inarisk", { type: "raster", tiles: [INARISK_URL], tileSize: 256, attribution: "Indeks Bahaya Banjir © BNPB InaRISK" });
  map.addSource("kabupaten", { type: "geojson", data: kabupaten });
  map.addSource("kecamatan", { type: "geojson", data: kecamatan });
  map.addSource("desa", { type: "geojson", data: desa, attribution: "Batas desa © cahyadsn/wilayah_boundaries (MIT)" });
  map.addSource("buffer", { type: "geojson", data: buffer });
  map.addSource("titik", { type: "geojson", data: titik, promoteId: "id" });

  tambah({ id: "ews-bahaya", type: "raster", source: "inarisk", layout: { visibility: "none" }, paint: { "raster-opacity": 0.7 } });
  if (map.getSource("openmaptiles")) {
    const lebar = (tambahan: number): maplibregl.ExpressionSpecification => [
      "interpolate", ["linear"], ["zoom"],
      10, ["match", ["get", "class"], "river", 3 + tambahan, 1 + tambahan],
      13, ["match", ["get", "class"], "river", 5 + tambahan, 2.5 + tambahan],
      16, ["match", ["get", "class"], "river", 9 + tambahan, 5 + tambahan],
    ];
    const saring: maplibregl.FilterSpecification = ["match", ["get", "class"], ["river", "stream", "canal", "drain"], true, false];
    tambah({
      id: "ews-sungai-osm-selubung", type: "line", source: "openmaptiles", "source-layer": "waterway", filter: saring,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-opacity": 0.95, "line-width": lebar(3) },
    });
    tambah({
      id: "ews-sungai-osm", type: "line", source: "openmaptiles", "source-layer": "waterway", filter: saring,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#0091EA", "line-width": lebar(0) },
    });
  }
  tambah({ id: "ews-kel-selubung", type: "line", source: "desa", layout: { visibility: "none" }, paint: { "line-color": "#fff", "line-width": 3, "line-opacity": 0.6 } });
  tambah({
    id: "ews-kel", type: "line", source: "desa", minzoom: 10, layout: { "line-cap": "round" },
    paint: { "line-color": "#6D4C41", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.4, 15, 2.6], "line-dasharray": [0.1, 2], "line-opacity": 0.95 },
  });
  tambah({ id: "ews-kec-selubung", type: "line", source: "kecamatan", layout: { visibility: "none" }, paint: { "line-color": "#fff", "line-width": 4, "line-opacity": 0.7 } });
  tambah({
    id: "ews-kec", type: "line", source: "kecamatan",
    paint: { "line-color": "#111111", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.2, 15, 2.8], "line-dasharray": [6, 3] },
  });
  tambah({
    id: "ews-kota-selubung", type: "line", source: "kabupaten", layout: { "line-join": "round" },
    paint: { "line-color": "#fff", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 7, 13, 11], "line-opacity": 0.9 },
  });
  tambah({
    id: "ews-kota", type: "line", source: "kabupaten", layout: { "line-join": "round" },
    paint: { "line-color": "#B0002A", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3.5, 13, 6] },
  });
  tambah({
    id: "ews-kel-label", type: "symbol", source: "desa", minzoom: 12.5,
    layout: { "text-field": ["get", "desa"], "text-font": ["Noto Sans Italic"], "text-size": 11, "text-padding": 6 },
    paint: { "text-color": "#546E7A", "text-halo-color": "#fff", "text-halo-width": 1.4 },
  });
  tambah({
    id: "ews-kec-label", type: "symbol", source: "kecamatan", minzoom: 9.5, maxzoom: 12.5,
    layout: { "text-field": ["upcase", ["get", "kecamatan"]], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-letter-spacing": 0.08 },
    paint: { "text-color": "#37474F", "text-halo-color": "#fff", "text-halo-width": 1.6 },
  });
  tambah({
    id: "ews-kab-label", type: "symbol", source: "kabupaten", maxzoom: 9.5,
    layout: { "text-field": ["concat", "KAB. ", ["upcase", ["get", "kabupaten"]]], "text-font": ["Noto Sans Bold"], "text-size": 13, "text-letter-spacing": 0.08 },
    paint: { "text-color": "#8E2430", "text-halo-color": "#fff", "text-halo-width": 1.8 },
  });
  tambah({ id: "ews-radius-isi", type: "fill", source: "buffer", paint: { "fill-color": "#00E676", "fill-opacity": 0.1 } });
  tambah({ id: "ews-radius", type: "line", source: "buffer", paint: { "line-color": "#00C853", "line-width": 2.2, "line-dasharray": [2, 2] } });
  tambah({
    id: "ews-titik", type: "symbol", source: "titik",
    layout: { "icon-image": "ikon-sirine", "icon-size": 0.9, "icon-anchor": "bottom", "icon-allow-overlap": true, "icon-ignore-placement": true },
  });
  tambah({
    id: "ews-titik-label", type: "symbol", source: "titik",
    layout: {
      "text-field": ["get", "nama"], "text-font": ["Noto Sans Regular"], "text-size": 12,
      "text-anchor": "top", "text-offset": [0, 0.9], "text-max-width": 12, "text-optional": true,
    },
    paint: { "text-color": "#1c1c1f", "text-halo-color": "#fff", "text-halo-width": 1.6 },
  });
  for (const id of ["ews-sungai-osm-selubung", "ews-sungai-osm"]) if (map.getLayer(id)) map.moveLayer(id, "ews-radius-isi");
}

// ---------- peta dasar ----------

function setelBasemap(pilihan: string): void {
  const satelit = pilihan !== "jalan";
  for (const l of map.getStyle().layers) {
    if (LAPISAN_KAMI.includes(l.id) || l.id === "citra" || l.id === "citra-ref") continue;
    if ((l as { "source-layer"?: string })["source-layer"] === "boundary") continue;
    map.setLayoutProperty(l.id, "visibility", satelit ? "none" : "visible");
  }
  if (!map.getSource("citra")) {
    map.addSource("citra", { type: "raster", tiles: [CITRA_URL], tileSize: 256, maxzoom: 18, attribution: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community" });
    map.addLayer({ id: "citra", type: "raster", source: "citra", layout: { visibility: "none" } }, LAPISAN_KAMI[0]);
    map.addSource("citra-ref", { type: "raster", tiles: [REF_URL], tileSize: 256, maxzoom: 18 });
    map.addLayer({ id: "citra-ref", type: "raster", source: "citra-ref", layout: { visibility: "none" } }, "ews-kel-selubung");
  }
  map.setLayoutProperty("citra", "visibility", satelit ? "visible" : "none");
  map.setLayoutProperty("citra-ref", "visibility", pilihan === "satelit-label" ? "visible" : "none");
  for (const id of ["ews-kel-selubung", "ews-kec-selubung"]) {
    const induk = map.getLayoutProperty(id.replace("-selubung", ""), "visibility") ?? "visible";
    map.setLayoutProperty(id, "visibility", satelit && induk !== "none" ? "visible" : "none");
  }
  try {
    localStorage.setItem(KUNCI_BASEMAP, pilihan);
  } catch {
    /* penyimpanan peramban tidak tersedia */
  }
}

// ---------- popup ----------

function isiPopup(p: TitikProps): string {
  const baris: [string, string][] = [
    ["Status", "Calon sirene"],
    ["Kabupaten", p.kabupaten],
    ["Kecamatan", p.kecamatan],
    ["Desa (tabel)", p.desa],
    ["Desa (poligon)", `${p.desa_poligon}, Kec. ${p.kecamatan_poligon}`],
    ["Lokasi", p.lokasi],
    ["Koordinat", `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`],
    ["Sirene terdekat", `${p.sirene_terdekat}, ${angka(p.jarak_sirene_terdekat_km, 2)} km`],
  ];
  const c = cakupan.sirine.find((s) => s.id === p.id);
  if (c) {
    baris.push(["Luas radius dalam Demak/Grobogan", `${angka(c.luas_wilayah_km2, 2)} km²`]);
    baris.push(["Desa dalam radius", c.desa.map((d) => d.desa).join(", ")]);
    baris.push(["Penduduk tercover", c.penduduk_tercover != null ? angka(Math.round(c.penduduk_tercover)) : "Belum ada data penduduk"]);
  }
  const cek = p.cek_wilayah ? `<p class="popup-catatan">Cek: ${esc(p.cek_wilayah)}</p>` : "";
  return `<h3>${esc(p.nama)}</h3><table>${baris.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>${cek}
    <p class="popup-aksi"><a href="https://www.google.com/maps?q=${p.lat},${p.lon}" target="_blank" rel="noopener">Buka di Google Maps</a></p>`;
}

let popup: maplibregl.Popup | null = null;
function bukaTitik(id: string, terbang = true): void {
  const f = titik.features.find((x) => x.properties.id === id);
  if (!f) return;
  const [lon, lat] = f.geometry.coordinates as [number, number];
  if (terbang) map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 14), speed: 1.4 });
  popup?.remove();
  popup = new maplibregl.Popup({ maxWidth: "340px", offset: 30 }).setLngLat([lon, lat]).setHTML(isiPopup(f.properties)).addTo(map);
  document.querySelectorAll("#tabel-isi tr").forEach((tr) => tr.classList.toggle("terpilih", (tr as HTMLElement).dataset.id === id));
}

// ---------- tabel ----------

type Kolom = { kunci: string; judul: string; nilai: (p: TitikProps) => string | number; num?: boolean; digit?: number };
const KOLOM: Kolom[] = [
  { kunci: "id", judul: "ID", nilai: (p) => p.id },
  { kunci: "kabupaten", judul: "Kabupaten", nilai: (p) => p.kabupaten },
  { kunci: "kecamatan", judul: "Kecamatan", nilai: (p) => p.kecamatan },
  { kunci: "desa", judul: "Desa", nilai: (p) => p.desa },
  { kunci: "lokasi", judul: "Lokasi sirene", nilai: (p) => p.lokasi },
  { kunci: "lat", judul: "Lintang", nilai: (p) => p.lat, num: true, digit: 6 },
  { kunci: "lon", judul: "Bujur", nilai: (p) => p.lon, num: true, digit: 6 },
  { kunci: "ndesa", judul: "Desa dalam 1 km", nilai: (p) => p.jumlah_desa_1km, num: true, digit: 0 },
  { kunci: "jarak", judul: "Ke sirene terdekat (km)", nilai: (p) => p.jarak_sirene_terdekat_km, num: true, digit: 2 },
];
let urut: { kunci: string; naik: boolean } | null = null;

function gambarTabel(): void {
  const q = ($<HTMLInputElement>("tabel-cari").value || "").trim().toLowerCase();
  let baris = titik.features.map((f) => f.properties);
  if (q) baris = baris.filter((p) => KOLOM.some((k) => String(k.nilai(p)).toLowerCase().includes(q)) || p.desa_poligon.toLowerCase().includes(q));
  if (urut) {
    const k = KOLOM.find((x) => x.kunci === urut?.kunci);
    if (k) {
      baris.sort((a, b) => {
        const [x, y] = [k.nilai(a), k.nilai(b)];
        const hasil = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "id");
        return urut?.naik ? hasil : -hasil;
      });
    }
  }
  $("tabel-kepala").innerHTML = KOLOM.map(
    (k) => `<th scope="col"><button type="button" data-kunci="${k.kunci}">${esc(k.judul)}${urut?.kunci === k.kunci ? (urut.naik ? " ▲" : " ▼") : ""}</button></th>`,
  ).join("");
  const kelompok: (string | null)[] = urut ? [null] : KABUPATEN;
  const html: string[] = [];
  for (const kab of kelompok) {
    const isi = kab ? baris.filter((p) => p.kabupaten === kab) : baris;
    if (!isi.length) continue;
    if (kab) html.push(`<tr class="grup"><th colspan="${KOLOM.length}">Kabupaten ${esc(kab)} <span class="hitung">${isi.length}</span></th></tr>`);
    for (const p of isi) {
      html.push(
        `<tr data-id="${esc(p.id)}">${KOLOM.map((k) => {
          const v = k.nilai(p);
          const teks = typeof v === "number" ? (k.digit === 6 ? v.toFixed(6) : angka(v, k.digit ?? 0)) : esc(v);
          return `<td${k.num ? ' class="num"' : ""}>${teks}${k.kunci === "desa" && p.cek_wilayah ? ' <span class="cek" title="' + esc(p.cek_wilayah) + '">cek</span>' : ""}</td>`;
        }).join("")}</tr>`,
      );
    }
  }
  $("tabel-isi").innerHTML = html.join("") || `<tr><td colspan="${KOLOM.length}">Tidak ada titik yang cocok.</td></tr>`;
  $("tabel-meta").textContent = `${baris.length} dari ${titik.features.length} calon sirene. Klik baris untuk menuju titik. Klik judul kolom untuk mengurutkan.`;
}

// ---------- kontrol ----------

function sambungKontrol(): void {
  const tampil = (input: string, lapisan: string[]) => {
    const el = $<HTMLInputElement>(input);
    el.addEventListener("change", () => {
      for (const id of lapisan) map.setLayoutProperty(id, "visibility", el.checked ? "visible" : "none");
      setelBasemap($<HTMLSelectElement>("peta-dasar").value);
    });
  };
  tampil("tog-sirine", ["ews-titik"]);
  tampil("tog-radius", ["ews-radius", "ews-radius-isi"]);
  tampil("tog-label", ["ews-titik-label"]);
  tampil("tog-kec", ["ews-kec", "ews-kec-label"]);
  tampil("tog-kel", ["ews-kel", "ews-kel-label"]);
  tampil("tog-sungai", ["ews-sungai-osm", "ews-sungai-osm-selubung"].filter((id) => map.getLayer(id)));
  const bahaya = $<HTMLInputElement>("tog-bahaya");
  bahaya.addEventListener("change", () => {
    map.setLayoutProperty("ews-bahaya", "visibility", bahaya.checked ? "visible" : "none");
    $("bahaya-detail").hidden = !bahaya.checked;
  });
  $<HTMLInputElement>("bahaya-opacity").addEventListener("input", (e) => {
    map.setPaintProperty("ews-bahaya", "raster-opacity", Number((e.target as HTMLInputElement).value) / 100);
  });
  for (const id of ["tog-sirine", "tog-radius", "tog-label", "tog-kec", "tog-kel", "tog-sungai", "tog-bahaya"]) {
    $(id).dispatchEvent(new Event("change"));
  }

  const basemap = $<HTMLSelectElement>("peta-dasar");
  try {
    const simpan = localStorage.getItem(KUNCI_BASEMAP);
    if (simpan && [...basemap.options].some((o) => o.value === simpan)) basemap.value = simpan;
  } catch {
    /* abaikan */
  }
  basemap.addEventListener("change", () => setelBasemap(basemap.value));
  setelBasemap(basemap.value);

  const zoomKe = $<HTMLSelectElement>("zoom-ke");
  zoomKe.addEventListener("change", () => {
    const v = zoomKe.value;
    const b = v === "kabupaten" ? bboxKabupaten() : bboxTitik(v === "semua" ? undefined : v);
    map.fitBounds(b, { padding: 40 });
  });

  const lapTombol = $("lapisan-tombol");
  lapTombol.addEventListener("click", () => {
    const buka = lapTombol.getAttribute("aria-expanded") !== "true";
    lapTombol.setAttribute("aria-expanded", String(buka));
    $("lapisan-isi").hidden = !buka;
  });
  if (window.matchMedia("(max-width: 760px)").matches) lapTombol.click();

  map.on("click", "ews-titik", (e) => {
    const id = e.features?.[0]?.properties?.id as string | undefined;
    if (id) bukaTitik(id, false);
  });
  map.on("mouseenter", "ews-titik", () => (map.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", "ews-titik", () => (map.getCanvas().style.cursor = ""));

  $("tabel-cari").addEventListener("input", gambarTabel);
  $("tabel-kepala").addEventListener("click", (e) => {
    const kunci = (e.target as HTMLElement).closest("button")?.dataset.kunci;
    if (!kunci) return;
    urut = urut?.kunci === kunci ? (urut.naik ? { kunci, naik: false } : null) : { kunci, naik: true };
    gambarTabel();
  });
  $("tabel-isi").addEventListener("click", (e) => {
    const id = (e.target as HTMLElement).closest("tr")?.dataset.id;
    if (id) {
      bukaTitik(id);
      $("map").scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });
  $("cakupan-list").addEventListener("click", (e) => {
    const id = ((e.target as HTMLElement).closest("details") as HTMLElement | null)?.dataset.id;
    if (id) bukaTitik(id);
  });

  const tab = (aktif: "peta" | "info") => {
    $("tab-peta").setAttribute("aria-selected", String(aktif === "peta"));
    $("tab-info").setAttribute("aria-selected", String(aktif === "info"));
    $("panel-peta").hidden = aktif !== "peta";
    $("panel-info").hidden = aktif !== "info";
    if (aktif === "peta") map.resize();
  };
  $("tab-peta").addEventListener("click", () => tab("peta"));
  $("tab-info").addEventListener("click", () => tab("info"));

  const menu = $("menu-btn");
  const sidebar = $("sidebar");
  const scrim = $("scrim");
  const setMenu = (buka: boolean) => {
    sidebar.classList.toggle("terbuka", buka);
    menu.setAttribute("aria-expanded", String(buka));
    scrim.hidden = !buka;
  };
  menu.addEventListener("click", () => setMenu(!sidebar.classList.contains("terbuka")));
  scrim.addEventListener("click", () => setMenu(false));
}

document.querySelectorAll<HTMLElement>(".ikon-legenda").forEach((el) => {
  const img = new Image();
  img.alt = "";
  img.src = ikonSirene.src;
  el.replaceChildren(img);
});

isiRingkasan();
gambarTabel();
map.on("load", () => {
  pasangLapisan();
  sambungKontrol();
});
