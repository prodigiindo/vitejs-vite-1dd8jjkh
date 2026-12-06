import { supabase } from './supabase.js';
import './style.css';

// Telegram Mini App initialization
const telegramApp = window.Telegram?.WebApp;

if (telegramApp) {
  telegramApp.ready();
  telegramApp.expand();
}

const app = document.querySelector('#app');

let mode = 'login';
let authBusy = false;
let txBusy = false;
let editingTransactionId = null;
let currentUserId = null;
let transactions = [];
let renderToken = 0;
let cameraStream = null;

/* ---------- Helper ---------- */

function rupiah(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value || 0);
}

function escapeHTML(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;',
      }[char])
  );
}

function todayString() {
  return new Date().toLocaleDateString('en-CA');
}

/* ---------- Kategori ---------- */

const CATEGORY_RULES = [
  {
    name: 'Makanan',
    keywords: ['makan', 'resto', 'restoran', 'kopi', 'cafe', 'warung', 'minum'],
  },
  {
    name: 'Transportasi',
    keywords: [
      'bensin',
      'bbm',
      'parkir',
      'ojek',
      'grab',
      'gojek',
      'tol',
      'bus',
      'kereta',
    ],
  },
  {
    name: 'Belanja',
    keywords: [
      'belanja',
      'indomaret',
      'alfamart',
      'tokopedia',
      'shopee',
      'marketplace',
    ],
  },
  {
    name: 'Tagihan',
    keywords: ['listrik', 'air', 'internet', 'wifi', 'pulsa', 'tagihan'],
  },
  {
    name: 'Hiburan',
    keywords: ['game', 'bioskop', 'film', 'hiburan', 'spotify', 'netflix'],
  },
  {
    name: 'Kesehatan',
    keywords: ['obat', 'dokter', 'rumah sakit', 'klinik', 'apotek'],
  },
  {
    name: 'Pendidikan',
    keywords: ['sekolah', 'kuliah', 'buku', 'kursus', 'pendidikan'],
  },
].map((rule) => ({
  name: rule.name,
  // Cocokkan kata utuh agar "air" tidak cocok dengan "airport", dsb.
  patterns: rule.keywords.map((keyword) => new RegExp(`\\b${keyword}\\b`)),
}));

function getTransactionCategory(item) {
  const text = `${item.merchant || ''} ${item.description || ''}`.toLowerCase();

  const found = CATEGORY_RULES.find((rule) =>
    rule.patterns.some((pattern) => pattern.test(text))
  );

  return found ? found.name : 'Lainnya';
}

/* ---------- Auth ---------- */

function renderAuth() {
  app.innerHTML = `
    <main class="auth-page">
      <section class="auth-card">
        <div class="brand">
          <div class="brand-icon">F</div>
          <h1>FinSnap <span>AI</span></h1>
          <p>Smart Personal Finance Tracker</p>
        </div>

        <div class="auth-heading">
          <h2>${
            mode === 'login' ? 'Selamat datang kembali!' : 'Buat akun baru'
          }</h2>
          <p>${
            mode === 'login'
              ? 'Masuk untuk mengelola keuanganmu.'
              : 'Mulai kelola keuangan dengan lebih cerdas.'
          }</p>
        </div>

        <form id="auth-form">
          ${
            mode === 'signup'
              ? `
            <label for="name">Nama lengkap</label>
            <input id="name" name="name" type="text" placeholder="Nama kamu" autocomplete="name" required />
          `
              : ''
          }

          <label for="email">Alamat email</label>
          <input id="email" name="email" type="email" placeholder="nama@email.com" autocomplete="email" required />

          <label for="password">Password</label>
          <input id="password" name="password" type="password" minlength="8"
                 autocomplete="${
                   mode === 'login' ? 'current-password' : 'new-password'
                 }" required />

          <div id="message" class="message" role="status"></div>
          <button id="submit-btn" type="submit">
            ${mode === 'login' ? 'Masuk ke Akun' : 'Daftar Sekarang'}
          </button>
        </form>

        <div class="auth-switch">
          ${mode === 'login' ? 'Belum punya akun?' : 'Sudah punya akun?'}
          <button id="switch-btn" type="button">
            ${mode === 'login' ? 'Daftar' : 'Login'}
          </button>
        </div>

        <p class="privacy-note">Data keuanganmu hanya dapat diakses oleh akunmu.</p>
      </section>
    </main>
  `;

  document.querySelector('#switch-btn').onclick = () => {
    mode = mode === 'login' ? 'signup' : 'login';
    renderAuth();
  };

  document.querySelector('#auth-form').onsubmit = handleAuth;
}

