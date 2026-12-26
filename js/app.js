/**
 * app.js — Logika antarmuka "Lab Regresi Mekatronika".
 * Website statis: semua komputasi (regresi linear, metrik, validasi silang,
 * prediksi, ekspor) dilakukan di browser dengan JavaScript, tanpa server.
 */

// ============================ STATE ============================
const state = {
  data: [],            // array objek { x, y }
  namaInput: "Duty Cycle (%)",
  namaOutput: "Kecepatan (RPM)",
  sumber: "simulasi",  // "simulasi" | "unggah"
  split: 0.8,          // porsi data latih
  model: null,         // hasil latihRegresi()
  pemisahan: null,     // { trainIdx: [], testIdx: [] }
  metrikLatih: null,
  metrikUji: null,
  cv: null,            // { k, folds, rataRata }
  hasilBatch: null,    // [{ x, y, ekstrapolasi }]
  chart: null,         // instance Chart.js data
  chartResidu: null,   // instance Chart.js residu
};

const MIN_DATA_CSV = 10;
const BATAS_FILE = 2 * 1024 * 1024; // 2 MB
const BATAS_BARIS = 5000;
const BATAS_BATCH = 1000;

// ============================ UTILITAS ============================
function el(id) {
  return document.getElementById(id);
}

function fmt(angka, desimal = 1) {
  return Number(angka).toLocaleString("id-ID", {
    maximumFractionDigits: desimal,
    minimumFractionDigits: 0,
  });
}

function minMax(angka) {
  let min = Infinity, max = -Infinity;
  for (const v of angka) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
}

