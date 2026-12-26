/**
 * dataset.js
 * Dataset simulasi: Duty Cycle PWM -> Kecepatan Motor DC (RPM).
 * Data dihasilkan dengan PRNG ber-seed (mulberry32) sehingga nilainya
 * SELALU SAMA setiap halaman dibuka — penting agar demo konsisten.
 *
 * Model "fisis" yang disimulasikan:
 *  - Kecepatan motor DC kira-kira proporsional terhadap tegangan rata-rata,
 *    yang ditentukan oleh duty cycle PWM.
 *  - Ditambahkan noise pengukuran agar menyerupai data nyata.
 *
 * PENTING: DATA INI SIMULASI, BUKAN HASIL PENGUKURAN NYATA.
 */

function buatPRNG(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Menghasilkan dataset simulasi duty cycle -> RPM.
 * @param {number} jumlah jumlah titik data
 * @param {number} seed   angka pengacak (deterministik)
 * @param {object} [opsi]
 * @param {number} [opsi.skalaNoise=140] skala noise pengukuran.
 *        Nilai 0 = tanpa noise, makin besar makin berisik.
 * @param {"linear"|"melengkung"} [opsi.bentuk="linear"] bentuk hubungan
 *        "melengkung" sengaja dibuat non-linear agar keterbatasan
 *        regresi linear terlihat pada grafik residu.
 * @returns {{duty:number, rpm:number}[]}
 */
function buatDatasetSimulasi(jumlah = 60, seed = 42, opsi = {}) {
  const skalaNoise = isFinite(Number(opsi.skalaNoise)) ? Math.max(0, Number(opsi.skalaNoise)) : 140;
  const bentuk = opsi.bentuk === "melengkung" ? "melengkung" : "linear";
  const n = Math.max(2, Math.floor(Number(jumlah)) || 60);
  const acak = buatPRNG(seed);
  const data = [];
  for (let i = 0; i < n; i++) {
    // Duty cycle dari ~10% s.d. ~100% dengan variasi kecil
    const duty = 10 + (90 * i) / (n - 1) + (acak() - 0.5) * 2;
    // Noise pengukuran (distribusi mendekati normal; std ~ skalaNoise/2)
    const noise = (acak() + acak() + acak() - 1.5) * skalaNoise;
    let rpm;
    if (bentuk === "melengkung") {
      // Kurva naik melengkung: pada 100% tetap ~2900 RPM seperti mode linear.
      rpm = 12 * duty + 0.18 * duty * duty - 45 + noise;
    } else {
      // Kecepatan ~ 29.5 RPM per persen duty cycle, dengan offset kecil
      rpm = 29.5 * duty - 45 + noise;
    }
    data.push({
      duty: Math.round(duty * 10) / 10,
      rpm: Math.round(rpm * 10) / 10,
    });
  }
  return data;
}