async function handleAuth(event) {
  event.preventDefault();
  if (authBusy) return;

  authBusy = true;

  const form = new FormData(event.target);
  const email = form.get('email').trim();
  const password = form.get('password');
  const name = (form.get('name') || '').trim();

  const button = document.querySelector('#submit-btn');
  const message = document.querySelector('#message');

  button.disabled = true;
  button.textContent = 'Memproses...';
  message.className = 'message';
  message.textContent = '';

  try {
    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: { full_name: name },
        },
      });

      if (error) throw error;

      // Email sudah terdaftar: Supabase tidak mengirim error, tetapi identities kosong.
      if (data.user && data.user.identities?.length === 0) {
        throw new Error('Email ini sudah terdaftar. Silakan login.');
      }

      message.className = 'message success';
      message.textContent = data.session
        ? 'Akun berhasil dibuat!'
        : 'Pendaftaran berhasil! Silakan cek email untuk verifikasi akun.';
    } else {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) throw error;
      // Dashboard dirender oleh onAuthStateChange.
    }
  } catch (error) {
    message.className = 'message error';
    message.textContent = error.message;
  } finally {
    authBusy = false;

    const currentButton = document.querySelector('#submit-btn');
    if (currentButton) {
      currentButton.disabled = false;
      currentButton.textContent =
        mode === 'login' ? 'Masuk ke Akun' : 'Daftar Sekarang';
    }
  }
}

/* ---------- Dashboard ---------- */