function acakUrutan(panjang, acak = Math.random) {
  const idx = Array.from({ length: panjang }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(acak() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

function rngDariSeed(seed) {
  return typeof buatPRNG === "function" ? buatPRNG(seed) : Math.random;
}

function parseSeed(teks, cadangan = 42) {
  const n = parseInt(teks, 10);
  return Number.isFinite(n) ? n : cadangan;
}

function satuanOutput() {
  return state.sumber === "simulasi" ? " RPM" : "";
}

function teksOpsiTerpilih(selectEl) {
  if (!selectEl) return "";
  const opsi = selectEl.selectedOptions && selectEl.selectedOptions[0];
  return opsi ? opsi.textContent : selectEl.value;
}

function rentangSemuaX() {
  return state.data.length ? minMax(state.data.map((d) => d.x)) : { min: 0, max: 0 };
}

function rentangLatihX() {
  if (!state.pemisahan) return rentangSemuaX();
  return minMax(state.pemisahan.trainIdx.map((i) => state.data[i].x));
}

function diLuarRentangLatih(x) {
  const r = rentangLatihX();
  return x < r.min || x > r.max;
}

function interpretasiR2(r2) {
  if (!isFinite(r2)) return "R² tidak terdefinisi untuk data ini.";
  if (r2 < 0) return "Negatif: model lebih buruk daripada sekadar menebak nilai rata-rata pada data uji.";
  if (r2 >= 0.9) return "Sangat kuat: garis menjelaskan hampir seluruh variasi data.";
  if (r2 >= 0.7) return "Kuat: garis menjelaskan sebagian besar variasi data.";
  if (r2 >= 0.5) return "Sedang: masih banyak variasi yang belum dijelaskan.";
  if (r2 >= 0.3) return "Lemah: garis hanya menjelaskan sedikit variasi data.";
  return "Sangat lemah: hubungan linearnya nyaris tidak ada pada data uji.";
}

function interpretasiKorelasi(r) {
  if (!isFinite(r)) return "Korelasi tidak terdefinisi (salah satu variabel tetap).";
  const a = Math.abs(r);
  const arah = r >= 0 ? "naik" : "turun";
  const kuat = a >= 0.9 ? "sangat kuat" : a >= 0.7 ? "kuat" : a >= 0.5 ? "sedang" : a >= 0.3 ? "lemah" : "sangat lemah";
  return `Hubungan ${arah} yang ${kuat}. Korelasi bukan bukti sebab-akibat.`;
}

function formatPersamaan(model) {
  const a = fmt(model.intercept, 2);
  const b = model.koefisien[0];
  const tanda = b >= 0 ? "+" : "−";
  return `y = ${a} ${tanda} ${fmt(Math.abs(b), 2)} · x`;
}

function sesuaikanWarnaChart() {
  if (typeof Chart === "undefined") return;
  const gelap = document.documentElement.dataset.theme === "gelap";
  Chart.defaults.color = gelap ? "#e5e7eb" : "#374151";
  Chart.defaults.borderColor = gelap ? "#4b5563" : "#e5e7eb";
}

// ============================ DATASET ============================
function bacaKontrolSimulasi() {
  const jumlahEl = el("jumlahSimulasi");
  const noiseEl = el("noiseSimulasi");
  const seedEl = el("seedSimulasi");
  const bentukEl = el("bentukSimulasi");
  return {
    jumlah: jumlahEl ? Number(jumlahEl.value) : 60,
    skalaNoise: noiseEl ? Number(noiseEl.value) : 140,
    seed: seedEl ? parseSeed(seedEl.value, 42) : 42,
    bentuk: bentukEl && bentukEl.value === "melengkung" ? "melengkung" : "linear",
  };
}

function muatDatasetSimulasi(opsi = {}) {
  const data = buatDatasetSimulasi(
    opsi.jumlah ?? 60,
    opsi.seed ?? 42,
    { skalaNoise: opsi.skalaNoise ?? 140, bentuk: opsi.bentuk ?? "linear" }
  );
  state.data = data.map((d) => ({ x: d.duty, y: d.rpm }));
  state.namaInput = "Duty Cycle (%)";
  state.namaOutput = "Kecepatan (RPM)";
  state.sumber = "simulasi";
  resetHasilModel();
}

function resetHasilModel() {
  state.model = null;
  state.pemisahan = null;
  state.metrikLatih = null;
  state.metrikUji = null;
  state.cv = null;
  state.hasilBatch = null;

  const hasil = el("hasilPanel");
  if (hasil) hasil.hidden = true;
  const panelCV = el("panelCV");
  if (panelCV) panelCV.hidden = true;
  const panelBatch = el("panelBatch");
  if (panelBatch) panelBatch.hidden = true;
  const btnBatch = el("btnUnduhBatch");
  if (btnBatch) btnBatch.hidden = true;
  const batchBody = el("batchBody");
  if (batchBody) batchBody.innerHTML = "";
  const batchPesan = el("batchPesan");
  if (batchPesan) batchPesan.textContent = "";

  for (const id of ["btnUnduhPrediksi", "btnUnduhLaporan", "btnSalinLaporan"]) {
    const b = el(id);
    if (b) b.disabled = true;
  }
  nonaktifkanPrediksi();
  renderResiduChart();
}

function aktifkanEksporModel() {
  for (const id of ["btnUnduhPrediksi", "btnUnduhLaporan", "btnSalinLaporan"]) {
    const b = el(id);
    if (b) b.disabled = false;
  }
}

// ============================ RENDER ============================
function renderStatistik() {
  const elX = el("statistikX"), elY = el("statistikY");
  const labelX = el("statistikXLabel"), labelY = el("statistikYLabel");
  if (labelX) labelX.textContent = `Statistik ${state.namaInput} (x)`;
  if (labelY) labelY.textContent = `Statistik ${state.namaOutput} (y)`;
  if (!elX || !elY) return;

  const sx = statistikDeskriptif(state.data.map((d) => d.x));
  const sy = statistikDeskriptif(state.data.map((d) => d.y));
  const baris = (s) =>
    s
      ? `n=${s.jumlah} | min ${fmt(s.min)} | maks ${fmt(s.max)} | rata-rata ${fmt(s.mean)} | median ${fmt(s.median)} | simp. baku ${fmt(s.std)}`
      : "—";
  elX.textContent = baris(sx);
  elY.textContent = baris(sy);

  const r = korelasiPearson(state.data);
  const elR = el("korelasiText"), elRI = el("korelasiInterp");
  if (elR) elR.textContent = isFinite(r) ? fmt(r, 3) : "—";
  if (elRI) elRI.textContent = isFinite(r) ? interpretasiKorelasi(r) : "";
}

function renderTabel() {
  const tbody = el("tabelBody");
  if (!tbody) return;
  const filterEl = el("filterData");
  const filter = filterEl ? filterEl.value : "semua";

  const jenisByIdx = new Map();
  if (state.pemisahan) {
    state.pemisahan.trainIdx.forEach((i) => jenisByIdx.set(i, "Latih"));
    state.pemisahan.testIdx.forEach((i) => jenisByIdx.set(i, "Uji"));
  }

  // Cari baris data uji dengan error terbesar untuk ditandai.
  let idxErrorTerbesar = -1;
  let errorTerbesar = -1;
  const prediksiByIdx = state.data.map((d, i) => {
    if (!state.model) return null;
    const p = prediksiRegresi(state.model, [d.x]);
    if (jenisByIdx.get(i) === "Uji") {
      const err = Math.abs(d.y - p);
      if (err > errorTerbesar) { errorTerbesar = err; idxErrorTerbesar = i; }
    }
    return p;
  });

  tbody.innerHTML = "";
  let terlihat = 0;
  state.data.forEach((d, i) => {
    const jenis = jenisByIdx.get(i) || "—";
    const cocok = filter === "semua" || jenis.toLowerCase() === filter;
    if (cocok) terlihat++;

    const tr = document.createElement("tr");
    if (!cocok) tr.className = "baris-tersembunyi";
    if (i === idxErrorTerbesar) tr.classList.add("baris-error-terbesar");

    const sel = (teks) => {
      const td = document.createElement("td");
      td.textContent = teks;
      return td;
    };
    tr.appendChild(sel(fmt(d.x)));
    tr.appendChild(sel(fmt(d.y)));
    tr.appendChild(sel(prediksiByIdx[i] === null ? "—" : fmt(prediksiByIdx[i])));
    tr.appendChild(sel(prediksiByIdx[i] === null ? "—" : fmt(d.y - prediksiByIdx[i])));

    const tdJenis = document.createElement("td");
    if (state.model) {
      const badge = document.createElement("span");
      badge.className = "badge-jenis";
      badge.textContent = jenis;
      tdJenis.appendChild(badge);
    } else {
      tdJenis.textContent = "—";
    }
    tr.appendChild(tdJenis);
    tbody.appendChild(tr);
  });

  const elThX = el("thX"), elThY = el("thY"), elThBatch = el("thBatchX");
  if (elThX) elThX.textContent = state.namaInput;
  if (elThY) elThY.textContent = state.namaOutput;
  if (elThBatch) elThBatch.textContent = state.namaInput;

  const elJumlah = el("jumlahBarisText");
  if (elJumlah) {
    elJumlah.textContent = state.data.length
      ? `Menampilkan ${terlihat} dari ${state.data.length} baris.`
      : "";
  }
}

function renderInfoDataset() {
  if (state.sumber === "simulasi") {
    el("datasetBadge").textContent = "Dataset: data simulasi";
    el("datasetInfo").textContent =
      `${state.data.length} titik data simulasi hubungan duty cycle PWM dengan kecepatan motor DC (RPM). ` +
      "Data dilengkapi noise agar menyerupai hasil pengukuran nyata. Atur jumlah/noise/bentuknya pada panel di bawah bila ingin mencoba skenario lain.";
  } else {
    el("datasetBadge").textContent = "Dataset: data unggahan";
    el("datasetInfo").textContent =
      `${state.data.length} baris data dari CSV yang kamu unggah (${state.namaInput} → ${state.namaOutput}).`;
  }
  renderStatistik();
}

function renderChart() {
  const wrap = document.querySelector(".chart-wrap");
  if (typeof Chart === "undefined") {
    if (wrap && !wrap.querySelector(".chart-error")) {
      const p = document.createElement("p");
      p.className = "catatan chart-error";
      p.textContent =
        "Grafik tidak dapat dimuat — koneksi internet dibutuhkan untuk memuat pustaka Chart.js. Fitur lainnya tetap berfungsi.";
      wrap.appendChild(p);
    }
    return;
  }
  const canvas = el("chartData");
  if (!canvas) return;
  sesuaikanWarnaChart();
  const ctx = canvas.getContext("2d");
  const tampilkanGarisEl = el("chkGaris");
  const tampilkanGaris = !tampilkanGarisEl || tampilkanGarisEl.checked;

  const datasets = [];
  if (state.model && state.pemisahan) {
    const { trainIdx, testIdx } = state.pemisahan;
    datasets.push({
      label: "Data Latih",
      data: trainIdx.map((i) => ({ x: state.data[i].x, y: state.data[i].y })),
      backgroundColor: "rgba(37, 99, 235, 0.7)",
      pointRadius: 5,
      pointHoverRadius: 7,
    });
    datasets.push({
      label: "Data Uji",
      data: testIdx.map((i) => ({ x: state.data[i].x, y: state.data[i].y })),
      backgroundColor: "rgba(249, 115, 22, 0.85)",
      pointRadius: 5,
      pointHoverRadius: 7,
    });
    if (tampilkanGaris) {
      const { min: xmin, max: xmax } = rentangSemuaX();
      datasets.push({
        type: "line",
        label: "Garis Regresi",
        data: [
          { x: xmin, y: prediksiRegresi(state.model, [xmin]) },
          { x: xmax, y: prediksiRegresi(state.model, [xmax]) },
        ],
        borderColor: "rgba(220, 38, 38, 0.9)",
        borderWidth: 2.5,
        pointRadius: 0,
        fill: false,
      });
    }
  } else {
    datasets.push({
      label: "Data",
      data: state.data.map((d) => ({ x: d.x, y: d.y })),
      backgroundColor: "rgba(37, 99, 235, 0.7)",
      pointRadius: 5,
      pointHoverRadius: 7,
    });
  }

  if (state.chart) state.chart.destroy();
  state.chart = new Chart(ctx, {
    type: "scatter",
    data: { datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom" },
        tooltip: {
          callbacks: {
            label: (item) =>
              `${state.namaInput}: ${fmt(item.parsed.x)}  ->  ${state.namaOutput}: ${fmt(item.parsed.y)}`,
          },
        },
      },
      scales: {
        x: { title: { display: true, text: state.namaInput } },
        y: { title: { display: true, text: state.namaOutput } },
      },
    },
  });
}

function renderResiduChart() {
  const pesan = el("residuPesan");
  const canvas = el("chartResidu");
  if (!canvas) return;

  if (typeof Chart === "undefined") {
    if (pesan) {
      pesan.hidden = false;
      pesan.textContent =
        "Grafik residu tidak dapat dimuat — koneksi internet dibutuhkan untuk memuat pustaka Chart.js.";
    }
    return;
  }

  if (!state.model || !state.pemisahan) {
    if (state.chartResidu) { state.chartResidu.destroy(); state.chartResidu = null; }
    if (pesan) {
      pesan.hidden = false;
      pesan.textContent = "Latih model terlebih dahulu untuk melihat grafik residu.";
    }
    return;
  }
  if (pesan) pesan.hidden = true;

  sesuaikanWarnaChart();
  const titik = (idxs) =>
    idxs.map((i) => {
      const d = state.data[i];
      const p = prediksiRegresi(state.model, [d.x]);
      return { x: p, y: d.y - p };
    });
  const titikLatih = titik(state.pemisahan.trainIdx);
  const titikUji = titik(state.pemisahan.testIdx);
  const semuaPred = [...titikLatih, ...titikUji].map((t) => t.x);
  const { min: pmin, max: pmax } = minMax(semuaPred);

  const datasets = [
    {
      label: "Residu data latih",
      data: titikLatih,
      backgroundColor: "rgba(37, 99, 235, 0.7)",
      pointRadius: 5,
      pointHoverRadius: 7,
    },
    {
      label: "Residu data uji",
      data: titikUji,
      backgroundColor: "rgba(249, 115, 22, 0.85)",
      pointRadius: 5,
      pointHoverRadius: 7,
    },
    {
      type: "line",
      label: "Residu nol (ideal)",
      data: [{ x: pmin, y: 0 }, { x: pmax, y: 0 }],
      borderColor: "rgba(220, 38, 38, 0.9)",
      borderWidth: 2,
      borderDash: [6, 4],
      pointRadius: 0,
      fill: false,
    },
  ];

  if (state.chartResidu) state.chartResidu.destroy();
  state.chartResidu = new Chart(canvas.getContext("2d"), {
    type: "scatter",
    data: { datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom" },
        tooltip: {
          callbacks: {
            label: (item) =>
              item.dataset.label.includes("nol")
                ? "Residu ideal = 0"
                : `Prediksi: ${fmt(item.parsed.x)} -> residu: ${fmt(item.parsed.y)}`,
          },
        },
      },
      scales: {
        x: { title: { display: true, text: `Nilai prediksi ${state.namaOutput}` } },
        y: { title: { display: true, text: "Residu (aktual − prediksi)" } },
      },
    },
  });
}

function renderHasil(metrikUji, metrikLatih, nLatih, nUji) {
  const m = state.model;
  el("hasilPanel").hidden = false;
  el("rumusText").textContent = formatPersamaan(m);
  const b = m.koefisien[0];
  const arah = b >= 0 ? "naik" : "turun";
  el("interpretasiText").textContent =
    `Interpretasi koefisien (b = ${fmt(b, 2)}): setiap kenaikan 1 satuan ${state.namaInput}, ` +
    `${state.namaOutput} diprediksi ${arah} sebesar ${fmt(Math.abs(b), 2)} unit. ` +
    `Intercept a = ${fmt(m.intercept, 2)} adalah prediksi saat ${state.namaInput} = 0.`;

  el("r2Text").textContent = fmt(metrikUji.r2, 3);
  const elR2I = el("r2Interp");
  if (elR2I) elR2I.textContent = interpretasiR2(metrikUji.r2);
  el("rmseText").textContent = fmt(metrikUji.rmse, 1) + satuanOutput();
  el("maeText").textContent = fmt(metrikUji.mae, 1) + satuanOutput();
  el("r2LatihText").textContent = fmt(metrikLatih.r2, 3);
  el("rmseLatihText").textContent = fmt(metrikLatih.rmse, 1) + satuanOutput();
  el("maeLatihText").textContent = fmt(metrikLatih.mae, 1) + satuanOutput();
  el("biasText").textContent = fmt(metrikUji.bias, 1) + satuanOutput();
  const elBiasI = el("biasInterp");
  if (elBiasI) {
    const ambang = Math.max(1e-9, 0.05 * metrikUji.rmse);
    elBiasI.textContent =
      Math.abs(metrikUji.bias) <= ambang
        ? "Mendekati nol: tidak ada kecenderungan menebak terlalu tinggi/rendah."
        : metrikUji.bias > 0
          ? "Positif: model cenderung meremehkan nilai aktual."
          : "Negatif: model cenderung melebih-lebihkan nilai aktual.";
  }
  el("errorMaksText").textContent = fmt(metrikUji.errorMaks, 1) + satuanOutput();
  el("jumlahText").textContent = `${nLatih} latih / ${nUji} uji`;
}

function renderCV() {
  const panel = el("panelCV");
  const tbody = el("cvBody");
  if (!panel || !tbody) return;
  if (!state.cv) { panel.hidden = true; return; }

  panel.hidden = false;
  el("cvText").textContent =
    `K=${state.cv.k}: data diacak ber-seed lalu dibagi ${state.cv.k} lipatan. ` +
    "Setiap lipatan dipakai satu kali sebagai data uji, sisanya sebagai data latih. " +
    "Rata-ratanya adalah perkiraan kinerja model yang lebih stabil daripada satu kali pembagian.";
  el("cvRataText").textContent =
    `Rata-rata validasi silang: R² = ${fmt(state.cv.rataRata.r2, 3)}, ` +
    `RMSE = ${fmt(state.cv.rataRata.rmse, 1)}${satuanOutput()}, MAE = ${fmt(state.cv.rataRata.mae, 1)}${satuanOutput()}.`;

  tbody.innerHTML = "";
  for (const f of state.cv.folds) {
    const tr = document.createElement("tr");
    for (const teks of [String(f.fold), fmt(f.r2, 3), fmt(f.rmse, 1), fmt(f.mae, 1)]) {
      const td = document.createElement("td");
      td.textContent = teks;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
}

// ============================ PEMISAHAN & PELATIHAN ============================
function hitungMetrik(model, X, y) {
  return hitungMetrikModel(model, X, y);
}

function buatPemisahan(n, nLatih, metode, seed) {
  let trainIdx, testIdx;
  if (metode === "urut" || metode === "selang") {
    const terurut = Array.from({ length: n }, (_, i) => i)
      .sort((a, b) => state.data[a].x - state.data[b].x || a - b);
    if (metode === "urut") {
      trainIdx = terurut.slice(0, nLatih);
      testIdx = terurut.slice(nLatih);
    } else {
      const nUji = n - nLatih;
      const posisiUji = new Set();
      for (let j = 0; j < nUji; j++) {
        let pos = Math.floor(((j + 0.5) * n) / nUji);
        while (posisiUji.has(pos)) pos = (pos + 1) % n;
        posisiUji.add(pos);
      }
      trainIdx = terurut.filter((_, pos) => !posisiUji.has(pos));
      testIdx = terurut.filter((_, pos) => posisiUji.has(pos));
    }
  } else {
    const idx = acakUrutan(n, rngDariSeed(seed));
    trainIdx = idx.slice(0, nLatih);
    testIdx = idx.slice(nLatih);
  }
  return { trainIdx, testIdx };
}

function hitungValidasiSilang(kDiminta, seed) {
  const n = state.data.length;
  if (n < 3) return null;
  const k = Math.max(2, Math.min(Number(kDiminta) || 5, n));
  const idx = acakUrutan(n, rngDariSeed(seed + 12345));

  const folds = [];
  for (let f = 0; f < k; f++) {
    const awal = Math.floor((f * n) / k);
    const akhir = Math.floor(((f + 1) * n) / k);
    const testIdx = idx.slice(awal, akhir);
    const trainIdx = idx.slice(0, awal).concat(idx.slice(akhir));
    if (!testIdx.length || trainIdx.length < 2) continue;
    const modelFold = latihRegresi(
      trainIdx.map((i) => [state.data[i].x]),
      trainIdx.map((i) => state.data[i].y)
    );
    const m = hitungMetrikModel(
      modelFold,
      testIdx.map((i) => [state.data[i].x]),
      testIdx.map((i) => state.data[i].y)
    );
    folds.push({ fold: f + 1, r2: m.r2, rmse: m.rmse, mae: m.mae });
  }
  if (!folds.length) return null;
  const rata = (kunci) => folds.reduce((s, f) => s + f[kunci], 0) / folds.length;
  return {
    k,
    folds,
    rataRata: { r2: rata("r2"), rmse: rata("rmse"), mae: rata("mae") },
  };
}

function latihModel() {
  try {
    const n = state.data.length;
    if (n < 5) throw new Error("Data terlalu sedikit untuk melatih model (minimal 5 baris).");

    const metodeEl = el("metodePisah");
    const metode = metodeEl ? metodeEl.value : "acak";
    const seed = parseSeed(el("seedPisah") ? el("seedPisah").value : "42", 42);
    const kFold = el("selectKFold") ? Number(el("selectKFold").value) : 5;

    let nLatih = Math.round(n * state.split);
    nLatih = Math.max(2, Math.min(nLatih, n - 1));
    const { trainIdx, testIdx } = buatPemisahan(n, nLatih, metode, seed);
    if (!trainIdx.length || !testIdx.length) {
      throw new Error("Pemisahan menghasilkan data latih atau uji kosong — coba ubah porsi/metode pemisahan.");
    }

    const X = trainIdx.map((i) => [state.data[i].x]);
    const y = trainIdx.map((i) => state.data[i].y);
    state.model = latihRegresi(X, y);
    state.pemisahan = { trainIdx, testIdx };
    state.metrikLatih = hitungMetrikModel(state.model, X, y);
    state.metrikUji = hitungMetrikModel(
      state.model,
      testIdx.map((i) => [state.data[i].x]),
      testIdx.map((i) => state.data[i].y)
    );
    state.cv = hitungValidasiSilang(kFold, seed);
    state.hasilBatch = null;
    const panelBatch = el("panelBatch");
    if (panelBatch) panelBatch.hidden = true;
    const btnBatch = el("btnUnduhBatch");
    if (btnBatch) btnBatch.hidden = true;
    const batchBody = el("batchBody");
    if (batchBody) batchBody.innerHTML = "";

    const labelMetode = metodeEl ? ` (${teksOpsiTerpilih(metodeEl)}, seed ${seed})` : "";
    el("labPesan").textContent =
      `Model berhasil dilatih dari ${trainIdx.length} data latih dan diuji pada ${testIdx.length} data uji${labelMetode}.`;
    renderHasil(state.metrikUji, state.metrikLatih, trainIdx.length, testIdx.length);
    renderCV();
    renderChart();
    renderResiduChart();
    renderTabel();
    aktifkanPrediksi();
    aktifkanEksporModel();
  } catch (e) {
    el("labPesan").textContent = "Gagal melatih model: " + e.message;
  }
}

// ============================ PREDIKSI ============================
function aktifkanPrediksi() {
  el("prediksiCatatan").hidden = true;
  el("prediksiHasil").hidden = false;
  perbaruiPrediksi();
}

function nonaktifkanPrediksi() {
  const catatan = el("prediksiCatatan");
  const hasil = el("prediksiHasil");
  const peringatan = el("prediksiPeringatan");
  if (catatan) catatan.hidden = false;
  if (hasil) hasil.hidden = true;
  if (peringatan) peringatan.hidden = true;
}

function perbaruiPrediksi() {
  if (!state.model) return;
  const x = Number(el("prediksiInput").value);
  const hasilEl = el("prediksiHasil");
  const peringatanEl = el("prediksiPeringatan");
  if (!isFinite(x)) {
    hasilEl.textContent = "Masukkan angka yang valid untuk prediksi.";
    if (peringatanEl) peringatanEl.hidden = true;
    return;
  }
  const y = prediksiRegresi(state.model, [x]);
  hasilEl.textContent =
    `Prediksi: ${state.namaInput} = ${fmt(x)}  ->  ${state.namaOutput} ≈ ${fmt(y, 1)}${satuanOutput()}`;
  if (peringatanEl) {
    if (diLuarRentangLatih(x)) {
      const r = rentangLatihX();
      peringatanEl.textContent =
        `Nilai ini di luar rentang data latih (${fmt(r.min)}–${fmt(r.max)} ${state.namaInput}). ` +
        "Hasilnya ekstrapolasi dan kurang dapat dipercaya — hati-hati menggunakannya.";
      peringatanEl.hidden = false;
    } else {
      peringatanEl.hidden = true;
    }
  }
}

function setRentangSliderPrediksi() {
  if (!state.data.length) return;
  const { min: minX, max: maxX } = rentangSemuaX();
  const min = Math.floor(minX - 5);
  const max = Math.ceil(maxX + 5);
  const slider = el("prediksiSlider");
  slider.min = min;
  slider.max = max;
  slider.step = Math.max(0.1, (max - min) / 100);
  const tengah = Math.round(((min + max) / 2) * 2) / 2;
  slider.value = tengah;
  el("prediksiInput").value = tengah;
  el("prediksiSliderLabel").textContent = fmt(tengah);
  el("prediksiNamaLabel").textContent = state.namaInput;
}

function prediksiBatch() {
  const pesanEl = el("batchPesan");
  const tbody = el("batchBody");
  if (!state.model) {
    if (pesanEl) pesanEl.textContent = "Latih model terlebih dahulu sebelum prediksi batch.";
    return;
  }
  const teks = el("batchInput") ? el("batchInput").value : "";
  const token = teks.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean);
  if (!token.length) {
    if (pesanEl) pesanEl.textContent = "Masukkan minimal satu nilai input terlebih dahulu.";
    return;
  }
  const nilai = token.map(Number).filter((v) => isFinite(v));
  const tidakValid = token.length - nilai.length;
  const dipakai = nilai.slice(0, BATAS_BATCH);
  if (!dipakai.length) {
    if (pesanEl) pesanEl.textContent = "Tidak ada nilai angka yang valid pada daftar tersebut.";
    return;
  }

  state.hasilBatch = dipakai.map((x) => ({
    x,
    y: prediksiRegresi(state.model, [x]),
    ekstrapolasi: diLuarRentangLatih(x),
  }));

  tbody.innerHTML = "";
  for (const h of state.hasilBatch) {
    const tr = document.createElement("tr");
    for (const teksSel of [fmt(h.x), fmt(h.y, 1) + satuanOutput()]) {
      const td = document.createElement("td");
      td.textContent = teksSel;
      tr.appendChild(td);
    }
    const tdKet = document.createElement("td");
    tdKet.textContent = h.ekstrapolasi ? "Ekstrapolasi (di luar rentang latih)" : "Dalam rentang latih";
    tr.appendChild(tdKet);
    tbody.appendChild(tr);
  }
  el("panelBatch").hidden = false;
  el("btnUnduhBatch").hidden = false;
  const th = el("thBatchX");
  if (th) th.textContent = state.namaInput;
  if (pesanEl) {
    pesanEl.textContent =
      `Berhasil menghitung ${state.hasilBatch.length} prediksi.` +
      (nilai.length > BATAS_BATCH ? ` Hanya ${BATAS_BATCH} nilai pertama yang diproses.` : "") +
      (tidakValid ? ` ${tidakValid} nilai tidak valid diabaikan.` : "");
  }
}

// ============================ EKSPOR ============================
function unduhFile(namaFile, isi, tipe = "text/plain;charset=utf-8") {
  const blob = new Blob([isi], { type: tipe });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = namaFile;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvEscape(nilai) {
  const s = String(nilai ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function keCSV(barisArray) {
  return barisArray.map((baris) => baris.map(csvEscape).join(",")).join("\n") + "\n";
}

function namaBertanggal(akar) {
  return `${akar}-${new Date().toISOString().slice(0, 10)}`;
}

function pesanEkspor(teks) {
  const e = el("eksporPesan");
  if (e) e.textContent = teks;
}

function unduhDatasetCSV() {
  const isi = keCSV([
    [state.namaInput, state.namaOutput],
    ...state.data.map((d) => [d.x, d.y]),
  ]);
  unduhFile(`${namaBertanggal("dataset")}.csv`, isi, "text/csv;charset=utf-8");
  pesanEkspor(`Dataset (${state.data.length} baris) berhasil diunduh sebagai CSV.`);
}

function unduhHasilPrediksiCSV() {
  if (!state.model || !state.pemisahan) {
    pesanEkspor("Latih model terlebih dahulu untuk mengunduh hasil prediksi.");
    return;
  }
  const jenis = new Map();
  state.pemisahan.trainIdx.forEach((i) => jenis.set(i, "latih"));
  state.pemisahan.testIdx.forEach((i) => jenis.set(i, "uji"));
  const isi = keCSV([
    [state.namaInput, state.namaOutput + " (aktual)", state.namaOutput + " (prediksi)", "residu", "jenis_data"],
    ...state.data.map((d, i) => {
      const p = prediksiRegresi(state.model, [d.x]);
      return [d.x, d.y, Math.round(p * 1000) / 1000, Math.round((d.y - p) * 1000) / 1000, jenis.get(i) || ""];
    }),
  ]);
  unduhFile(`${namaBertanggal("hasil-prediksi")}.csv`, isi, "text/csv;charset=utf-8");
  pesanEkspor("Hasil prediksi untuk seluruh data berhasil diunduh sebagai CSV.");
}

function unduhBatchCSV() {
  if (!state.hasilBatch || !state.hasilBatch.length) {
    const e = el("batchPesan");
    if (e) e.textContent = "Hitung prediksi batch terlebih dahulu.";
    return;
  }
  const isi = keCSV([
    [state.namaInput, state.namaOutput + " (prediksi)", "keterangan"],
    ...state.hasilBatch.map((h) => [
      h.x,
      Math.round(h.y * 1000) / 1000,
      h.ekstrapolasi ? "ekstrapolasi" : "dalam rentang latih",
    ]),
  ]);
  unduhFile(`${namaBertanggal("prediksi-batch")}.csv`, isi, "text/csv;charset=utf-8");
  const e = el("batchPesan");
  if (e) e.textContent = "Hasil prediksi batch berhasil diunduh sebagai CSV.";
}

function unduhTemplateCSV() {
  const isi = keCSV([
    ["duty_cycle", "rpm"],
    [20, 560], [30, 845], [40, 1150], [50, 1425], [60, 1730],
    [70, 2010], [80, 2320], [90, 2605], [100, 2900], [55, 1580],
  ]);
  unduhFile("contoh-dataset.csv", isi, "text/csv;charset=utf-8");
  const e = el("uploadPesan");
  if (e) e.textContent = "Template CSV berhasil diunduh. Isi dengan datamu (minimal 10 baris angka), lalu unggah kembali.";
}

function buatLaporanTeks() {
  if (!state.model || !state.metrikUji || !state.metrikLatih) return "";
  const m = state.model;
  const metodeEl = el("metodePisah");
  const labelMetode = teksOpsiTerpilih(metodeEl) || "-";
  const seed = el("seedPisah") ? el("seedPisah").value : "42";
  const r = korelasiPearson(state.data);
  const sx = statistikDeskriptif(state.data.map((d) => d.x));
  const sy = statistikDeskriptif(state.data.map((d) => d.y));
  const xPred = Number(el("prediksiInput") ? el("prediksiInput").value : NaN);
  const contohPred = isFinite(xPred) ? prediksiRegresi(m, [xPred]) : NaN;

  const garis = [
    "LAPORAN MODEL — Lab Regresi Mekatronika",
    `Dibuat: ${new Date().toLocaleString("id-ID")}`,
    "",
    "DATASET",
    `- Sumber: ${state.sumber === "simulasi" ? "data simulasi (bukan pengukuran nyata)" : "file CSV unggahan pengguna"}`,
    `- Jumlah data: ${state.data.length} baris`,
    `- Input (x): ${state.namaInput}`,
    `- Output (y): ${state.namaOutput}`,
    sx ? `- Rentang x: ${fmt(sx.min)} – ${fmt(sx.max)} (rata-rata ${fmt(sx.mean)}, median ${fmt(sx.median)})` : "",
    sy ? `- Rentang y: ${fmt(sy.min)} – ${fmt(sy.max)} (rata-rata ${fmt(sy.mean)}, median ${fmt(sy.median)})` : "",
    isFinite(r) ? `- Korelasi Pearson r = ${fmt(r, 3)} (${interpretasiKorelasi(r)})` : "",
    "",
    "PELATIHAN",
    `- Porsi data latih: ${Math.round(state.split * 100)}% (${state.pemisahan.trainIdx.length} latih / ${state.pemisahan.testIdx.length} uji)`,
    `- Metode pemisahan: ${labelMetode} (seed ${seed})`,
    "",
    "MODEL",
    `- Persamaan: ${formatPersamaan(m)}`,
    `- Intercept a = ${fmt(m.intercept, 2)}; koefisien b = ${fmt(m.koefisien[0], 2)}`,
    `- Interpretasi: setiap kenaikan 1 satuan ${state.namaInput} memprediksi perubahan ${state.namaOutput} sebesar ${fmt(m.koefisien[0], 2)} unit.`,
    "",
    "METRIK DATA LATIH",
    `- R² = ${fmt(state.metrikLatih.r2, 3)}`,
    `- RMSE = ${fmt(state.metrikLatih.rmse, 1)}${satuanOutput()}`,
    `- MAE = ${fmt(state.metrikLatih.mae, 1)}${satuanOutput()}`,
    "",
    "METRIK DATA UJI",
    `- R² = ${fmt(state.metrikUji.r2, 3)} (${interpretasiR2(state.metrikUji.r2)})`,
    `- RMSE = ${fmt(state.metrikUji.rmse, 1)}${satuanOutput()}`,
    `- MAE = ${fmt(state.metrikUji.mae, 1)}${satuanOutput()}`,
    `- Bias (rata-rata residu) = ${fmt(state.metrikUji.bias, 1)}${satuanOutput()}`,
    `- Error terbesar = ${fmt(state.metrikUji.errorMaks, 1)}${satuanOutput()}`,
  ];

  if (state.cv) {
    garis.push(
      "",
      `VALIDASI SILANG ${state.cv.k}-FOLD`,
      `- R² rata-rata = ${fmt(state.cv.rataRata.r2, 3)}`,
      `- RMSE rata-rata = ${fmt(state.cv.rataRata.rmse, 1)}${satuanOutput()}`,
      `- MAE rata-rata = ${fmt(state.cv.rataRata.mae, 1)}${satuanOutput()}`,
      ...state.cv.folds.map(
        (f) => `- Fold ${f.fold}: R² ${fmt(f.r2, 3)}, RMSE ${fmt(f.rmse, 1)}, MAE ${fmt(f.mae, 1)}`
      )
    );
  }

  if (isFinite(contohPred)) {
    garis.push(
      "",
      "CONTOH PREDIKSI",
      `- ${state.namaInput} = ${fmt(xPred)} -> ${state.namaOutput} ≈ ${fmt(contohPred, 1)}${satuanOutput()}` +
        (diLuarRentangLatih(xPred) ? " (ekstrapolasi, di luar rentang data latih)" : "")
    );
  }

  garis.push(
    "",
    "Catatan: korelasi dan regresi linear hanya menggambarkan hubungan pada data ini; bukan bukti sebab-akibat."
  );
  return garis.filter((g) => g !== "").join("\n");
}

function unduhLaporan() {
  const laporan = buatLaporanTeks();
  if (!laporan) {
    pesanEkspor("Latih model terlebih dahulu untuk mengunduh laporan.");
    return;
  }
  unduhFile(`${namaBertanggal("laporan-model")}.txt`, laporan);
  pesanEkspor("Laporan model berhasil diunduh.");
}

async function salinLaporan() {
  const laporan = buatLaporanTeks();
  if (!laporan) {
    pesanEkspor("Latih model terlebih dahulu untuk menyalin laporan.");
    return;
  }
  try {
    await navigator.clipboard.writeText(laporan);
    pesanEkspor("Laporan model berhasil disalin ke papan klip.");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = laporan;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let berhasil = false;
    try { berhasil = document.execCommand("copy"); } catch { berhasil = false; }
    ta.remove();
    pesanEkspor(berhasil ? "Laporan model berhasil disalin ke papan klip." : "Gagal menyalin otomatis — gunakan tombol unduh laporan.");
  }
}

function unduhChartPNG() {
  if (typeof Chart === "undefined" || !state.chart) {
    pesanEkspor("Grafik belum tersedia (pustaka Chart.js gagal dimuat atau model belum dilatih).");
    return;
  }
  const a = document.createElement("a");
  a.href = state.chart.toBase64Image("image/png", 1);
  a.download = `${namaBertanggal("grafik-regresi")}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  pesanEkspor("Grafik data & garis regresi berhasil diunduh sebagai PNG.");
}

// ============================ UNGGAH CSV ============================
function normalisasiAngka(teks, delim) {
  let s = String(teks).trim().replace(/\s/g, "");
  if (delim !== ",") s = s.replace(",", ".");
  return s;
}

function parseCSV(teks) {
  if (typeof teks !== "string" || !teks.trim()) {
    throw new Error("file kosong atau tidak berisi teks CSV.");
  }
  const baris = teks.split(/\r?\n/).map((b) => b.trim()).filter((b) => b.length > 0);
  if (baris.length < 2) throw new Error("file terlalu sedikit baris (perlu judul dan baris data).");

  // Deteksi pemisah berdasarkan jumlah kemunculannya pada baris pertama.
  let delim = ",";
  let kemunculanTerbanyak = -1;
  for (const k of [",", ";", "\t"]) {
    const jumlah = baris[0].split(k).length - 1;
    if (jumlah > kemunculanTerbanyak) { kemunculanTerbanyak = jumlah; delim = k; }
  }

  const kolomPertamaBaris = baris[0].split(delim).map((c) => c.trim());
  const angkaPertama = Number(normalisasiAngka(kolomPertamaBaris[0] ?? "", delim));
  const angkaKedua = kolomPertamaBaris.length > 1
    ? Number(normalisasiAngka(kolomPertamaBaris[1], delim))
    : NaN;
  const adaJudul = kolomPertamaBaris[0] === "" || !isFinite(angkaPertama) || !isFinite(angkaKedua);
  const mulai = adaJudul ? 1 : 0;
  const namaX = adaJudul && kolomPertamaBaris[0] ? kolomPertamaBaris[0].slice(0, 60) : "Variabel X (kolom 1)";
  const namaY = adaJudul && kolomPertamaBaris[1] ? kolomPertamaBaris[1].slice(0, 60) : "Variabel Y (kolom 2)";

  const xs = [], ys = [];
  for (let i = mulai; i < baris.length; i++) {
    const parts = baris[i].split(delim);
    if (parts.length < 2) {
      throw new Error(`baris ke-${i + 1} hanya berisi satu kolom — pastikan setiap baris berisi dua kolom angka.`);
    }
    const x = Number(normalisasiAngka(parts[0], delim));
    const y = Number(normalisasiAngka(parts[1], delim));
    if (!isFinite(x) || !isFinite(y)) {
      throw new Error(`baris ke-${i + 1} tidak valid — pastikan setiap baris berisi dua kolom angka.`);
    }
    xs.push(x);
    ys.push(y);
    if (xs.length > BATAS_BARIS) {
      throw new Error(`data terlalu banyak (maksimal ${BATAS_BARIS} baris). Persempit file CSV kamu.`);
    }
  }
  if (xs.length < MIN_DATA_CSV) {
    throw new Error(`data terlalu sedikit (minimal ${MIN_DATA_CSV} baris angka; ditemukan ${xs.length}).`);
  }
  return { xs, ys, namaX, namaY };
}

function muatDataCSV(teks, labelSumber) {
  const { xs, ys, namaX, namaY } = parseCSV(teks);
  state.data = xs.map((x, i) => ({ x, y: ys[i] }));
  state.namaInput = namaX;
  state.namaOutput = namaY;
  state.sumber = "unggah";
  state.model = null;
  state.pemisahan = null;
  resetHasilModel();

  el("labPesan").textContent = "";
  el("btnReset").hidden = false;
  el("uploadPesan").textContent =
    `Berhasil memuat ${state.data.length} baris dari ${labelSumber}. Klik "Latih Model" di bagian Lab.`;

  renderTabel();
  renderInfoDataset();
  renderChart();
  setRentangSliderPrediksi();
  el("lab").scrollIntoView({ behavior: "smooth" });
}

function handleUpload(file) {
  if (!file) return;
  if (file.size > BATAS_FILE) {
    el("uploadPesan").textContent =
      `Gagal memuat file: ukuran ${(file.size / 1024 / 1024).toFixed(1)} MB melebihi batas 2 MB.`;
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      muatDataCSV(reader.result, `"${file.name}"`);
    } catch (e) {
      el("uploadPesan").textContent = "Gagal memuat file: " + e.message;
    }
  };
  reader.onerror = () => {
    el("uploadPesan").textContent = "Gagal membaca file.";
  };
  reader.readAsText(file);
}

function kembaliKeSimulasi() {
  muatDatasetSimulasi(bacaKontrolSimulasi());
  el("labPesan").textContent = "";
  el("uploadPesan").textContent = "";
  el("btnReset").hidden = true;
  el("fileInput").value = "";
  const tempel = el("tempelData");
  if (tempel) tempel.value = "";
  renderTabel();
  renderInfoDataset();
  renderChart();
  setRentangSliderPrediksi();
}

// ============================ TEMA ============================
function terapkanTema(tema, simpan = true, gambarUlang = true) {
  document.documentElement.dataset.theme = tema;
  const btn = el("btnTema");
  if (btn) {
    btn.textContent = tema === "gelap" ? "Mode terang" : "Mode gelap";
    btn.setAttribute("aria-pressed", tema === "gelap" ? "true" : "false");
  }
  if (simpan) {
    try { localStorage.setItem("labTema", tema); } catch { /* penyimpanan tidak tersedia */ }
  }
  if (gambarUlang) {
    renderChart();
    renderResiduChart();
  }
}

function siapkanTemaAwal() {
  let tema = null;
  try { tema = localStorage.getItem("labTema"); } catch { tema = null; }
  if (tema !== "gelap" && tema !== "terang") {
    tema = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "gelap"
      : "terang";
  }
  terapkanTema(tema, false, false);
}

// ============================ INISIALISASI ============================
function init() {
  siapkanTemaAwal();
  muatDatasetSimulasi();
  renderTabel();
  renderInfoDataset();
  renderChart();
  setRentangSliderPrediksi();
  nonaktifkanPrediksi();

  // Tema
  const btnTema = el("btnTema");
  if (btnTema) {
    btnTema.addEventListener("click", () => {
      const sekarang = document.documentElement.dataset.theme === "gelap" ? "terang" : "gelap";
      terapkanTema(sekarang, true, true);
    });
  }

  // Slider porsi data latih
  const splitRange = el("splitRange");
  splitRange.addEventListener("input", () => {
    state.split = Number(splitRange.value) / 100;
    el("splitLabel").textContent = `${splitRange.value}%`;
  });
  splitRange.addEventListener("change", () => {
    if (state.model) latihModel();
  });

  // Metode pemisahan, seed, K-fold, garis regresi
  const metodePisah = el("metodePisah");
  if (metodePisah) {
    metodePisah.addEventListener("change", () => { if (state.model) latihModel(); });
  }
  const seedPisah = el("seedPisah");
  if (seedPisah) {
    seedPisah.addEventListener("change", () => { if (state.model) latihModel(); });
  }
  const btnSeedAcak = el("btnSeedAcak");
  if (btnSeedAcak) {
    btnSeedAcak.addEventListener("click", () => {
      if (seedPisah) seedPisah.value = 1 + Math.floor(Math.random() * 100000);
    });
  }
  const selectKFold = el("selectKFold");
  if (selectKFold) {
    selectKFold.addEventListener("change", () => { if (state.model) latihModel(); });
  }
  const chkGaris = el("chkGaris");
  if (chkGaris) {
    chkGaris.addEventListener("change", renderChart);
  }

  el("btnLatih").addEventListener("click", latihModel);

  // Kontrol dataset simulasi
  const jumlahSimulasi = el("jumlahSimulasi");
  if (jumlahSimulasi) {
    jumlahSimulasi.addEventListener("input", () => {
      el("jumlahSimulasiLabel").textContent = fmt(Number(jumlahSimulasi.value), 0);
    });
  }
  const noiseSimulasi = el("noiseSimulasi");
  if (noiseSimulasi) {
    noiseSimulasi.addEventListener("input", () => {
      el("noiseSimulasiLabel").textContent = fmt(Number(noiseSimulasi.value), 0);
    });
  }
  const btnSimulasiBaru = el("btnSimulasiBaru");
  if (btnSimulasiBaru) {
    btnSimulasiBaru.addEventListener("click", () => {
      kembaliKeSimulasi();
      el("labPesan").textContent =
        "Dataset simulasi baru dibuat dari pengaturan di panel simulasi. Klik \"Latih Model\" untuk melatih ulang.";
    });
  }

  // Filter tabel
  const filterData = el("filterData");
  if (filterData) filterData.addEventListener("change", renderTabel);

  // Prediksi satuan & batch
  const slider = el("prediksiSlider");
  const input = el("prediksiInput");
  slider.addEventListener("input", () => {
    input.value = slider.value;
    el("prediksiSliderLabel").textContent = fmt(Number(slider.value));
    perbaruiPrediksi();
  });
  input.addEventListener("input", () => {
    const v = Number(input.value);
    if (isFinite(v)) {
      slider.value = Math.min(Math.max(v, Number(slider.min)), Number(slider.max));
      el("prediksiSliderLabel").textContent = fmt(v);
    }
    perbaruiPrediksi();
  });
  const btnBatch = el("btnPrediksiBatch");
  if (btnBatch) btnBatch.addEventListener("click", prediksiBatch);
  const btnUnduhBatch = el("btnUnduhBatch");
  if (btnUnduhBatch) btnUnduhBatch.addEventListener("click", unduhBatchCSV);

  // Ekspor
  const wiringEkspor = [
    ["btnUnduhDataset", unduhDatasetCSV],
    ["btnUnduhPrediksi", unduhHasilPrediksiCSV],
    ["btnUnduhLaporan", unduhLaporan],
    ["btnSalinLaporan", salinLaporan],
    ["btnUnduhChart", unduhChartPNG],
  ];
  for (const [id, fn] of wiringEkspor) {
    const b = el(id);
    if (b) b.addEventListener("click", fn);
  }

  // Unggah CSV: input file, drag-and-drop, tempel teks, template, reset
  el("fileInput").addEventListener("change", (ev) => {
    const file = ev.target.files[0];
    if (file) handleUpload(file);
  });

  const zona = el("zonaUnggah");
  if (zona) {
    zona.addEventListener("click", () => el("fileInput").click());
    zona.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        el("fileInput").click();
      }
    });
    for (const evName of ["dragenter", "dragover"]) {
      zona.addEventListener(evName, (ev) => {
        ev.preventDefault();
        zona.classList.add("drag-aktif");
      });
    }
    zona.addEventListener("dragleave", () => zona.classList.remove("drag-aktif"));
    zona.addEventListener("drop", (ev) => {
      ev.preventDefault();
      zona.classList.remove("drag-aktif");
      const file = ev.dataTransfer && ev.dataTransfer.files ? ev.dataTransfer.files[0] : null;
      if (file) handleUpload(file);
    });
  }

  const btnTempel = el("btnTempel");
  if (btnTempel) {
    btnTempel.addEventListener("click", () => {
      const teks = el("tempelData") ? el("tempelData").value : "";
      if (!teks.trim()) {
        el("uploadPesan").textContent = "Tempel data CSV terlebih dahulu pada kotak teks.";
        return;
      }
      try {
        muatDataCSV(teks, "data tempelan");
      } catch (e) {
        el("uploadPesan").textContent = "Gagal memuat data tempelan: " + e.message;
      }
    });
  }

  const btnTemplate = el("btnUnduhTemplate");
  if (btnTemplate) btnTemplate.addEventListener("click", unduhTemplateCSV);

  el("btnReset").addEventListener("click", kembaliKeSimulasi);
}

document.addEventListener("DOMContentLoaded", init);
