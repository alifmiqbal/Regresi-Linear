# Lab Regresi Mekatronika

Website interaktif untuk pembelajaran **regresi linear** (machine learning dasar) dalam konteks **mekatronika**, dengan studi kasus **Duty Cycle PWM → Kecepatan Motor DC (RPM)**.

Dibangun sebagai **website statis** (HTML + CSS + JavaScript murni) sehingga dapat dipublikasikan gratis di **GitHub Pages** tanpa server.

## Cara Menjalankan (lokal)

1. Buka file `index.html` langsung di browser (double-click), **atau**
2. Jalankan server kecil (opsional):
   ```
   python -m http.server 8000
   ```
   lalu buka `http://localhost:8000`

> Butuh koneksi internet saat halaman dibuka, karena grafik memuat pustaka Chart.js dari CDN.

## Fitur

- Teori singkat: machine learning, regresi linear, data latih/uji & validasi silang, serta residu dan keterbatasan model.
- Ringkasan statistik dataset (min/maks/rata-rata/median/simpangan baku) dan korelasi Pearson beserta interpretasinya.
- Lab interaktif: atur porsi data latih/uji, metode pemisahan (acak ber-seed, selang-seling terurut, berurutan), dan K pada validasi silang; lihat persamaan `y = a + b·x`, metrik latih vs uji (R², RMSE, MAE, bias, error terbesar), validasi silang K-Fold, serta interpretasi koefisien dan R².
- Grafik data & garis regresi (garis dapat disembunyikan) dan grafik residu untuk memeriksa kecocokan model.
- Dataset simulasi dapat diatur ulang: jumlah data, skala noise, seed, serta bentuk hubungan lurus atau melengkung.
- Uji prediksi interaktif (slider + input angka) dengan peringatan ekstrapolasi di luar rentang data latih, plus prediksi batch untuk banyak nilai sekaligus.
- Tabel data dengan kolom prediksi, residu, dan jenis latih/uji; filter baris latih/uji; baris dengan error uji terbesar ditandai.
- Ekspor: dataset (CSV), hasil prediksi seluruh data (CSV), hasil batch (CSV), grafik (PNG), serta laporan model (TXT / salin ke papan klip).
- Data sendiri via unggah CSV, drag-and-drop, tempel teks, atau template kosong — pemisah koma/titik-koma/tab dan desimal titik/koma (Excel Indonesia) didukung; diproses langsung di browser, tanpa server.
- Mode gelap/terang (tersimpan lokal) dan tampilan cetak yang bersih.

## Struktur File

```
index.html          — halaman utama
css/style.css       — gaya tampilan
js/regression.js    — algoritma regresi linear (Least Squares, generik)
js/dataset.js       — pembuat dataset simulasi (PRNG ber-seed)
js/app.js           — logika antarmuka
README.md           — dokumentasi ini
```

## Mengembangkan ke Regresi Berganda (banyak variabel)

Fungsi inti `latihRegresi(X, y)` di `js/regression.js` sudah **generik**: `X` adalah array baris, tiap baris berisi satu atau lebih nilai fitur. Saat ini UI hanya memakai 1 variabel (duty cycle), tetapi untuk menambah variabel:

1. Sediakan data dengan lebih dari satu kolom input.
2. Bangun `X` sebagai array baris multi-kolom, mis. `[[duty, suhu], [duty, suhu], ...]`.
3. `latihRegresi` otomatis menyelesaikan normal equations untuk berapa pun jumlah variabel.

UI (form input, grafik) perlu disesuaikan untuk menampilkan multi-variabel.

## Publish ke GitHub Pages (langkah nanti)

1. Buat repository di GitHub, mis. `lab-regresi-mekatronika`.
2. Upload seluruh isi folder ini.
3. Di repository: **Settings → Pages → Branch: main → Save**.
4. Website tersedia di `https://<username>.github.io/lab-regresi-mekatronika/`.

## Catatan Dataset

Dataset demo adalah **data simulasi** (dibuat dengan PRNG ber-seed + noise), bukan hasil pengukuran nyata. Hal ini sudah diberi label pada website agar tidak menyesatkan.