async function renderDashboard(session) {
  app.innerHTML = `
    <main class="auth-page">
      <section class="auth-card" style="width: min(100%, 650px);">
        <div class="brand">
          <div class="brand-icon">F</div>
          <h1>FinSnap <span>AI</span></h1>
          <p>Smart Personal Finance Tracker</p>
        </div>

        <p style="text-align:center;">Halo, ${escapeHTML(
          session.user.email
        )}</p>

        <section class="analytics-section">
          <h2>Ringkasan Keuangan</h2>

          <div id="summary" class="summary-grid">
            Memuat ringkasan keuangan...
          </div>

          <div class="analytics-header">
            <div>
              <h2>Analitik Keuangan</h2>
              <p>Pantau kondisi keuanganmu.</p>
            </div>

            <select id="analytics-period">
              <option value="month">Bulan ini</option>
              <option value="week">7 hari terakhir</option>
            </select>
          </div>

          <div class="analytics-card">
            <h3>Arus Kas Harian</h3>
            <div id="daily-chart">Memuat grafik...</div>
          </div>

          <div class="analytics-card">
            <h3>Pengeluaran Berdasarkan Kategori</h3>
            <div id="category-chart">Memuat kategori...</div>
          </div>
        </section>

        
<section class="scan-card">
<h2>📸 AI Scan Receipt</h2>
<p>Foto struk belanja, biarkan AI membaca transaksinya.</p>

<button id="camera-open-btn" type="button">
  📷 Ambil Foto dengan Kamera
</button>

<div id="camera-container" hidden>
  <video
    id="camera-preview"
    autoplay
    playsinline
    muted
  ></video>

  <button id="camera-capture-btn" type="button">
    Ambil Foto
  </button>

  <button id="camera-cancel-btn" type="button">
    Tutup Kamera
  </button>
</div>

<p>Atau pilih foto dari galeri:</p>

<input
  id="receipt-file"
  type="file"
  accept="image/*"
/>

<button id="scan-btn" type="button">
  Scan Struk dengan AI
</button>

<div id="scan-message" class="message"></div>
</section>


        <h2>Tambah Transaksi</h2>

        <form id="transaction-form">
          <label for="type">Jenis transaksi</label>
          <select id="type" name="type" required>
            <option value="expense">Pengeluaran</option>
            <option value="income">Pemasukan</option>
          </select>

          <label for="amount">Nominal (Rp)</label>
          <input id="amount" name="amount" type="number" min="1" step="1" placeholder="Contoh: 50000" required />

          <label for="transaction_date">Tanggal</label>
          <input id="transaction_date" name="transaction_date" type="date" value="${todayString()}" required />

          <label for="merchant">Sumber / Tempat transaksi</label>
          <input id="merchant" name="merchant" type="text" placeholder="Contoh: Indomaret, Gaji, Tokopedia" />

          <label for="description">Keterangan</label>
          <input id="description" name="description" type="text" placeholder="Contoh: Beli kebutuhan harian" />

          <label for="payment_method">Metode pembayaran</label>
          <select id="payment_method" name="payment_method">
            <option value="">Pilih metode</option>
            <option value="Cash">Tunai</option>
            <option value="Transfer">Transfer bank</option>
            <option value="E-Wallet">E-Wallet</option>
            <option value="Debit">Kartu debit</option>
            <option value="Credit">Kartu kredit</option>
          </select>

          <div id="tx-message" class="message" role="status"></div>
          <button id="save-btn" type="submit">Simpan Transaksi</button>
          <button id="cancel-edit-btn" type="button" hidden>Batal Edit</button>
        </form>

        <hr style="margin:28px 0;" />

        <h2>Riwayat Transaksi</h2>
        <button id="export-btn" type="button">Ekspor ke Excel (CSV)</button>
        <div id="transaction-list">Memuat transaksi...</div>

        <button id="logout-btn" type="button" style="margin-top:24px;">Keluar</button>
      </section>
    </main>
  `;

  document.querySelector('#transaction-form').onsubmit = handleTransaction;
  document.querySelector('#cancel-edit-btn').onclick = cancelEdit;
  document.querySelector('#transaction-list').onclick = handleTransactionAction;
  document.querySelector('#scan-btn').onclick = () => handleReceiptScan();

document.querySelector('#camera-open-btn').onclick = openCamera;

document.querySelector('#camera-capture-btn').onclick = capturePhoto;

document.querySelector('#camera-cancel-btn').onclick = closeCamera;

  // Cukup hitung ulang dari data yang sudah dimuat, tidak perlu query lagi.
  document.querySelector('#analytics-period').onchange = () => {
    renderAnalytics(transactions);
  };

  document.querySelector('#logout-btn').onclick = async () => {
    const { error } = await supabase.auth.signOut();

    if (error) {
      alert(error.message);
      return;
    }

    mode = 'login';
    // Tampilan login dirender oleh onAuthStateChange (SIGNED_OUT).
  };

  await loadTransactions();
}


/* ---------- Kamera ---------- */

async function openCamera() {
  const container = document.querySelector('#camera-container');
  const video = document.querySelector('#camera-preview');
  const openButton = document.querySelector('#camera-open-btn');
  const message = document.querySelector('#scan-message');

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        'Kamera tidak didukung oleh browser atau Telegram di perangkat ini.'
      );
    }

    openButton.disabled = true;
    message.className = 'message';
    message.textContent = 'Membuka kamera...';

    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
      },
      audio: false,
    });

    video.srcObject = cameraStream;
    container.hidden = false;

    await video.play();

    message.textContent = '';
  } catch (error) {
    closeCamera();

    message.className = 'message error';
    message.textContent =
      'Gagal membuka kamera: ' + error.message;

    console.error('Camera error:', error);
  } finally {
    openButton.disabled = false;
  }
}

function closeCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
  }

  const video = document.querySelector('#camera-preview');
  const container = document.querySelector('#camera-container');

  if (video) video.srcObject = null;
  if (container) container.hidden = true;
}

