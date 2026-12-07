# Studi EWS Demak & Grobogan

Dasbor peta statis calon titik sirene peringatan dini banjir di Kabupaten Demak dan Kabupaten Grobogan, Jawa Tengah. Struktur dan tampilannya mengikuti [Studi EWS Sumut](https://github.com/rixaga/studi-ews-sumut) dan [Studi EWS Kota Bima](https://github.com/rixaga/studi-ews-bima): peta, daftar titik, dan cakupan sirene 1 km. Tanpa analisis radio, survei Kobo, atau usulan BPBD.

Ini bukan siaran langsung dan bukan sistem resmi BNPB, BMKG, atau BPBD.

Situs: https://rixaga.github.io/studi-ews-demak-grobogan/

## Calon sirene

Titik masih calon, bukan peralatan terpasang. Sumbernya daftar `list calon sirene grobogan demak.xlsx`, disalin ke `data/sumber/calon_sirene.csv` (kolom X = bujur, Y = lintang, WGS84).

| Kabupaten | Kecamatan | Desa | Lokasi |
| --- | --- | --- | --- |
| Demak | Guntur | Tlogoweru | Lahan Madrasah |
| Demak | Kebonagung | Kebonagung | Lapangan Bola Kebonagung |
| Demak | Kebonagung | Sarimulyo | Lapangan Desa |
| Demak | Mranggen | Kebonbatur | Perum Arion 5 |
| Grobogan | Gubug | Gubug | Kantor Kecamatan Gubug |
| Grobogan | Purwodadi | Cingkrong | Halaman Kantor Desa Cingkrong |
| Grobogan | Purwodadi | Kuripan | Halaman Belakang Kantor Kelurahan Kuripan |
| Grobogan | Purwodadi | Kalongan | Kantor Kelurahan Kalongan |

Untuk menambah atau mengubah titik, sunting CSV itu lalu jalankan ulang `python scripts/build_data.py`. ID memakai awalan `DMK` dan `GRB`.

## Wilayah

Batas desa/kelurahan diambil dari `cahyadsn/wilayah_boundaries` (lisensi MIT): `db/kel/33/wilayah_boundaries_kel_33.21.sql` (Demak, 249 desa/kelurahan, 14 kecamatan) dan `_33.15.sql` (Grobogan, 280, 19 kecamatan), disalin ke `data/sumber/`. Nama kecamatan dari `db/kec/wilayah_boundaries_kec_33.sql`. Kecamatan dan kabupaten dibentuk dari gabungan desa menurut kode. Poligon desa sumber tidak saling menempel rapat, jadi celah di antaranya ditutup (buffer ±30 m di UTM, lalu lubang dan serpihan < 0,25 km² dibuang) agar garis batas kabupaten dan kecamatan utuh, tidak terputus-putus. Ini bukan batas resmi Kemendagri atau BIG. Geometri untuk tampilan disederhanakan kira-kira 4 m; perhitungan cakupan memakai geometri asli.

Setiap titik dicocokkan ke poligon desa. Bila desa, kecamatan, atau kabupatennya berbeda dari tabel sumber, titik itu mendapat tanda "cek". Saat ini **DMK-02 (Lapangan Bola Kebonagung)** jatuh di poligon Desa Tinanding, Kec. Godong, Grobogan, 38 m dari poligon Desa Kebonagung. Kemungkinan besar ini soal ketelitian batas, tetapi koordinatnya perlu dicek di lapangan. Lihat `data/QA.md`.

## Cakupan sirene 1 km

Radius 1 km dibuat di UTM zona 49S (EPSG:32749). Penduduk tercover = penduduk desa × (luas irisan radius dengan desa ÷ luas desa). Total gabungan memakai union radius agar tidak dihitung dua kali. Luas dan penduduk hanya dihitung di dalam poligon Demak dan Grobogan, jadi bagian radius Sirene Kebonbatur yang masuk Kota Semarang tidak ikut. Ini pendekatan luas, bukan pembobotan piksel InaRISK seperti pada studi Sumut.

Isi kolom `penduduk` (dan `sumber`) pada `data/penduduk_desa.csv` untuk 529 desa/kelurahan, lalu jalankan ulang skrip. Selama kolom itu belum lengkap untuk desa yang tersentuh radius, dasbor hanya menampilkan luas dan daftar desa, dengan keterangan "penduduk belum ada".

## Menjalankan

```bash
pip install -r scripts/requirements.txt
python scripts/build_data.py           # menulis public/data/ dan data/QA.md

npm install
npm run dev
npm run build
```

Keluaran `public/data/` ikut di-commit. Workflow `.github/workflows/pages.yml` membangun ulang data, gagal bila hasilnya berbeda dari yang di-commit (batas kabupaten/kecamatan dicek dengan toleransi kecil lewat `scripts/cek_data.py`), lalu menerbitkan `dist/` ke GitHub Pages dari cabang `main`.

## Lapisan peta

- Peta dasar: OpenFreeMap Liberty (bawaan), Esri World Imagery, dan Esri World Imagery dengan label.
- Sungai OpenStreetMap dari petak peta dasar, ditebalkan.
- Indeks Bahaya Banjir BNPB InaRISK (`INDEKS_BAHAYA_BANJIR`), mati sampai dinyalakan.
- Ikon sirene diambil dari studi Sumut (varian hijau).
- Pilihan "Perbesar ke": semua titik, Demak, Grobogan, atau kedua kabupaten utuh.
