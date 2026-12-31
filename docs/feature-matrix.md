# Matriks fitur TERRA CHRONOS AI 2.0 (per 31 Desember 2026)

Status: **A** = selesai dan diuji · **B** = selesai, menunggu validasi ilmiah · **C** = butuh data atau kredensial
eksternal · **D** = eksperimental · **E** = belum dibuat.

"Diuji" berarti kodenya lolos tes (angka sintetis atau tes browser). Itu tidak berarti hasilnya sudah dicocokkan dengan lapangan.

| § | Fitur | Status | Keterangan |
|---|---|---|---|
| 2 | Ingesti Sentinel-2, label WorldCover, terrain | A | Termasuk perbaikan bug offset (lihat `data-audit.md`) |
| 2 | Ingesti Sentinel-1 RTC (radar, VV) | B | Hanya Semarang, Demak, Jakarta |
| 2 | Katalog data yang bisa dijelajahi; PIKSEL, Planet | E | |
| 3 | Mutu citra: awan, bayangan, cirrus, salju, kosong, jenuh, cakupan, musim, geser geometrik, konsistensi antar tahun | A | Hanya citra yang dipakai, bukan semua kandidat |
| 3 | Indikator kabut dan skor kesesuaian | D | Aturan heuristik, belum divalidasi |
| 3 | Striping, BRDF, adjacency | E | |
| 4 | Pemantauan berkala dan peringatan | E | |
| 5 | Peristiwa perubahan (klaster, persistensi, satu titik ubah, inspeksi per peristiwa) | B | Semua masih kandidat; tidak ada data referensi perubahan |
| 5 | Perubahan berulang atau musiman, model deret waktu dalam | E | |
| 6 | NP, PD, rerata patch, LPI, ED, SHDI, contagion, area inti, effective mesh size, MMU, kedalaman tepi, deret tahunan | A | Dihitung di browser, juga untuk AOI bebas |
| 6 | Indeks konektivitas, laporan sensitivitas skala otomatis | E | |
| 7 | Karbon dan biomassa | C | Butuh data biomassa lapangan untuk kalibrasi; NDVI tidak diubah menjadi karbon |
| 8 | Suhu permukaan, anomali, SUHI, per kelas, vs area terbangun, tren | B | Tanpa data stasiun; bukan suhu udara; lima studi kasus saja |
| 9 | Hidrologi | E | |
| 10 | Permukaan mirip air dari Sentinel-1: frekuensi per musim, luas, peta, unduhan | D | Ambang tetap −15 dB; bukan peta banjir terverifikasi; banjir di antara bangunan sering tidak terlihat |
| 10 | Peta kejadian banjir, kedalaman, validasi dengan laporan lapangan | E | |
| 11 | Garis pantai tahunan, transek 100 m, laju, luas daratan hilang/bertambah, ekspor GeoJSON | B | Semarang, Demak, Jakarta; pasang surut tidak dikoreksi; di Demak satu garis pantai kurang bermakna |
| 12 | Tanah | C | Butuh data tanah |
| 13 | Pertanian (fase tanam) | E | Hanya indeks spektral |
| 14 | Audit tata ruang | C | Butuh peta RTRW/RDTR resmi |
| 15 | Kecerdasan persil | C | Butuh data persil |
| 16 | Morfologi kota | E | Hanya luas terbangun dan metrik lanskap |
| 17 | Faktor pendorong perubahan | E | Penyebab tidak disimpulkan |
| 18–20 | AMDAL, skenario, ramalan | E | |
| 21 | Cerita perubahan | D | Matriks transisi, Sankey, dan kalimat ringkas per peristiwa; belum ada graf |
| 22 | Asisten AI | C | Butuh kredensial LLM |
| 23 | Lab model (antarmuka) | E | Skrip latih dan metrik ada di repositori |
| 24 | OBIA | E | |
| 25 | Sampel berstrata, matriks konfusi, luas terkoreksi + selang 95%, akurasi pengguna/produsen, daftar salah klasifikasi | B | Rumus diuji; akurasi baru ada setelah Anda melabeli titik |
| 25 | Peta galat | E | |
| 26 | Observasi lapangan: GPS atas izin, foto, label, catatan, keyakinan, offline, impor/ekspor | A | Tersimpan di perangkat; tidak ada sinkron server; aplikasinya sendiri belum bisa dibuka tanpa internet |
| 27 | Otomasi riset | D | Laporan otomatis saja |
| 28 | Peta publikasi PNG: skala, utara, legenda, atribusi, tanggal, koordinat sudut | A | Grid koordinat, TIFF, SVG belum; PDF lewat cetak laporan |
| 29 | Terrain 3D | A | Bangunan 3D belum |
| 30 | Multi-pengguna | E | Butuh autentikasi dan basis data |
| 31 | API (FastAPI `/analyse`) | D | Belum diuji dan tidak di-deploy |
| 32 | Manajemen pekerjaan | E | |
| 33 | Ruang kerja terpisah | A | Jelajah, Perubahan, Lingkungan, Validasi, Hasil |
| 34 | Tata kelola | D | Provenance dan lisensi ada; belum ada kartu model lengkap atau jejak audit |

## Batasan yang diketahui

- Peta kelas adalah perkiraan model. Angka kesesuaian dengan WorldCover bukan akurasi lapangan, dan kelas semak belukar tidak pernah terprediksi.
- Peristiwa perubahan: satu peralihan menetap per piksel; perubahan di dua tahun pertama atau terakhir tidak bisa terdeteksi.
- SUHI: jumlah citra per tahun berbeda (di Dieng 2021 hanya 1), jadi beberapa tahun lemah. Dari lima uji tren, hanya Demak yang p < 0,05 (n = 8, tanpa koreksi uji berganda). Selisih suhu di Dieng ikut dipengaruhi ketinggian.
- Satu citra Landsat IKN 2022 dan satu Jakarta 2022 gagal dibaca dan dilewati (tercatat di `thermal.json`).
- Perbandingan antar tahun dipengaruhi kondisi pengamatan; lihat rasio reflektansi di panel Mutu citra.
- Garis pantai: komposit tahunan mencampur kondisi pasang berbeda; transek arah utara–selatan, bukan tegak lurus pantai; pergeseran di bawah 30 m dianggap stabil.
- Radar: permukaan halus (landasan pacu, jalan lebar, tanah basah) dan sawah tergenang terbaca sebagai air; air yang bergelombang bisa terlewat (hanya sekitar 53–81% air optik terdeteksi). Beberapa musim hanya punya sedikit citra, dan satelit berganti (1A/1B lalu 1C/1D).
- Peta membutuhkan WebGL; tanpa itu lapisan tampil sebagai gambar statis.