async function capturePhoto() {
  const video = document.querySelector('#camera-preview');

  if (!video || !video.videoWidth || !video.videoHeight) {
    alert('Kamera belum siap. Silakan tunggu sebentar.');
    return;
  }

  const canvas = document.createElement('canvas');

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  const context = canvas.getContext('2d');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);

  canvas.toBlob(async (blob) => {
    if (!blob) {
      alert('Gagal mengambil foto. Silakan coba lagi.');
      return;
    }

    const photo = new File(
      [blob],
      `receipt-${Date.now()}.jpg`,
      { type: 'image/jpeg' }
    );

    closeCamera();

    // Foto langsung diteruskan ke proses AI Scan Receipt.
    await handleReceiptScan(photo);
  }, 'image/jpeg', 0.85);
}

/* ---------- Scan struk ---------- */

async function handleReceiptScan(selectedFile = null) {
  const fileInput = document.querySelector('#receipt-file');
  const button = document.querySelector('#scan-btn');
  const message = document.querySelector('#scan-message');

  const file = selectedFile || fileInput.files[0];

  if (!file) {
    message.className = 'message error';
    message.textContent = 'Pilih foto struk terlebih dahulu.';
    return;
  }

  if (!file.type.startsWith('image/')) {
    message.className = 'message error';
    message.textContent = 'File harus berupa gambar.';
    return;
  }

  if (file.size > 6 * 1024 * 1024) {
    message.className = 'message error';
    message.textContent = 'Ukuran foto maksimal 6 MB.';
    return;
  }

  button.disabled = true;
  button.textContent = 'AI sedang membaca...';
  message.className = 'message';
  message.textContent = '';

  try {
    const imageData = await new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Gagal membaca foto.'));

      reader.readAsDataURL(file);
    });

    const imageBase64 = imageData.split(',')[1];

    const { data, error } = await supabase.functions.invoke('scan-receipt', {
      body: {
        imageBase64,
        mimeType: file.type,
      },
    });

    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    if (!data?.transaction) {
      throw new Error('Respons AI tidak berisi data transaksi.');
    }

    const tx = data.transaction;

    // Masukkan hasil AI ke formulir transaksi.
    const form = document.querySelector('#transaction-form');

    form.elements.namedItem('type').value =
      tx.type === 'income' ? 'income' : 'expense';

    form.elements.namedItem('amount').value = tx.amount ?? '';

    if (tx.transaction_date) {
      form.elements.namedItem('transaction_date').value = tx.transaction_date;
    }

    form.elements.namedItem('merchant').value = tx.merchant || '';
    form.elements.namedItem('description').value = tx.description || '';

    const methods = ['Cash', 'Transfer', 'E-Wallet', 'Debit', 'Credit'];

    form.elements.namedItem('payment_method').value = methods.includes(
      tx.payment_method
    )
      ? tx.payment_method
      : '';

    message.className = 'message success';
    message.textContent = `Berhasil dibaca! Tingkat keyakinan AI: ${
      tx.confidence || 'tidak diketahui'
    }. Periksa formulir transaksi di bawah, lalu klik Simpan Transaksi.`;

    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    let detail = error.message;

    if (error.context) {
      try {
        const response = await error.context.json();
        detail += ' — ' + (response.error || JSON.stringify(response));
      } catch {
        detail += ' — Tidak bisa membaca detail respons server.';
      }
    }

    message.className = 'message error';
    message.textContent = 'Gagal membaca struk: ' + detail;

    console.error('Scan receipt error:', error);
  } finally {
    button.disabled = false;
    button.textContent = 'Scan Struk dengan AI';
  }
}

/* ---------- Analitik ---------- */

