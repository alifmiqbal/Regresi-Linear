/**
 * regression.js
 * Algoritma regresi linear menggunakan metode Least Squares (normal equations).
 * Ditulis secara GENERIK sehingga mendukung regresi sederhana (1 variabel input)
 * maupun regresi berganda (banyak variabel input) tanpa mengubah algoritma.
 */

/**
 * Menyelesaikan sistem persamaan linear A·x = b dengan eliminasi Gauss
 * + pivoting parsial.
 * @param {number[][]} A matriks n×n
 * @param {number[]}   b vektor n
 * @returns {number[]} vektor solusi n
 */
function solveLinearSystem(A, b) {
  const n = A.length;
  const M = A.map((row, i) => row.concat(b[i]));
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) {
      throw new Error("Sistem persamaan tidak dapat diselesaikan (matriks singular).");
    }
    const tmp = M[col]; M[col] = M[pivot]; M[pivot] = tmp;
    for (let r = col + 1; r < n; r++) {
      const faktor = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= faktor * M[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let jumlah = M[i][n];
    for (let j = i + 1; j < n; j++) jumlah -= M[i][j] * x[j];
    x[i] = jumlah / M[i][i];
  }
  return x;
}

/**
 * Melatih model regresi linear.
 * @param {number[][]} X data latih; tiap baris = array nilai variabel input
 *                        (panjang baris = jumlah fitur, boleh 1 atau lebih)
 * @param {number[]}   y nilai output yang diharapkan
 * @returns {{intercept:number, koefisien:number[], r2:number, rmse:number, mae:number}}
 */
function latihRegresi(X, y) {
  if (!Array.isArray(X) || !Array.isArray(y) || X.length !== y.length || X.length < 2) {
    throw new Error("Data latih tidak valid (minimal 2 baris; X dan y harus sepanjangan).");
  }
  const jumlahFitur = Array.isArray(X[0]) ? X[0].length : 0;
  const bentukValid =
    jumlahFitur > 0 &&
    X.every((row) => Array.isArray(row) && row.length === jumlahFitur && row.every((v) => isFinite(Number(v)))) &&
    y.every((v) => isFinite(Number(v)));
  if (!bentukValid) {
    throw new Error("Data latih tidak valid (semua nilai harus berupa angka dan tiap baris fitur harus sama panjang).");
  }
  // Tambahkan kolom intercept (nilai 1) di depan setiap baris
  const M = X.map((row) => [1, ...row]);
  const p = M[0].length; // 1 (intercept) + jumlah fitur

  // Bentuk normal equations: (M^T · M) · beta = M^T · y
  const ATA = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) {
      let s = 0;
      for (let k = 0; k < M.length; k++) s += M[k][i] * M[k][j];
      ATA[i][j] = s;
    }
  }
  const ATy = new Array(p).fill(0);
  for (let i = 0; i < p; i++) {
    let s = 0;
    for (let k = 0; k < M.length; k++) s += M[k][i] * y[k];
    ATy[i] = s;
  }

  const beta = solveLinearSystem(ATA, ATy);

  // Metrik pada data latih
  let ssRes = 0, ssTot = 0, absSum = 0;
  const yMean = y.reduce((a, b) => a + b, 0) / y.length;
  for (let k = 0; k < y.length; k++) {
    let pred = 0;
    for (let i = 0; i < p; i++) pred += M[k][i] * beta[i];
    const e = y[k] - pred;
    ssRes += e * e;
    absSum += Math.abs(e);
    ssTot += (y[k] - yMean) ** 2;
  }
  const n = y.length;
  return {
    intercept: beta[0],
    koefisien: beta.slice(1),
    r2: ssTot === 0 ? 1 : 1 - ssRes / ssTot,
    rmse: Math.sqrt(ssRes / n),
    mae: absSum / n,
  };
}

/**
 * Memprediksi output untuk satu baris data input baru.
 * @param {object}   model hasil latihRegresi()
 * @param {number[]} xBaru array nilai variabel input (sepanjang koefisien)
 * @returns {number} prediksi
 */
function prediksiRegresi(model, xBaru) {
  if (!model || !Array.isArray(model.koefisien) || !Array.isArray(xBaru) || xBaru.length !== model.koefisien.length) {
    throw new Error("Jumlah nilai input tidak cocok dengan model.");
  }
  let y = model.intercept;
  for (let i = 0; i < model.koefisien.length; i++) y += model.koefisien[i] * xBaru[i];
  return y;
}

/**
 * Menghitung metrik model (R2, RMSE, MAE, bias, error maksimum)
 * pada sekumpulan data tertentu.
 * @param {object} model hasil latihRegresi()
 * @param {number[][]} X baris fitur
 * @param {number[]} y nilai aktual
 */
function hitungMetrikModel(model, X, y) {
  if (!Array.isArray(X) || !Array.isArray(y) || X.length !== y.length || y.length < 1) {
    throw new Error("Data metrik tidak valid.");
  }
  let ssRes = 0, ssTot = 0, absSum = 0, biasSum = 0, errorMaks = 0;
  const yMean = y.reduce((a, b) => a + b, 0) / y.length;
  for (let k = 0; k < y.length; k++) {
    const e = y[k] - prediksiRegresi(model, X[k]);
    ssRes += e * e;
    absSum += Math.abs(e);
    biasSum += e; // positif: model cenderung meremehkan (underpredict)
    errorMaks = Math.max(errorMaks, Math.abs(e));
    ssTot += (y[k] - yMean) ** 2;
  }
  return {
    rmse: Math.sqrt(ssRes / y.length),
    mae: absSum / y.length,
    r2: ssTot === 0 ? (ssRes === 0 ? 1 : 0) : 1 - ssRes / ssTot,
    bias: biasSum / y.length,
    errorMaks,
  };
}

/**
 * Korelasi Pearson antara x dan y. Nilai -1 s.d. 1:
 * mendekati 1 = naik kuat, mendekati -1 = turun kuat, mendekati 0 = lemah.
 * @param {{x:number, y:number}[]} data
 */
function korelasiPearson(data) {
  if (!Array.isArray(data) || data.length < 2) return NaN;
  const mx = data.reduce((s, d) => s + d.x, 0) / data.length;
  const my = data.reduce((s, d) => s + d.y, 0) / data.length;
  let sxy = 0, sxx = 0, syy = 0;
  for (const d of data) {
    sxy += (d.x - mx) * (d.y - my);
    sxx += (d.x - mx) ** 2;
    syy += (d.y - my) ** 2;
  }
  if (sxx === 0 || syy === 0) return NaN;
  return sxy / Math.sqrt(sxx * syy);
}

/**
 * Statistik deskriptif satu kolom angka.
 * @param {number[]} angka
 * @returns {{min:number,max:number,mean:number,median:number,std:number,jumlah:number}|null}
 */
function statistikDeskriptif(angka) {
  const bersih = (angka || []).filter((v) => isFinite(Number(v))).map(Number);
  if (!bersih.length) return null;
  const urut = [...bersih].sort((a, b) => a - b);
  const mean = bersih.reduce((s, v) => s + v, 0) / bersih.length;
  const tengah = Math.floor(urut.length / 2);
  const median = urut.length % 2 ? urut[tengah] : (urut[tengah - 1] + urut[tengah]) / 2;
  const varians = bersih.reduce((s, v) => s + (v - mean) ** 2, 0) / bersih.length;
  return {
    jumlah: bersih.length,
    min: urut[0],
    max: urut[urut.length - 1],
    mean,
    median,
    std: Math.sqrt(varians),
  };
}