function renderAnalytics(items) {
  const periodSelect = document.querySelector('#analytics-period');
  const dailyChart = document.querySelector('#daily-chart');
  const categoryChart = document.querySelector('#category-chart');

  if (!periodSelect || !dailyChart || !categoryChart) return;

  const period = periodSelect.value;
  const now = new Date();

  const startDate = new Date(now);
  startDate.setHours(0, 0, 0, 0);

  if (period === 'week') {
    startDate.setDate(now.getDate() - 6);
  } else {
    startDate.setDate(1);
  }

  const filtered = items.filter((item) => {
    const date = new Date(`${item.transaction_date}T00:00:00`);
    return date >= startDate && date <= now;
  });

  // Arus kas harian.
  const dailyData = {};

  filtered.forEach((item) => {
    const date = item.transaction_date;

    if (!dailyData[date]) {
      dailyData[date] = { income: 0, expense: 0 };
    }

    if (item.type === 'income') {
      dailyData[date].income += Number(item.amount);
    } else {
      dailyData[date].expense += Number(item.amount);
    }
  });

  const dates = [];

  const cursor = new Date(startDate);
  cursor.setHours(0, 0, 0, 0);

  const endDate = new Date(now);
  endDate.setHours(0, 0, 0, 0);

  while (cursor <= endDate) {
    const year = cursor.getFullYear();
    const month = String(cursor.getMonth() + 1).padStart(2, '0');
    const day = String(cursor.getDate()).padStart(2, '0');

    const dateKey = `${year}-${month}-${day}`;

    dates.push(dateKey);

    if (!dailyData[dateKey]) {
      dailyData[dateKey] = {
        income: 0,
        expense: 0,
      };
    }

    cursor.setDate(cursor.getDate() + 1);
  }

  if (dates.length === 0) {
    dailyChart.innerHTML = '<p>Belum ada transaksi pada periode ini.</p>';
  } else {
    const maxValue = Math.max(
      1,
      ...dates.flatMap((date) => [
        dailyData[date].income,
        dailyData[date].expense,
      ])
    );

    dailyChart.innerHTML = `
<div class="chart-legend">
  <span><i class="legend-dot income-dot"></i> Pemasukan</span>
  <span><i class="legend-dot expense-dot"></i> Pengeluaran</span>
</div>

${dates
  .map((date) => {
    const data = dailyData[date];
    const incomeWidth = (data.income / maxValue) * 100;
    const expenseWidth = (data.expense / maxValue) * 100;

    return `
    <div class="chart-row">
      <div class="chart-date">
        ${new Date(`${date}T00:00:00`).toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'short',
        })}
      </div>

      <div class="chart-bars">
        <div class="chart-bar income-bar"
             style="width:${incomeWidth}%"></div>
        <div class="chart-bar expense-bar"
             style="width:${expenseWidth}%"></div>
      </div>

      <div class="chart-values">
        <span class="income-text">+${rupiah(data.income)}</span>
        <span class="expense-text">-${rupiah(data.expense)}</span>
      </div>
    </div>
  `;
  })
  .join('')}
`;
  }

  // Pengeluaran per kategori.
  const categories = {};

  filtered
    .filter((item) => item.type === 'expense')
    .forEach((item) => {
      const category = getTransactionCategory(item);
      categories[category] = (categories[category] || 0) + Number(item.amount);
    });

  const categoryEntries = Object.entries(categories).sort(
    (a, b) => b[1] - a[1]
  );

  if (categoryEntries.length === 0) {
    categoryChart.innerHTML = '<p>Belum ada pengeluaran pada periode ini.</p>';
  } else {
    const total = categoryEntries.reduce((sum, item) => sum + item[1], 0);

    categoryChart.innerHTML = categoryEntries
      .map(([name, amount]) => {
        const percentage = (amount / total) * 100;

        return `
        <div class="category-row">
          <div class="category-info">
            <strong>${escapeHTML(name)}</strong>
            <span>${rupiah(amount)}</span>
          </div>

          <div class="category-track">
            <div class="category-fill" style="width:${percentage}%"></div>
          </div>

          <small>${percentage.toFixed(1)}%</small>
        </div>
      `;
      })
      .join('');
  }
}

/* ---------- Data transaksi ---------- */

async function loadTransactions() {
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .order('transaction_date', { ascending: false })
    .order('created_at', { ascending: false });

  // Ambil elemen SETELAH await, karena DOM bisa saja sudah berganti.
  const summary = document.querySelector('#summary');
  const list = document.querySelector('#transaction-list');

  if (!summary || !list) return;

  if (error) {
    summary.textContent = 'Gagal memuat ringkasan: ' + error.message;
    list.textContent = 'Gagal memuat transaksi.';
    return;
  }

  transactions = data || [];

  const income = transactions
    .filter((item) => item.type === 'income')
    .reduce((total, item) => total + Number(item.amount), 0);

  const expense = transactions
    .filter((item) => item.type === 'expense')
    .reduce((total, item) => total + Number(item.amount), 0);

  const balance = income - expense;

  const expenseRatio = income > 0 ? ((expense / income) * 100).toFixed(1) : 0;

  summary.innerHTML = `
  <div class="summary-card income-summary">
    <span>Total Pemasukan</span>
    <strong>${rupiah(income)}</strong>
  </div>

  <div class="summary-card expense-summary">
    <span>Total Pengeluaran</span>
    <strong>${rupiah(expense)}</strong>
    <small>${expenseRatio}% dari pemasukan</small>
  </div>

  <div class="summary-card balance-summary">
    <span>Saldo Bersih</span>
    <strong>${rupiah(balance)}</strong>
  </div>

  <div class="summary-card count-summary">
    <span>Jumlah Transaksi</span>
    <strong>${transactions.length}</strong>
  </div>
`;

  renderAnalytics(transactions);

  if (transactions.length === 0) {
    list.innerHTML =
      '<p>Belum ada transaksi. Silakan tambahkan transaksi pertamamu.</p>';
    return;
  }

  list.innerHTML = transactions
    .map(
      (item) => `
  <div style="padding:12px 0; border-bottom:1px solid #ddd;">
    <strong>
      ${item.type === 'income' ? '🟢 Pemasukan' : '🔴 Pengeluaran'}
    </strong>

    <strong style="float:right;">${rupiah(item.amount)}</strong>

    <p style="margin:5px 0;">
      ${escapeHTML(item.merchant || item.description || 'Tanpa keterangan')}
    </p>

    <small>
      ${escapeHTML(item.transaction_date)} ·
      ${escapeHTML(item.payment_method || 'Metode tidak disebutkan')}
    </small>

    <div style="display:flex; gap:8px; margin-top:10px;">
      <button type="button" data-action="edit"
        data-id="${escapeHTML(item.id)}">Edit</button>

      <button type="button" data-action="delete"
        data-id="${escapeHTML(item.id)}">Hapus</button>
    </div>
  </div>
`
    )
    .join('');
}

function cancelEdit() {
  editingTransactionId = null;

  const form = document.querySelector('#transaction-form');
  form.reset();

  document.querySelector('#transaction_date').value = todayString();
  document.querySelector('#save-btn').textContent = 'Simpan Transaksi';
  document.querySelector('#cancel-edit-btn').hidden = true;

  const message = document.querySelector('#tx-message');
  message.textContent = '';
  message.className = 'message';
}

function exportTransactions() {
  if (transactions.length === 0) {
    alert('Belum ada transaksi untuk diekspor.');
    return;
  }

  const headers = [
    'Tanggal',
    'Jenis',
    'Nominal',
    'Merchant',
    'Keterangan',
    'Metode Pembayaran',
  ];

  const rows = transactions.map((item) => [
    item.transaction_date,
    item.type === 'income' ? 'Pemasukan' : 'Pengeluaran',
    item.amount,
    item.merchant || '',
    item.description || '',
    item.payment_method || '',
  ]);

  const escapeCSV = (value) => {
    let text = String(value ?? '');

    if (/^[\s]*[=+\-@]/.test(text)) {
      text = "'" + text;
    }

    return `"${text.replace(/"/g, '""')}"`;
  };

  const csv = [headers, ...rows]
    .map((row) => row.map(escapeCSV).join(';'))
    .join('\r\n');

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = `FinSnap-Laporan-${todayString()}.csv`;
  link.click();

  URL.revokeObjectURL(url);
}

function handleTransactionAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const id = button.dataset.id;
  const action = button.dataset.action;

  const item = transactions.find((tx) => String(tx.id) === id);
  if (!item) return;

  if (action === 'edit') {
    editingTransactionId = item.id;

    const form = document.querySelector('#transaction-form');

    form.elements.namedItem('type').value = item.type;
    form.elements.namedItem('amount').value = item.amount;
    form.elements.namedItem('transaction_date').value = item.transaction_date;
    form.elements.namedItem('merchant').value = item.merchant || '';
    form.elements.namedItem('description').value = item.description || '';
    form.elements.namedItem('payment_method').value = item.payment_method || '';

    document.querySelector('#save-btn').textContent = 'Perbarui Transaksi';
    document.querySelector('#cancel-edit-btn').hidden = false;

    document.querySelector('#tx-message').textContent = '';
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (action === 'delete') {
    deleteTransaction(id);
  }
}

async function deleteTransaction(id) {
  if (!confirm('Yakin ingin menghapus transaksi ini?')) return;

  const { data, error } = await supabase
    .from('transactions')
    .delete()
    .eq('id', id)
    .eq('user_id', currentUserId)
    .select('id')
    .maybeSingle();

  if (error) {
    alert('Gagal menghapus transaksi: ' + error.message);
    return;
  }

  if (!data) {
    alert('Transaksi tidak ditemukan atau tidak memiliki akses.');
    return;
  }

  if (String(editingTransactionId) === String(id)) {
    cancelEdit();
  }

  await loadTransactions();
  alert('Transaksi berhasil dihapus.');
}

async function handleTransaction(event) {
  event.preventDefault();
  if (txBusy) return;

  txBusy = true;

  const formElement = event.target;
  const form = new FormData(formElement);
  const button = document.querySelector('#save-btn');
  const message = document.querySelector('#tx-message');

  button.disabled = true;
  button.textContent = 'Menyimpan...';
  message.className = 'message';
  message.textContent = '';

  try {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError) throw userError;
    if (!user) throw new Error('Sesi login tidak ditemukan.');

    const amount = Number(form.get('amount'));

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Nominal harus lebih dari 0.');
    }

    const transaction = {
      type: form.get('type'),
      amount,
      transaction_date: form.get('transaction_date'),
      merchant: form.get('merchant').trim() || null,
      description: form.get('description').trim() || null,
      payment_method: form.get('payment_method') || null,
    };

    if (editingTransactionId) {
      const { data, error } = await supabase
        .from('transactions')
        .update(transaction)
        .eq('id', editingTransactionId)
        .eq('user_id', user.id)
        .select('id')
        .maybeSingle();

      if (error) throw error;
      if (!data)
        throw new Error(
          'Transaksi tidak ditemukan atau tidak dapat diperbarui.'
        );
    } else {
      const { error } = await supabase.from('transactions').insert({
        ...transaction,
        user_id: user.id,
        source: 'manual',
      });

      if (error) throw error;
    }

    editingTransactionId = null;
    formElement.reset();

    document.querySelector('#transaction_date').value = todayString();
    document.querySelector('#cancel-edit-btn').hidden = true;

    await loadTransactions();

    message.className = 'message success';
    message.textContent = 'Transaksi berhasil disimpan!';
  } catch (error) {
    message.className = 'message error';
    message.textContent = error.message;
  } finally {
    txBusy = false;
    button.disabled = false;
    button.textContent = editingTransactionId
      ? 'Perbarui Transaksi'
      : 'Simpan Transaksi';
  }
}

/* ---------- Render utama ---------- */

async function render() {
  const token = ++renderToken;

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  // Ada render yang lebih baru, abaikan hasil ini.
  if (token !== renderToken) return;

  if (error) {
    app.textContent = 'Gagal memeriksa sesi: ' + error.message;
    return;
  }

  if (!session) {
    currentUserId = null;
    renderAuth();
    return;
  }

  currentUserId = session.user.id;
  await renderDashboard(session);
  document.querySelector('#export-btn').onclick = exportTransactions;
}

supabase.auth.onAuthStateChange((event, session) => {
  const userId = session?.user?.id ?? null;

  // Supabase juga mengirim SIGNED_IN saat tab kembali aktif.
  // Render ulang hanya jika user benar-benar berubah, supaya form tidak ter-reset.
  if (event === 'SIGNED_OUT' && currentUserId !== null) {
    setTimeout(render, 0);
  } else if (event === 'SIGNED_IN' && userId !== currentUserId) {
    // setTimeout menghindari pemanggilan Supabase langsung di dalam callback (risiko deadlock).
    setTimeout(render, 0);
  }
});

render();
