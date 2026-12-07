import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { jsPDF } from 'https://esm.sh/jspdf@2.5.2';
import autoTable from 'https://esm.sh/jspdf-autotable@3.8.4';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './supabase-config.js';
import { initKelola } from './kelola.js?v=20261207';

const MAX_STAGES = 12;
const BASE_STAGES = 8;
const RECORDS_PER_PAGE = 20;
let kelola;

const configured = Boolean(
  SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY &&
  !SUPABASE_URL.includes('YOUR-PROJECT') &&
  !SUPABASE_PUBLISHABLE_KEY.includes('REPLACE_WITH_YOUR_KEY')
);

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const state = {
  supabase: null, user: null, jenjang: [], kamar: [], santri: [], periods: [], stages: [],
  selectedStudent: null, editingStudentId: null, currentView: 'dashboard',
  role: null, issuePage: 0, issueRequest: 0, dashboardRequest: 0,
  issueStudent: null, issueReports: [], issueTableReady: false, issuePhotoObjectUrl: null,
  reportSettings: { id: 1, nama_dayah: "Dayah Ruhul Qur’ani", alamat: '', kontak: '', judul_laporan: 'REKAPITULASI LAUNDRY SANTRI', logo_dayah_data: null, logo_laundry_data: null, nama_direktur: '', jabatan_direktur: 'Direktur Badan Usaha Dayah Ruhul Qur’ani', kata_direktur: 'Kebersihan dan kerapian adalah bagian dari pelayanan. Semoga setiap ikhtiar memudahkan santri dalam menuntut ilmu.', foto_direktur_data: null },
  defaultDayahLogoData: null,
  loginTransitionInProgress: false
};
const fmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const fmtInt = new Intl.NumberFormat('id-ID');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function initials(value) {
  return String(value || '?').trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase();
}
function periodLabel(period) {
  return period ? `Periode ${Number(period.nomor_periode)}` : 'Periode belum dipilih';
}
function nextPeriodNumber() {
  return state.periods.reduce((max, item) => Math.max(max, Number(item.nomor_periode) || 0), 0) + 1;
}
function dateLabel(value) {
  if (!value) return 'Tanggal belum diatur';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}
function shortDate(value) {
  if (!value) return '-';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}

// Jadwal laundry SILAS hanya pada hari Minggu dan Kamis.
function parseLocalDate(value) {
  if (!value) return null;
  const parts = String(value).split('-').map(Number);
  if (parts.length !== 3 || parts.some(part => !Number.isFinite(part))) return null;
  const [year, month, day] = parts;
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}
function toLocalISODate(date) {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function isLaundryDay(date) {
  return Boolean(date) && [0, 4].includes(date.getDay()); // Minggu = 0, Kamis = 4
}
function generateLaundrySchedule(startDateValue, totalStages = 8) {
  const startDate = parseLocalDate(startDateValue);
  if (!isLaundryDay(startDate)) return [];
  const schedule = [{ nomor_tahap: 1, tanggal_laundry: toLocalISODate(startDate) }];
  const cursor = new Date(startDate);
  while (schedule.length < totalStages) {
    cursor.setDate(cursor.getDate() + 1);
    if (isLaundryDay(cursor)) {
      schedule.push({ nomor_tahap: schedule.length + 1, tanggal_laundry: toLocalISODate(cursor) });
    }
  }
  return schedule;
}
function weekdayLabel(value) {
  const date = parseLocalDate(value);
  return date ? date.toLocaleDateString('id-ID', { weekday: 'long' }) : '';
}
function renderStageSchedulePreview() {
  const numberInput = $('#stageNumber');
  const dateInput = $('#stageDate');
  const periodInput = $('#stagePeriod');
  if (!numberInput || !dateInput || !periodInput) return;

  let preview = $('#stageSchedulePreview');
  if (!preview) {
    preview = document.createElement('div');
    preview.id = 'stageSchedulePreview';
    preview.className = 'notice-box';
    preview.style.gridColumn = '1 / -1';
    preview.style.width = '100%';
    preview.style.marginTop = '12px';
    const form = $('#stageForm');
    const message = $('#stageMessage');
    if (form && message && message.parentElement === form) form.insertBefore(preview, message);
    else if (form) form.appendChild(preview);
    else {
      const anchor = dateInput.closest('.field') || dateInput.parentElement;
      if (anchor) anchor.insertAdjacentElement('afterend', preview);
    }
  }

  const periodId = periodInput.value;
  const nomor = Number(numberInput.value);
  const tanggal = dateInput.value;
  const hasStageOne = state.stages.some(stage => stage.periode_id === periodId && Number(stage.nomor_tahap) === 1);
  if (nomor !== 1) {
    if (tanggal && !hasStageOne && periodId) {
      preview.hidden = false;
      preview.innerHTML = '<strong>Jadwal otomatis Tahap 1–8</strong><p>Mulai dengan memilih Tahap 1. Setelah tanggal Tahap 1 disimpan, tanggal Tahap 2 sampai Tahap 8 akan dibuat otomatis mengikuti jadwal Minggu dan Kamis.</p>';
    } else preview.hidden = true;
    return;
  }
  if (!tanggal) {
    preview.hidden = true;
    preview.innerHTML = '';
    return;
  }

  const schedule = generateLaundrySchedule(tanggal);
  preview.hidden = false;
  if (!schedule.length) {
    preview.innerHTML = '<strong>Tanggal belum sesuai jadwal</strong><p>Tanggal Tahap 1 harus jatuh pada hari Minggu atau Kamis. Pilih salah satu tanggal tersebut agar sistem dapat menghitung Tahap 2–8.</p>';
    return;
  }

  const existingStages = state.stages.filter(stage => stage.periode_id === periodId);
  const conflict = existingStages.find(stage => {
    const expected = schedule.find(item => item.nomor_tahap === Number(stage.nomor_tahap));
    return expected && expected.tanggal_laundry !== stage.tanggal_laundry;
  });
  const warning = conflict
    ? `<p><strong>Perhatian:</strong> Tahap ${Number(conflict.nomor_tahap)} sudah memiliki tanggal berbeda (${escapeHtml(dateLabel(conflict.tanggal_laundry))}). Sistem tidak akan mengubah jadwal yang sudah tersimpan.</p>`
    : '<p>Setelah Tahap 1 disimpan, sistem akan membuat semua tahap yang belum ada. Jadwal yang sudah tersimpan tidak akan ditimpa.</p>';
  preview.innerHTML = `<strong>Pratinjau jadwal otomatis · 8 tahap</strong>${warning}<div class="period-stages">${schedule.map(item => `<div class="period-stage"><strong>Tahap ${item.nomor_tahap}</strong><small>${escapeHtml(weekdayLabel(item.tanggal_laundry))}</small><small>${escapeHtml(dateLabel(item.tanggal_laundry))}</small></div>`).join('')}</div>`;
}
function getToastStack() {
  let stack = document.getElementById('toastContainer') || document.getElementById('toastStack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toastContainer';
    document.body.appendChild(stack);
  }

  // Gunakan satu kelas utama agar gaya notifikasi baru konsisten.
  stack.className = 'toast-stack';
  stack.setAttribute('aria-live', 'polite');
  stack.setAttribute('aria-relevant', 'additions');
  return stack;
}

/**
 * Pemanggilan yang dipakai di seluruh aplikasi:
 * showToast(pesan, tipe, judulOpsional)
 * Contoh: showToast('Catatan berhasil disimpan.', 'success', 'Laundry tersimpan')
 */
function showToast(message, type = 'info', title = '') {
  const stack = getToastStack();
  const allowedTypes = ['success', 'error', 'warning', 'info'];
  const kind = allowedTypes.includes(type) ? type : 'info';
  const defaults = {
    success: { title: 'Berhasil', icon: '✓' },
    error: { title: 'Gagal', icon: '×' },
    warning: { title: 'Perhatian', icon: '!' },
    info: { title: 'Informasi', icon: 'i' }
  };
  const config = defaults[kind];

  const toast = document.createElement('section');
  toast.className = `toast-card toast-${kind}`;
  toast.setAttribute('role', kind === 'error' ? 'alert' : 'status');

  const icon = document.createElement('div');
  icon.className = 'toast-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = config.icon;

  const body = document.createElement('div');
  body.className = 'toast-body';

  const heading = document.createElement('p');
  heading.className = 'toast-title';
  heading.textContent = title || config.title;

  const text = document.createElement('p');
  text.className = 'toast-text';
  text.textContent = String(message ?? '');

  const close = document.createElement('button');
  close.className = 'toast-close';
  close.type = 'button';
  close.setAttribute('aria-label', 'Tutup notifikasi');
  close.textContent = '×';

  body.append(heading, text);
  toast.append(icon, body, close);
  stack.appendChild(toast);

  let removed = false;
  let timerId;
  const removeToast = () => {
    if (removed) return;
    removed = true;
    window.clearTimeout(timerId);
    toast.classList.add('toast-leaving');
    window.setTimeout(() => toast.remove(), 260);
  };

  close.addEventListener('click', removeToast);
  timerId = window.setTimeout(removeToast, 4800);
  return toast;
}
function showMessage(selector, message, type = 'info') {
  const el = $(selector);
  if (!el) return;
  el.textContent = message;
  el.className = `inline-message form-alert ${type}`;

  // Pesan validasi/error juga tampil sebagai toast agar mudah terlihat di HP.
  if (type === 'error') showToast(message, 'error', 'Periksa kembali');
}
function hideMessage(selector) {
  const el = $(selector);
  if (el) { el.textContent = ''; el.className = 'inline-message hidden'; }
}
function friendlyError(error) {
  const message = error?.message || 'Terjadi kesalahan yang tidak diketahui.';
  if (/duplicate key|already exists|unique constraint/i.test(message)) return 'Data dengan NIS tersebut atau catatan untuk santri dan tahap ini sudah ada.';
  if (/row-level security|permission denied|not allowed/i.test(message)) return 'Akses ditolak oleh aturan keamanan Supabase. Periksa login dan kebijakan RLS.';
  if (/invalid login credentials/i.test(message)) return 'Email atau password salah.';
  if (/email not confirmed/i.test(message)) return 'Email akun belum dikonfirmasi. Minta administrator mengaktifkan akun di Supabase.';
  if (/failed to fetch|network/i.test(message)) return 'Tidak dapat terhubung ke Supabase. Periksa internet dan konfigurasi project.';
  return message;
}
function setBusy(button, busy, busyText = 'Memproses…') {
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner"></span> ${busyText}`;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) button.innerHTML = button.dataset.originalText;
    delete button.dataset.originalText;
  }
}
function setView(view) {
  const validViews = ['dashboard', 'input', 'santri', 'tahap', 'laporan', 'masalah', 'pengaturan'];
  if (!validViews.includes(view)) view = 'dashboard';
  if (!canOpen(view)) return;
  $('#mobileMore').open = false;
  state.currentView = view;
  $$('.view-section').forEach(section => section.classList.toggle('hidden', section.id !== `view-${view}`));
  $$('.nav-item').forEach(item => {
    const active = item.dataset.view === view;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  $('#mobileMore').classList.toggle('has-current', Boolean($('#mobileMore .nav-item.active')));
  window.scrollTo(0, 0);
  const names = {dashboard:'Dashboard', input:'Input laundry', santri:'Data santri', tahap:'Periode & tahap', laporan:'Laporan', masalah:'Laporan masalah', pengaturan:'Pengaturan laporan'};
  $('#pageBreadcrumb').textContent = names[view] || 'Dashboard';
  $('#sidebar')?.classList.remove('open');
  if (view === 'santri') renderStudents();
  if (view === 'dashboard') renderDashboard();
  if (view === 'masalah') loadIssueReports();
}
function showAuth() {
  document.body.classList.remove('app-authenticated');
  const authScreen = $('#authScreen');
  authScreen.classList.remove('hidden', 'is-tearing', 'is-door-opening');
  $('#appShell').classList.add('hidden');
  $('#configWarning').classList.add('hidden');

  delete document.body.dataset.role;
}

function showApp() {
  document.body.classList.add('app-authenticated');
  $('#authScreen').classList.add('hidden');
  $('#authScreen').classList.remove('is-door-opening', 'is-tearing');
  $('#appShell').classList.remove('hidden');
  $('#userEmail').textContent = state.user?.email || 'Petugas';
  $('#configWarning').classList.add('hidden');
}

async function initializeSilasApp() {
  try { state.defaultDayahLogoData = await imageUrlToDataUrl('./assets/logo-ruhul-qurani.png'); } catch (error) { console.warn('Logo default tidak dapat dimuat', error); }
  state.supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  wireEvents();
  const { data, error } = await state.supabase.auth.getSession();
  if (error) console.warn(error);
  if (data?.session?.user) {
    state.user = data.session.user;
    showApp();
    await refreshAll();
  } else showAuth();
  state.supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user) {
      state.user = session.user;
      if (state.loginTransitionInProgress) return;
      showApp();
      // Jalankan query setelah callback auth selesai untuk menghindari auth-lock.
      window.setTimeout(() => refreshAll(), 0);
    } else {
      state.user = null;
      state.role = null;
      state.dashboardRequest++;
      state.issueRequest++;
      state.santri = [];
      state.periods = [];
      state.stages = [];
      state.issueReports = [];
      state.selectedStudent = null;
      state.issueStudent = null;
      setView('dashboard');
      showAuth();
    }
  });
}

function wireEvents() {
  $('#loginForm').addEventListener('submit', onLogin);
  $('#logoutBtn').addEventListener('click', async () => {
    const { error } = await state.supabase.auth.signOut();
    if (error) showToast(friendlyError(error), 'error');
    else showToast('Kamu sudah keluar.', 'success');
  });
  const mobileMore = $('#mobileMore');
  document.addEventListener('click', event => {
    if (mobileMore.open && !mobileMore.contains(event.target)) mobileMore.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !mobileMore.open) return;
    mobileMore.open = false;
    mobileMore.querySelector('summary').focus();
  });
  $$('.nav-item').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
  $$('[data-goto]').forEach(button => button.addEventListener('click', () => setView(button.dataset.goto)));
  $('#mobileMenuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#inputPeriod').addEventListener('change', () => { populateStageSelect(); loadStageRecords(); });
  $('#inputStage').addEventListener('change', loadStageRecords);
  $('#stageRecordsBody').addEventListener('click', onLaundryRecordAction);
  $('#recordSearch').addEventListener('input', () => { state.recordPage = 0; renderRecords(); });
  $('#recordPrev').addEventListener('click', () => { state.recordPage--; renderRecords(); });
  $('#recordNext').addEventListener('click', () => { state.recordPage++; renderRecords(); });
  kelola = initKelola({ state, $, escapeHtml, showToast, friendlyError, setBusy, refreshAll, reloadRecords: async () => { await loadStageRecords(); await renderDashboard(); } });
  $('#studentSearch').addEventListener('input', onStudentSearch);
  $('#studentSearch').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') $('#studentSuggestions').classList.add('hidden');
  });
  $('#laundryForm').addEventListener('submit', onSaveLaundry);
  $('#lastSaved').addEventListener('click', onLaundryRecordAction);
  $('#changeStageBtn').addEventListener('click', () => setStagePicker($('#stagePicker').classList.contains('hidden')));
  $('#inputStage').addEventListener('change', updateStageSummary);
  $('#studentSearch').addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const found = $$('#studentSuggestions [data-student-id]');
    if (state.selectedStudent) $('#weightInput').focus();
    else if (found.length === 1) selectStudent(found[0].dataset.studentId);
  });
  $('#weightInput').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); $('#piecesInput').focus(); }
  });

  // Jumlah pakaian wajib diisi dengan bilangan bulat minimal 1 potong.
  const piecesInput = $('#piecesInput');
  if (piecesInput) {
    piecesInput.required = true;
    piecesInput.min = '1';
    piecesInput.max = '100000';
    piecesInput.step = '1';
    piecesInput.inputMode = 'numeric';
  }

  $('#laundryForm').addEventListener('reset', () => {
    window.setTimeout(() => {
      state.selectedStudent = null;
      $('#studentBio').classList.add('hidden');
      $('#studentSuggestions').classList.add('hidden');
      hideMessage('#laundryMessage');
      populateStageSelect();
    }, 0);
  });
  $('#showStudentFormBtn').addEventListener('click', () => openStudentForm());
  $('#cancelStudentFormBtn').addEventListener('click', closeStudentForm);
  $('#cancelStudentFormBtn2').addEventListener('click', closeStudentForm);
  $('#studentForm').addEventListener('submit', onSaveStudent);
  $('#studentLevel').addEventListener('change', () => populateRoomSelect());
  $('#studentFilter').addEventListener('input', renderStudents);
  $('#studentLevelFilter').addEventListener('change', renderStudents);
  $('#studentsBody').addEventListener('click', onStudentTableAction);
  $('#periodForm').addEventListener('submit', onCreatePeriod);
  $('#stageForm').addEventListener('submit', onCreateStage);
  ['#stageNumber', '#stagePeriod'].forEach(selector => $(selector).addEventListener('change', renderStageSchedulePreview));
  $('#stageDate').addEventListener('input', renderStageSchedulePreview);
  $('#stageDate').addEventListener('change', renderStageSchedulePreview);
  renderStageSchedulePreview();
  $('#periodsList').addEventListener('click', onPeriodListAction);
  $('#directorPhotoFile').addEventListener('change', onDirectorPhotoChange);
  $('#clearDirectorPhotoBtn').addEventListener('click', () => {
    state.reportSettings.foto_direktur_data = null;
    $('#directorPhotoFile').value = '';
    renderDirectorPhotoPreview();
    renderDirectorCard();
  });
  $('#reportForm').addEventListener('submit', onGenerateReport);
  $('#issueForm').addEventListener('submit', onSaveIssueReport);
  $('#issueStudentSearch').addEventListener('input', onIssueStudentSearch);
  $('#issueStudentSearch').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') $('#issueStudentSuggestions').classList.add('hidden');
  });
  $('#issueStudentSuggestions').addEventListener('click', onIssueStudentSuggestionClick);
  $('#issuePhoto').addEventListener('change', onIssuePhotoChange);
  $('#clearIssuePhotoBtn').addEventListener('click', clearIssuePhoto);
  $('#issueForm').addEventListener('reset', () => {
    window.setTimeout(() => {
      state.issueStudent = null;
      $('#issueStudentBio').classList.add('hidden');
      $('#issueStudentSuggestions').classList.add('hidden');
      $('#issuePhoto').value = '';
      clearIssuePhotoPreviewOnly();
      $('#issueDate').value = localDateInputValue();
      hideMessage('#issueMessage');
    }, 0);
  });
  $('#issueReportsList').addEventListener('click', onIssueReportsAction);
  $('#issueFilters').addEventListener('submit', event => {
    event.preventDefault();
    state.issuePage = 0;
    loadIssueReports();
  });
  $('#issueFilters').addEventListener('change', () => {
    state.issuePage = 0;
    loadIssueReports();
  });
  for (const [id, direction] of [['#issuePrev', -1], ['#issueNext', 1]]) {
    $(id).addEventListener('click', () => {
      state.issuePage = Math.max(0, state.issuePage + direction);
      loadIssueReports();
    });
  }
  $('#reportPeriod').addEventListener('change', previewReport);
  $('#refreshIssueReportsBtn').addEventListener('click', () => loadIssueReports());
  $('#issueDate').value = localDateInputValue();
  $('#reportSettingsForm').addEventListener('submit', onSaveReportSettings);
  ['#settingDayahName','#settingAddress','#settingContact','#settingReportTitle'].forEach(sel => $(sel).addEventListener('input', updateReportSettingsPreview));
  $('#laundryLogoFile').addEventListener('change', event => onLogoFileChange(event, 'logo_laundry_data'));
  $('#dayahLogoFile').addEventListener('change', event => onLogoFileChange(event, 'logo_dayah_data'));
  $('#clearLaundryLogoBtn').addEventListener('click', () => { state.reportSettings.logo_laundry_data = null; $('#laundryLogoFile').value = ''; renderReportLogoPreviews(); });
  $('#clearDayahLogoBtn').addEventListener('click', () => { state.reportSettings.logo_dayah_data = null; $('#dayahLogoFile').value = ''; renderReportLogoPreviews(); });
  $('#resetReportSettingsBtn').addEventListener('click', resetReportSettingsForm);
}

async function onLogin(event) {
  event.preventDefault();
  $('#loginError').textContent = '';
  const button = event.submitter || $('#loginForm button[type="submit"]');
  const email = $('#loginEmail').value.trim();
  const password = $('#loginPassword').value;

  state.loginTransitionInProgress = true;
  setBusy(button, true, 'Memeriksa akses…');

  try {
    const { data, error } = await state.supabase.auth.signInWithPassword({ email, password });
    if (error) {
      state.loginTransitionInProgress = false;
      setBusy(button, false);
      $('#loginError').textContent = friendlyError(error);
      return;
    }

    state.user = data.user;
    setBusy(button, false);
    $('#authScreen').classList.remove('is-door-opening');
    showApp();
    state.loginTransitionInProgress = false;
    await refreshAll();
  } catch (error) {
    state.loginTransitionInProgress = false;
    setBusy(button, false);
    $('#loginError').textContent = friendlyError(error);
  }
}

function canOpen(view) {
  if (!state.role) return view === 'dashboard';
  if (view === 'pengaturan') return state.role === 'admin';
  return !['input', 'santri', 'tahap'].includes(view) || ['admin', 'petugas'].includes(state.role);
}

async function loadRole() {
  const { data, error } = await state.supabase.rpc('silas_role');
  if (error) throw error;
  state.role = data;
  document.body.dataset.role = data || 'unassigned';
  if (!canOpen(state.currentView)) setView('dashboard');
  if (!data) throw new Error('Akun ini belum diberi peran SILAS. Hubungi admin Dayah.');
}

async function readAll(buildQuery) {
  const rows = [];
  const pageSize = 200;
  while (true) {
    const { data, error } = await buildQuery().range(rows.length, rows.length + pageSize - 1);
    if (error) throw error;
    if (!data.length) return rows;
    rows.push(...data);
  }
}

async function refreshAll() {
  try {
    const sb = state.supabase;
    await loadRole();
    [state.jenjang, state.kamar, state.santri, state.periods, state.stages] = await Promise.all([
      readAll(() => sb.from('jenjang').select('id,nama').order('nama').order('id')),
      readAll(() => sb.from('kamar').select('id,nama,jenjang_id,jenjang(id,nama)').order('nama').order('id')),
      readAll(() => sb.from('santri').select('id,nis,nama,kamar_id,status_aktif,created_at,kamar(id,nama,jenjang(id,nama))').order('nama').order('id')),
      readAll(() => sb.from('periode_laundry').select('id,nomor_periode').order('nomor_periode', { ascending: false }).order('id')),
      readAll(() => sb.from('tahap_laundry').select('id,periode_id,nomor_tahap,tanggal_laundry,status').order('nomor_tahap').order('id'))
    ]);
    populateAllSelects();
    populateIssueStageOptions();
    previewReport();
    renderStudents();
    kelola.renderMaster();
    renderPeriods();
    renderDashboard();
    await loadReportSettings();
    if ($('#inputStage').value) await loadStageRecords();
  } catch (error) {
    console.error(error);
    showToast(`Gagal memuat data: ${friendlyError(error)}`, 'error');
  }
}

function populateAllSelects() {
  const periodOptions = state.periods.map(p => `<option value="${p.id}">${escapeHtml(periodLabel(p))}</option>`).join('');
  ['#inputPeriod','#stagePeriod','#reportPeriod'].forEach(selector => {
    const el = $(selector);
    const oldValue = el.value;
    el.innerHTML = `<option value="">Pilih periode</option>${periodOptions}`;
    if (oldValue && state.periods.some(p => p.id === oldValue)) el.value = oldValue;
  });
  const levelOptions = state.jenjang.map(level => `<option value="${level.id}">${escapeHtml(level.nama)}</option>`).join('');
  $('#studentLevel').innerHTML = `<option value="">Pilih jenjang</option>${levelOptions}`;
  const oldLevelFilter = $('#studentLevelFilter').value;
  $('#studentLevelFilter').innerHTML = `<option value="">Semua jenjang</option>${levelOptions}`;
  if (oldLevelFilter && state.jenjang.some(level => String(level.id) === oldLevelFilter)) $('#studentLevelFilter').value = oldLevelFilter;
  const latest = state.periods[0];
  if (!$('#inputPeriod').value && latest) $('#inputPeriod').value = latest.id;
  if (!$('#reportPeriod').value && latest) $('#reportPeriod').value = latest.id;
  if (!$('#stagePeriod').value && latest) $('#stagePeriod').value = latest.id;
  populateStageSelect();
  populateRoomSelect();
}

// Tahap bertanggal hari ini; jika tidak ada, tahap terakhir yang sudah lewat; jika belum ada, tahap pertama.
function stageForToday(stages) {
  const today = toLocalISODate(new Date());
  const open = stages.filter(stage => stage.status !== 'selesai');
  const list = [...(open.length ? open : stages)].sort((a, b) => a.tanggal_laundry.localeCompare(b.tanggal_laundry));
  return list.filter(stage => stage.tanggal_laundry <= today).pop() || list[0];
}

function updateStageSummary() {
  const period = state.periods.find(item => item.id === $('#inputPeriod').value);
  const stage = state.stages.find(item => item.id === $('#inputStage').value);
  $('#stageSummary').textContent = period && stage
    ? `${periodLabel(period)} · Tahap ${stage.nomor_tahap} · ${weekdayLabel(stage.tanggal_laundry)}, ${shortDate(stage.tanggal_laundry)}${stage.status === 'selesai' ? ' · Ditutup' : ''}`
    : 'Tahap belum tersedia';
  if (!stage) setStagePicker(true);
}

function setStagePicker(open) {
  $('#stagePicker').classList.toggle('hidden', !open);
  $('#changeStageBtn').setAttribute('aria-expanded', String(open));
  $('#changeStageBtn').textContent = open ? 'Selesai' : 'Ubah';
}

function populateStageSelect() {
  const periodId = $('#inputPeriod').value;
  const stages = state.stages.filter(stage => stage.periode_id === periodId).sort((a,b) => a.nomor_tahap - b.nomor_tahap);
  const oldValue = $('#inputStage').value;
  $('#inputStage').innerHTML = `<option value="">Pilih tahap</option>${stages.map(stage => `<option value="${stage.id}">Tahap ${stage.nomor_tahap} · ${escapeHtml(shortDate(stage.tanggal_laundry))}${stage.status === 'selesai' ? ' · Ditutup' : ''}</option>`).join('')}`;
  if (oldValue && stages.some(stage => stage.id === oldValue)) $('#inputStage').value = oldValue;
  else if (stages.length) $('#inputStage').value = stageForToday(stages).id;
  updateStageSummary();
  if (!stages.length) $('#stageRecordsBody').innerHTML = '<tr><td colspan="7" class="empty-cell">Belum ada tahap untuk periode ini. Buat tahap di menu Periode & tahap.</td></tr>'; 
}

function populateRoomSelect(selectedRoomId = '') {
  const levelId = $('#studentLevel').value;
  const rooms = state.kamar.filter(room => String(room.jenjang_id) === String(levelId));
  const select = $('#studentRoom');
  select.disabled = !levelId;
  select.innerHTML = `<option value="">${levelId ? 'Pilih kamar' : 'Pilih jenjang terlebih dahulu'}</option>${rooms.map(room => `<option value="${room.id}">${escapeHtml(room.nama)}</option>`).join('')}`;
  if (selectedRoomId && rooms.some(room => String(room.id) === String(selectedRoomId))) select.value = String(selectedRoomId);
}

async function renderDashboard() {
  const request = ++state.dashboardRequest;
  const latest = state.periods[0];
  const stages = state.stages.filter(stage => stage.periode_id === latest?.id);
  const currentStage = stages.find(stage => stage.status === 'proses') || stages.find(stage => stage.status !== 'selesai');
  $('#statPeriodLabel').textContent = latest ? periodLabel(latest) : 'Belum ada periode';
  $('#dashboardCurrentStage').textContent = currentStage ? `Tahap ${currentStage.nomor_tahap} · ${dateLabel(currentStage.tanggal_laundry)}` : 'Tidak ada tahap terbuka';
  $('#dashboardStages').innerHTML = stages.length ? stages.map(stage => {
    const status = stage.status === 'selesai' ? 'Selesai' : stage.status === 'proses' ? 'Sedang dicatat' : 'Terbuka';
    return `<div class="stage-row"><div class="stage-info"><strong>Tahap ${stage.nomor_tahap}</strong><small>${escapeHtml(dateLabel(stage.tanggal_laundry))}</small></div><span class="stage-status ${stage.status === 'selesai' ? 'done' : 'progress'}">${status}</span></div>`;
  }).join('') : '<p class="empty-state">Belum ada tahap pada periode ini.</p>';
  const metrics = ['#statSantri', '#statKg', '#statPieces', '#statIssues'];
  metrics.forEach(selector => { $(selector).textContent = '—'; });
  $('#dashboardRooms').textContent = 'Memuat rekap…';
  const { data, error } = await state.supabase.rpc('silas_ringkasan', { p_periode_id: latest?.id || null });
  if (request !== state.dashboardRequest) return;
  if (error) {
    $('#dashboardRooms').textContent = friendlyError(error);
    return;
  }
  $('#statSantri').textContent = fmtInt.format(data.santri);
  $('#statKg').textContent = `${fmt.format(data.kg)} kg`;
  $('#statPieces').textContent = fmtInt.format(data.pakaian);
  $('#statIssues').textContent = fmtInt.format(data.masalah);
  $('#dashboardRooms').innerHTML = data.kamar.length ? data.kamar.map(room =>
    `<div class="stage-row"><strong>${escapeHtml(room.jenjang)} · ${escapeHtml(room.kamar)}</strong><span>${fmtInt.format(room.santri)} santri · ${fmt.format(room.kg)} kg · ${fmtInt.format(room.pakaian)} potong</span></div>`
  ).join('') : '<p class="empty-state">Belum ada catatan pada periode ini.</p>';
}

function onStudentSearch() {
  const query = $('#studentSearch').value.trim().toLocaleLowerCase('id-ID');
  state.selectedStudent = null;
  $('#studentBio').classList.add('hidden');
  const container = $('#studentSuggestions');
  if (query.length < 2) { container.classList.add('hidden'); container.innerHTML = ''; return; }
  const results = state.santri.filter(student => student.status_aktif && student.kamar && (
    student.nama.toLocaleLowerCase('id-ID').includes(query) || String(student.nis || '').toLocaleLowerCase('id-ID').includes(query)
  )).slice(0, 10);
  if (!results.length) {
    container.innerHTML = '<div class="empty-state">Santri tidak ditemukan. Periksa data santri atau tambahkan melalui menu Data santri.</div>';
    container.classList.remove('hidden');
    return;
  }
  const done = new Set((state.recordStageId === $('#inputStage').value ? state.records || [] : []).map(row => row.santri_id));
  container.innerHTML = results.map(student => `<button type="button" class="suggestion-item" data-student-id="${student.id}"><span class="suggestion-avatar">${escapeHtml(initials(student.nama))}</span><span><strong>${escapeHtml(student.nama)}</strong><small>${escapeHtml(student.kamar?.jenjang?.nama || 'Jenjang belum ada')} · Kamar ${escapeHtml(student.kamar?.nama || '-')} ${student.nis ? `· NIS ${escapeHtml(student.nis)}` : ''}</small></span>${done.has(student.id) ? '<span class="done-tag">Sudah setor</span>' : '<span aria-hidden="true">›</span>'}</button>`).join('');
  container.classList.remove('hidden');
  container.querySelectorAll('[data-student-id]').forEach(button => button.addEventListener('click', () => selectStudent(button.dataset.studentId)));
}

function selectStudent(studentId) {
  const student = state.santri.find(item => item.id === studentId && item.status_aktif && item.kamar);
  if (!student) return;
  $('#studentSuggestions').classList.add('hidden');
  const existing = state.recordStageId === $('#inputStage').value && (state.records || []).find(row => row.santri_id === student.id);
  if (existing) {
    const closed = state.stages.find(stage => stage.id === state.recordStageId)?.status === 'selesai';
    showToast(`${student.nama} sudah setor pada tahap ini.`, 'warning');
    $('#studentSearch').value = '';
    if (state.role === 'admin' || !closed) kelola.openEdit(existing);
    return;
  }
  state.selectedStudent = student;
  $('#studentSearch').value = student.nama;
  $('#studentBio').textContent = `Kamar ${student.kamar?.nama || '-'} · ${student.kamar?.jenjang?.nama || '-'}${student.nis ? ` · NIS ${student.nis}` : ''}`;
  $('#studentBio').classList.remove('hidden');
  $('#weightInput').focus();
}

async function onSaveLaundry(event) {
  event.preventDefault();
  hideMessage('#laundryMessage');
  const stageId = $('#inputStage').value;
  const weight = Number($('#weightInput').value.trim().replace(',', '.'));
  const piecesRaw = $('#piecesInput').value.trim();
  const pieces = piecesRaw === '' ? NaN : Number(piecesRaw);
  if (!stageId) return showMessage('#laundryMessage', 'Pilih periode dan tahap laundry terlebih dahulu.', 'error');
  if (!state.selectedStudent) return showMessage('#laundryMessage', 'Pilih nama santri dari daftar saran agar biodatanya terhubung.', 'error');
  if (!Number.isFinite(weight) || weight <= 0 || weight > 9999) return showMessage('#laundryMessage', 'Berat wajib berupa angka lebih dari 0 kg dan maksimal 9999 kg.', 'error');
  if (!Number.isInteger(pieces) || pieces < 1 || pieces > 100000) return showMessage('#laundryMessage', 'Jumlah pakaian wajib diisi dengan bilangan bulat minimal 1 potong dan maksimal 100.000 potong.', 'error');
  const student = state.selectedStudent;
  const selectedStage = state.stages.find(stage => stage.id === stageId);
  if (selectedStage?.status === 'selesai') return showMessage('#laundryMessage', 'Tahap sudah ditutup.', 'error');
  if (!selectedStage) return showMessage('#laundryMessage', 'Tahap tidak ditemukan. Muat ulang data dan coba lagi.', 'error');
  const payload = {
    tahap_id: stageId,
    santri_id: student.id,
    berat_kg: Math.round(weight * 100) / 100,
    jumlah_pakaian: pieces,
    santri_nama_snapshot: student.nama,
    jenjang_nama_snapshot: student.kamar?.jenjang?.nama || '-',
    kamar_nama_snapshot: student.kamar?.nama || '-',
    created_by: state.user?.id || null
  };
  const button = $('#saveLaundryBtn');
  setBusy(button, true, 'Menyimpan…');
  const { error } = await state.supabase.from('catatan_laundry').insert(payload);
  setBusy(button, false);
  if (error) {
    const message = friendlyError(error);
    showMessage('#laundryMessage', /duplicate key|unique constraint/i.test(error.message) ? 'Santri ini sudah tercatat pada tahap tersebut. Jika perlu menambah transaksi lain, periksa aturan pencatatan dayah.' : message, 'error');
    return;
  }
  showMessage('#laundryMessage', `Catatan ${student.nama} berhasil disimpan: ${fmt.format(weight)} kg dan ${fmtInt.format(pieces)} potong pakaian.`, 'success');
  showToast(`Catatan ${student.nama} berhasil disimpan: ${fmt.format(weight)} kg · ${fmtInt.format(pieces)} potong pakaian.`, 'success', 'Laundry tersimpan');
  $('#weightInput').value = '';
  $('#piecesInput').value = '';
  $('#studentSearch').value = '';
  state.selectedStudent = null;
  $('#studentBio').classList.add('hidden');
  await loadStageRecords();
  renderDashboard();
  $('#studentSearch').focus();
}

async function loadStageRecords() {
  const stageId = $('#inputStage').value;
  const tbody = $('#stageRecordsBody');
  if (state.recordStageId !== stageId) { state.recordPage = 0; $('#recordSearch').value = ''; }
  state.recordStageId = stageId;
  state.records = [];
  if (!stageId) return renderRecords();
  tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Memuat catatan…</td></tr>';
  try {
    const rows = await readAll(() => state.supabase.from('catatan_laundry').select('*').eq('tahap_id', stageId).order('created_at', { ascending: false }).order('id'));
    if ($('#inputStage').value !== stageId) return;
    state.records = rows;
    renderRecords();
  } catch (error) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">${escapeHtml(friendlyError(error))}</td></tr>`;
  }
}

function renderRecords() {
  const tbody = $('#stageRecordsBody');
  const all = state.records || [];
  const query = $('#recordSearch').value.trim().toLocaleLowerCase('id-ID');
  const found = all.filter(row => `${row.santri_nama_snapshot} ${row.kamar_nama_snapshot}`.toLocaleLowerCase('id-ID').includes(query));
  const pages = Math.max(1, Math.ceil(found.length / RECORDS_PER_PAGE));
  state.recordPage = Math.min(state.recordPage || 0, pages - 1);
  const rows = found.slice(state.recordPage * RECORDS_PER_PAGE, (state.recordPage + 1) * RECORDS_PER_PAGE);
  const closed = state.stages.find(stage => stage.id === state.recordStageId)?.status === 'selesai';
  const canEdit = state.role === 'admin' || (state.role === 'petugas' && !closed);
  $('#stageTotals').textContent = `${fmtInt.format(all.length)} catatan · ${fmt.format(all.reduce((sum, row) => sum + Number(row.berat_kg || 0), 0))} kg`;
  $('#recordPageLabel').textContent = `Halaman ${state.recordPage + 1} dari ${pages}`;
  $('#recordPrev').disabled = state.recordPage === 0;
  const last = all[0];
  $('#lastSaved').classList.toggle('hidden', !last);
  $('#lastSaved').innerHTML = last ? `<span><small>Catatan terakhir</small><strong>${escapeHtml(last.santri_nama_snapshot)} · ${fmt.format(Number(last.berat_kg))} kg · ${last.jumlah_pakaian === null ? '—' : fmtInt.format(last.jumlah_pakaian)} potong</strong></span>${canEdit ? `<button type="button" class="text-btn" data-edit-record="${escapeHtml(last.id)}">Edit</button>` : ''}` : '';
  $('#recordNext').disabled = state.recordPage >= pages - 1;
  const empty = !state.recordStageId ? 'Pilih tahap laundry.' : all.length ? 'Tidak ada catatan yang cocok.' : 'Belum ada catatan untuk tahap ini.';
  tbody.innerHTML = rows.length ? rows.map(row => `<tr><td><div class="person-cell"><span class="mini-avatar">${escapeHtml(initials(row.santri_nama_snapshot))}</span><span><strong>${escapeHtml(row.santri_nama_snapshot)}</strong></span></div></td><td>${escapeHtml(row.jenjang_nama_snapshot)}</td><td>${escapeHtml(row.kamar_nama_snapshot)}</td><td><strong>${fmt.format(Number(row.berat_kg))} kg</strong></td><td>${row.jumlah_pakaian === null ? '<span class="muted">—</span>' : fmtInt.format(row.jumlah_pakaian)}</td><td>${escapeHtml(new Date(row.created_at).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))}</td><td><div class="table-actions">${canEdit ? `<button type="button" class="text-btn" data-edit-record="${escapeHtml(row.id)}">Edit</button>` : ''}${state.role === 'admin' ? `<button type="button" class="text-btn danger" data-delete-record="${escapeHtml(row.id)}" data-record-name="${escapeHtml(row.santri_nama_snapshot)}">Hapus</button>` : ''}</div></td></tr>`).join('') : `<tr><td colspan="7" class="empty-cell">${empty}</td></tr>`;
}

async function onLaundryRecordAction(event) {
  const edit = event.target.closest('[data-edit-record]');
  if (edit) {
    const record = state.records.find(row => String(row.id) === edit.dataset.editRecord);
    if (record) kelola.openEdit(record);
    return;
  }
  const button = event.target.closest('[data-delete-record]');
  if (!button) return;
  const recordId = button.dataset.deleteRecord;
  const studentName = button.dataset.recordName || 'catatan ini';
  const confirmed = window.confirm(`Hapus catatan laundry ${studentName}? Tindakan ini permanen dan akan mengubah total laporan.`);
  if (!confirmed) return;
  setBusy(button, true, 'Menghapus…');
  const { error } = await state.supabase.from('catatan_laundry').delete().eq('id', recordId);
  if (error) {
    showToast(`Catatan belum berhasil dihapus: ${friendlyError(error)}`, 'error', 'Gagal menghapus catatan');
    setBusy(button, false);
    return;
  }
  showToast(`Catatan laundry ${studentName} berhasil dihapus.`, 'success', 'Catatan dihapus');
  await loadStageRecords();
  await renderDashboard();
}

function openStudentForm(student = null) {
  state.editingStudentId = student?.id || null;
  $('#studentForm').reset();
  $('#studentId').value = student?.id || '';
  $('#studentName').value = student?.nama || '';
  $('#studentNis').value = student?.nis || '';
  $('#studentActive').checked = student ? Boolean(student.status_aktif) : true;
  $('#studentFormTitle').textContent = student ? 'Edit data santri' : 'Tambah santri baru';
  $('#saveStudentBtn').textContent = student ? 'Simpan perubahan' : 'Simpan santri';
  $('#studentLevel').value = student?.kamar?.jenjang?.id ? String(student.kamar.jenjang.id) : '';
  populateRoomSelect(student?.kamar_id ? String(student.kamar_id) : '');
  hideMessage('#studentMessage');
  $('#studentFormPanel').classList.remove('hidden');
  $('#studentFormPanel').scrollIntoView({behavior:'smooth',block:'start'});
  $('#studentName').focus();
}
function closeStudentForm() {
  $('#studentFormPanel').classList.add('hidden');
  $('#studentForm').reset();
  state.editingStudentId = null;
  hideMessage('#studentMessage');
}

async function onSaveStudent(event) {
  event.preventDefault();
  hideMessage('#studentMessage');
  const name = $('#studentName').value.trim().replace(/\s+/g, ' ');
  const nisRaw = $('#studentNis').value.trim();
  const nis = nisRaw || null;
  const levelId = $('#studentLevel').value;
  const roomId = $('#studentRoom').value;
  const active = $('#studentActive').checked;
  if (!name) return showMessage('#studentMessage', 'Nama santri wajib diisi.', 'error');
  if (!levelId || !roomId) return showMessage('#studentMessage', 'Pilih jenjang dan kamar. Santri tanpa kamar tidak dimasukkan ke daftar laundry.', 'error');
  const room = state.kamar.find(item => String(item.id) === String(roomId));
  if (!room || String(room.jenjang_id) !== String(levelId)) return showMessage('#studentMessage', 'Kamar tidak sesuai dengan jenjang yang dipilih.', 'error');
  const payload = { nama: name, nis, kamar_id: Number(roomId), status_aktif: active };
  const button = $('#saveStudentBtn');
  setBusy(button, true, 'Menyimpan…');
  let result;
  if (state.editingStudentId) result = await state.supabase.from('santri').update(payload).eq('id', state.editingStudentId);
  else result = await state.supabase.from('santri').insert(payload);
  setBusy(button, false);
  if (result.error) {
    showMessage('#studentMessage', friendlyError(result.error), 'error');
    return;
  }
  showMessage('#studentMessage', state.editingStudentId ? 'Data santri berhasil diperbarui.' : 'Santri baru berhasil ditambahkan.', 'success');
  showToast(state.editingStudentId ? 'Data santri diperbarui.' : 'Santri berhasil ditambahkan.', 'success');
  await refreshAll();
  closeStudentForm();
}

function renderStudents() {
  if (!$('#studentsBody')) return;
  const query = ($('#studentFilter')?.value || '').trim().toLocaleLowerCase('id-ID');
  const levelFilter = $('#studentLevelFilter')?.value || '';
  const filtered = state.santri.filter(student => {
    const haystack = `${student.nama} ${student.nis || ''} ${student.kamar?.nama || ''} ${student.kamar?.jenjang?.nama || ''}`.toLocaleLowerCase('id-ID');
    const levelMatch = !levelFilter || String(student.kamar?.jenjang?.id) === String(levelFilter);
    return haystack.includes(query) && levelMatch;
  });
  $('#studentCountLabel').textContent = `${fmtInt.format(filtered.length)} dari ${fmtInt.format(state.santri.length)} santri`;
  $('#studentsBody').innerHTML = filtered.length ? filtered.map(student => `<tr><td><div class="person-cell"><span class="mini-avatar">${escapeHtml(initials(student.nama))}</span><span><strong>${escapeHtml(student.nama)}</strong><small>${student.nis ? `NIS ${escapeHtml(student.nis)}` : 'NIS belum diisi'}</small></span></div></td><td>${escapeHtml(student.nis || '—')}</td><td>${escapeHtml(student.kamar?.jenjang?.nama || '—')}</td><td>${escapeHtml(student.kamar?.nama || '—')}</td><td><span class="status-tag ${student.status_aktif ? 'active' : 'inactive'}">${student.status_aktif ? 'Aktif' : 'Nonaktif'}</span></td><td><div class="table-actions"><button class="text-btn" data-student-action="edit" data-id="${student.id}">Edit</button><button class="text-btn ${student.status_aktif ? 'danger' : ''}" data-student-action="toggle" data-id="${student.id}">${student.status_aktif ? 'Nonaktifkan' : 'Aktifkan'}</button></div></td></tr>`).join('') : '<tr><td colspan="6" class="empty-cell">Tidak ada data santri yang cocok.</td></tr>';
}

async function onStudentTableAction(event) {
  const button = event.target.closest('[data-student-action]');
  if (!button) return;
  const student = state.santri.find(item => item.id === button.dataset.id);
  if (!student) return;
  if (button.dataset.studentAction === 'edit') return openStudentForm(student);
  const nextStatus = !student.status_aktif;
  const confirmed = window.confirm(`${nextStatus ? 'Aktifkan' : 'Nonaktifkan'} santri ${student.nama}? ${nextStatus ? 'Santri akan muncul pada pencarian laundry.' : 'Santri tidak akan muncul pada pencarian laundry.'}`);
  if (!confirmed) return;
  const { error } = await state.supabase.from('santri').update({status_aktif:nextStatus}).eq('id', student.id);
  if (error) return showToast(friendlyError(error), 'error');
  showToast(`Status ${student.nama} berhasil diperbarui.`, 'success');
  await refreshAll();
}

async function onCreatePeriod(event) {
  event.preventDefault();
  hideMessage('#periodMessage');
  const nomor_periode = nextPeriodNumber();
  const button = event.submitter;
  setBusy(button, true, 'Membuat…');
  const { data, error } = await state.supabase.from('periode_laundry').insert({nomor_periode}).select().single();
  setBusy(button, false);
  if (error?.code === '23505') {
    await refreshAll();
    return showMessage('#periodMessage', 'Nomor periode baru saja dipakai. Daftar diperbarui, silakan buat periode lagi.', 'error');
  }
  if (error) return showMessage('#periodMessage', friendlyError(error), 'error');
  showMessage('#periodMessage', `${periodLabel(data)} berhasil dibuat. Selanjutnya buat Tahap 1; 8 tahap dijadwalkan otomatis.`, 'success');
  showToast(`${periodLabel(data)} berhasil dibuat.`, 'success', 'Periode dibuat');
  await refreshAll();
  $('#stagePeriod').value = data.id;
  $('#inputPeriod').value = data.id;
  $('#reportPeriod').value = data.id;
  previewReport();
  populateStageSelect();
  $('#nextPeriodPreview').textContent = nextPeriodNumber();
}

async function onCreateStage(event) {
  event.preventDefault();
  hideMessage('#stageMessage');
  const periodId = $('#stagePeriod').value;
  const nomor = Number($('#stageNumber').value);
  const tanggal = $('#stageDate').value;
  const period = state.periods.find(item => item.id === periodId);
  if (!period) return showMessage('#stageMessage', 'Pilih periode yang valid.', 'error');
  if (!Number.isInteger(nomor) || nomor < 1 || nomor > MAX_STAGES) return showMessage('#stageMessage', `Nomor tahap harus antara 1 dan ${MAX_STAGES}.`, 'error');
  if (!tanggal) return showMessage('#stageMessage', 'Tanggal laundry wajib diisi.', 'error');

  const existingStages = state.stages.filter(stage => stage.periode_id === periodId);
  if (existingStages.some(stage => Number(stage.nomor_tahap) === nomor)) {
    return showMessage('#stageMessage', `Tahap ${nomor} sudah dibuat pada ${periodLabel(period)}.`, 'error');
  }

  const stageOne = existingStages.find(stage => Number(stage.nomor_tahap) === 1);
  if (nomor !== 1 && !stageOne) {
    return showMessage('#stageMessage', 'Buat Tahap 1 terlebih dahulu. Setelah itu sistem dapat menentukan tanggal Tahap 2–8 secara otomatis.', 'error');
  }

  if (!isLaundryDay(parseLocalDate(tanggal))) {
    return showMessage('#stageMessage', 'Jadwal laundry hanya hari Minggu dan Kamis. Pilih tanggal yang jatuh pada salah satu hari tersebut.', 'error');
  }

  if (nomor > BASE_STAGES) {
    const last = lastStage(existingStages);
    if (nomor !== Number(last.nomor_tahap) + 1) return showMessage('#stageMessage', `Tahap tambahan harus berurutan. Berikutnya: Tahap ${Number(last.nomor_tahap) + 1}.`, 'error');
    if (tanggal <= last.tanggal_laundry) return showMessage('#stageMessage', `Tanggal harus setelah Tahap ${last.nomor_tahap} (${dateLabel(last.tanggal_laundry)}).`, 'error');
  }

  let rowsToInsert;
  let createdCount;
  if (nomor === 1) {
    const schedule = generateLaundrySchedule(tanggal, 8);
    if (schedule.length !== 8) return showMessage('#stageMessage', 'Tanggal Tahap 1 tidak valid. Pilih hari Minggu atau Kamis.', 'error');

    // Jangan mengubah tahap lama yang mungkin sudah memiliki catatan laundry.
    // Jika tanggal tahap lama bentrok dengan jadwal baru, hentikan agar data tetap aman.
    const conflict = existingStages.find(stage => {
      const expected = schedule.find(item => item.nomor_tahap === Number(stage.nomor_tahap));
      return expected && expected.tanggal_laundry !== stage.tanggal_laundry;
    });
    if (conflict) {
      return showMessage('#stageMessage', `Tahap ${Number(conflict.nomor_tahap)} sudah tersimpan pada ${dateLabel(conflict.tanggal_laundry)}, berbeda dari jadwal otomatis. Data lama tidak diubah. Periksa tahap yang sudah ada terlebih dahulu.`, 'error');
    }

    const existingNumbers = new Set(existingStages.map(stage => Number(stage.nomor_tahap)));
    rowsToInsert = schedule
      .filter(item => !existingNumbers.has(item.nomor_tahap))
      .map(item => ({
        periode_id: periodId,
        nomor_tahap: item.nomor_tahap,
        tanggal_laundry: item.tanggal_laundry,
        status: 'belum'
      }));
    createdCount = rowsToInsert.length;
  } else {
    const schedule = generateLaundrySchedule(stageOne.tanggal_laundry, 8);
    const expected = schedule.find(item => item.nomor_tahap === nomor);
    if (expected && expected.tanggal_laundry !== tanggal) {
      return showMessage('#stageMessage', `Tahap ${nomor} seharusnya jatuh pada ${weekdayLabel(expected.tanggal_laundry)}, ${dateLabel(expected.tanggal_laundry)}.`, 'error');
    }
    rowsToInsert = [{ periode_id: periodId, nomor_tahap: nomor, tanggal_laundry: tanggal, status: 'belum' }];
    createdCount = 1;
  }

  if (!rowsToInsert.length) {
    return showMessage('#stageMessage', 'Semua tahap 1–8 sudah tersedia untuk periode ini.', 'info');
  }

  const button = event.submitter;
  setBusy(button, true, nomor === 1 ? 'Membuat jadwal 1–8…' : 'Menambahkan…');
  const { error } = await state.supabase.from('tahap_laundry').insert(rowsToInsert);
  setBusy(button, false);
  if (error) return showMessage('#stageMessage', friendlyError(error), 'error');

  if (nomor === 1) {
    showMessage('#stageMessage', `Jadwal ${periodLabel(period)} berhasil dibuat. ${createdCount} tahap baru disimpan; jadwal laundry mengikuti hari Minggu dan Kamis sampai Tahap 8.`, 'success');
    showToast('Jadwal laundry Tahap 1–8 berhasil dibuat otomatis.', 'success', 'Jadwal dibuat');
  } else {
    showMessage('#stageMessage', `Tahap ${nomor} berhasil ditambahkan untuk ${periodLabel(period)}.`, 'success');
    showToast(`Tahap ${nomor} berhasil ditambahkan.`, 'success', 'Tahap ditambahkan');
  }

  $('#stageNumber').value = '';
  $('#stageDate').value = '';
  await refreshAll();
  $('#stagePeriod').value = periodId;
  $('#inputPeriod').value = periodId;
  populateStageSelect();
  renderStageSchedulePreview();
}

function renderPeriods() {
  const container = $('#periodsList');
  if (!state.periods.length) {
    container.innerHTML = '<div class="empty-state">Belum ada periode. Buat Periode 1 terlebih dahulu.</div>';
    $('#nextPeriodPreview').textContent = '1';
    return;
  }

  $('#nextPeriodPreview').textContent = nextPeriodNumber();
  container.innerHTML = state.periods.map(period => {
    const stages = state.stages
      .filter(stage => stage.periode_id === period.id)
      .sort((a, b) => a.nomor_tahap - b.nomor_tahap);

    return `<div class="period-card">
      <div class="period-card-head">
        <div class="period-card-title">
          <strong>${escapeHtml(periodLabel(period))}</strong>
          <small>${stages.length} tahap dijadwalkan</small>
        </div>
        <div class="period-card-actions">
          <span class="pill ${stages.length ? 'pill-blue' : ''}">${stages.length} tahap</span>
          ${stages.length && Number(lastStage(stages).nomor_tahap) < MAX_STAGES ? `<button type="button" class="btn btn-light btn-sm" data-add-stage="${escapeHtml(period.id)}">＋ Tambah Tahap ${Number(lastStage(stages).nomor_tahap) + 1}</button>` : ''}
        </div>
      </div>
      <div class="period-stages">
        ${Array.from({ length: Math.max(BASE_STAGES, ...stages.map(item => Number(item.nomor_tahap))) }, (_, idx) => {
          const stage = stages.find(item => Number(item.nomor_tahap) === idx + 1);
          return `<div class="period-stage ${stage ? 'stage-created' : 'stage-missing'}">
            <strong>Tahap ${idx + 1}</strong>
            <small>${stage ? escapeHtml(dateLabel(stage.tanggal_laundry)) : 'Belum dibuat'}</small>
            <small>${stage ? (stage.status === 'selesai' ? 'Selesai' : stage.status === 'proses' ? 'Sedang diinput' : 'Belum ditutup') : '—'}</small>
            ${stage && stage.status !== 'selesai' ? `<button type="button" class="stage-delete-btn" data-close-stage="${escapeHtml(stage.id)}">Tutup tahap</button>` : ''}
            ${stage && state.role === 'admin' && idx + 1 > BASE_STAGES && stage === lastStage(stages) ? `<button type="button" class="stage-delete-btn" data-remove-stage="${escapeHtml(stage.id)}">Batalkan tahap tambahan</button>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }).join('');
}

function lastStage(stages) {
  return stages.reduce((last, item) => (!last || Number(item.nomor_tahap) > Number(last.nomor_tahap) ? item : last), null);
}

async function addExtraStage(button) {
  const periodId = button.dataset.addStage;
  const period = state.periods.find(item => item.id === periodId);
  const last = lastStage(state.stages.filter(stage => stage.periode_id === periodId));
  const date = parseLocalDate(last.tanggal_laundry);
  do date.setDate(date.getDate() + 1); while (!isLaundryDay(date));
  const tanggal = toLocalISODate(date);
  const nomor = Number(last.nomor_tahap) + 1;
  if (!window.confirm(`Tambah Tahap ${nomor} pada ${periodLabel(period)}?\nTanggal: ${weekdayLabel(tanggal)}, ${dateLabel(tanggal)}`)) return;
  setBusy(button, true, 'Menambahkan…');
  const { error } = await state.supabase.from('tahap_laundry').insert([{ periode_id: periodId, nomor_tahap: nomor, tanggal_laundry: tanggal, status: 'belum' }]);
  setBusy(button, false);
  if (error) return showToast(/check constraint/i.test(error.message) ? 'Database belum diperbarui. Jalankan sql/07_tahap_edit_kamar.sql.' : friendlyError(error), 'error');
  showToast(`Tahap ${nomor} ditambahkan.`, 'success');
  await refreshAll();
}

async function removeExtraStage(button) {
  if (!window.confirm('Hapus tahap tambahan yang masih kosong ini?')) return;
  setBusy(button, true, 'Menghapus…');
  const { error } = await state.supabase.rpc('silas_hapus_tahap_tambahan', { p_id: button.dataset.removeStage });
  setBusy(button, false);
  if (error) return showToast(friendlyError(error), 'error');
  showToast('Tahap tambahan dihapus.', 'success');
  await refreshAll();
}

async function onPeriodListAction(event) {
  const add = event.target.closest('[data-add-stage]');
  if (add) return addExtraStage(add);
  const remove = event.target.closest('[data-remove-stage]');
  if (remove) return removeExtraStage(remove);
  const button = event.target.closest('[data-close-stage]');
  if (!button || !window.confirm('Tutup tahap ini? Catatan tetap tersedia di laporan.')) return;
  setBusy(button, true, 'Menutup…');
  try {
    const { data, error } = await state.supabase.from('tahap_laundry')
      .update({ status: 'selesai' }).eq('id', button.dataset.closeStage).select('id').single();
    if (error) throw error;
    if (data) showToast('Tahap ditutup.', 'success');
    await refreshAll();
  } catch (error) {
    showToast(friendlyError(error), 'error');
  } finally {
    setBusy(button, false);
  }
}

const ISSUE_BUCKET = 'silas-laporan-masalah';
const ISSUE_TYPE_LABELS = {
  hilang: 'Pakaian hilang',
  rusak: 'Pakaian rusak',
  tidak_bersih: 'Pakaian tidak bersih / masih bernoda',
  tertukar: 'Pakaian tertukar',
  jumlah_kurang: 'Jumlah pakaian kurang',
  basah: 'Pakaian masih basah',
  bau: 'Pakaian berbau tidak sedap',
  lainnya: 'Masalah lainnya'
};
const ISSUE_STATUS_LABELS = {
  baru: 'Baru dilaporkan',
  diperiksa: 'Sedang diperiksa',
  selesai: 'Selesai'
};

function localDateInputValue() {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function populateIssueStageOptions() {
  const select = $('#issueStage');
  if (!select) return;
  const oldValue = select.value;
  const options = state.stages
    .slice()
    .sort((a, b) => {
      const pa = state.periods.find(p => p.id === a.periode_id);
      const pb = state.periods.find(p => p.id === b.periode_id);
      return (Number(pb?.nomor_periode || 0) - Number(pa?.nomor_periode || 0)) ||
        (Number(a.nomor_tahap || 0) - Number(b.nomor_tahap || 0));
    })
    .map(stage => {
      const period = state.periods.find(p => p.id === stage.periode_id);
      return `<option value="${escapeHtml(stage.id)}">${escapeHtml(periodLabel(period))} · Tahap ${Number(stage.nomor_tahap)} · ${escapeHtml(shortDate(stage.tanggal_laundry))}</option>`;
    }).join('');
  select.innerHTML = `<option value="">Tidak diketahui / tidak terkait tahap</option>${options}`;
  if (oldValue && state.stages.some(stage => stage.id === oldValue)) select.value = oldValue;
}

function onIssueStudentSearch() {
  const query = $('#issueStudentSearch').value.trim().toLocaleLowerCase('id-ID');
  state.issueStudent = null;
  $('#issueStudentBio').classList.add('hidden');
  const container = $('#issueStudentSuggestions');
  if (query.length < 2) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }
  const results = state.santri.filter(student => student.status_aktif && student.kamar && (
    String(student.nama || '').toLocaleLowerCase('id-ID').includes(query) ||
    String(student.nis || '').toLocaleLowerCase('id-ID').includes(query)
  )).slice(0, 10);
  if (!results.length) {
    container.innerHTML = '<div class="empty-state">Santri tidak ditemukan. Periksa ejaan atau data santri di SILAS.</div>';
    container.classList.remove('hidden');
    return;
  }
  container.innerHTML = results.map(student => `
    <button type="button" class="suggestion-item" data-issue-student-id="${escapeHtml(student.id)}">
      <span class="suggestion-avatar">${escapeHtml(initials(student.nama))}</span>
      <span><strong>${escapeHtml(student.nama)}</strong><small>${escapeHtml(student.kamar?.jenjang?.nama || 'Jenjang belum ada')} · Kamar ${escapeHtml(student.kamar?.nama || '-')} ${student.nis ? `· NIS ${escapeHtml(student.nis)}` : ''}</small></span>
      <span aria-hidden="true">›</span>
    </button>`).join('');
  container.classList.remove('hidden');
}

function onIssueStudentSuggestionClick(event) {
  const button = event.target.closest('[data-issue-student-id]');
  if (!button) return;
  const student = state.santri.find(item => String(item.id) === String(button.dataset.issueStudentId) && item.status_aktif && item.kamar);
  if (!student) return;
  state.issueStudent = student;
  $('#issueStudentSearch').value = student.nama;
  $('#issueStudentSuggestions').classList.add('hidden');
  $('#issueStudentBio').innerHTML = `
    <div class="bio-top"><div class="bio-avatar">${escapeHtml(initials(student.nama))}</div>
      <div><strong>${escapeHtml(student.nama)}</strong><small>${student.nis ? `NIS ${escapeHtml(student.nis)}` : 'NIS belum diisi'} · Santri aktif</small></div></div>
    <div class="bio-grid"><div class="bio-item"><small>Jenjang</small><strong>${escapeHtml(student.kamar?.jenjang?.nama || '-')}</strong></div>
    <div class="bio-item"><small>Kamar</small><strong>${escapeHtml(student.kamar?.nama || '-')}</strong></div></div>`;
  $('#issueStudentBio').classList.remove('hidden');
}

function clearIssuePhotoPreviewOnly() {
  if (state.issuePhotoObjectUrl) {
    URL.revokeObjectURL(state.issuePhotoObjectUrl);
    state.issuePhotoObjectUrl = null;
  }
  $('#issuePhotoPreviewImage').removeAttribute('src');
  $('#issuePhotoName').textContent = 'Foto bukti';
  $('#issuePhotoPreview').classList.add('hidden');
}

function clearIssuePhoto() {
  $('#issuePhoto').value = '';
  clearIssuePhotoPreviewOnly();
}

function onIssuePhotoChange(event) {
  const file = event.target.files?.[0];
  if (!file) {
    clearIssuePhotoPreviewOnly();
    return;
  }
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) {
    clearIssuePhoto();
    showMessage('#issueMessage', 'Format foto harus JPG, PNG, atau WebP.', 'error');
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    clearIssuePhoto();
    showMessage('#issueMessage', 'Ukuran foto maksimal 5 MB.', 'error');
    return;
  }
  if (state.issuePhotoObjectUrl) URL.revokeObjectURL(state.issuePhotoObjectUrl);
  state.issuePhotoObjectUrl = URL.createObjectURL(file);
  $('#issuePhotoPreviewImage').src = state.issuePhotoObjectUrl;
  $('#issuePhotoName').textContent = file.name;
  $('#issuePhotoPreview').classList.remove('hidden');
  hideMessage('#issueMessage');
}

async function onSaveIssueReport(event) {
  event.preventDefault();
  hideMessage('#issueMessage');

  if (!state.supabase || !state.user) {
    return showMessage('#issueMessage', 'Silakan login terlebih dahulu.', 'error');
  }
  if (!state.issueStudent) {
    return showMessage('#issueMessage', 'Pilih nama santri dari daftar saran agar jenjang dan kamar terisi otomatis.', 'error');
  }

  const type = $('#issueType').value;
  const itemName = $('#issueItemName').value.trim();
  const quantity = Number($('#issueQuantity').value);
  const date = $('#issueDate').value;
  const stageId = $('#issueStage').value || null;
  const description = $('#issueDescription').value.trim();
  const photo = $('#issuePhoto').files?.[0] || null;

  if (!ISSUE_TYPE_LABELS[type]) return showMessage('#issueMessage', 'Pilih jenis masalah yang valid.', 'error');
  if (!itemName) return showMessage('#issueMessage', 'Nama atau jenis pakaian wajib diisi.', 'error');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) return showMessage('#issueMessage', 'Jumlah pakaian harus angka bulat dari 1 sampai 100.', 'error');
  if (!date || !parseLocalDate(date)) return showMessage('#issueMessage', 'Tanggal ditemukan wajib diisi dengan benar.', 'error');
  if (!description) return showMessage('#issueMessage', 'Keterangan masalah wajib diisi.', 'error');
  if (photo && (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || photo.size > 5 * 1024 * 1024)) {
    return showMessage('#issueMessage', 'Foto harus JPG, PNG, atau WebP dengan ukuran maksimal 5 MB.', 'error');
  }

  const student = state.issueStudent;
  const saveButton = $('#saveIssueBtn');
  let uploadedPath = null;
  setBusy(saveButton, true, 'Menyimpan laporan…');
  try {
    if (photo) {
      const extension = (photo.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      const randomPart = (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);
      uploadedPath = `${state.user.id}/${Date.now()}-${randomPart}.${extension}`;
      const { error: uploadError } = await state.supabase.storage.from(ISSUE_BUCKET).upload(uploadedPath, photo, {
        cacheControl: '3600',
        upsert: false,
        contentType: photo.type
      });
      if (uploadError) throw uploadError;
    }

    const payload = {
      santri_id: student.id,
      santri_nama_snapshot: student.nama,
      jenjang_nama_snapshot: student.kamar?.jenjang?.nama || '-',
      kamar_nama_snapshot: student.kamar?.nama || '-',
      jenis_masalah: type,
      nama_pakaian: itemName,
      jumlah_pakaian: quantity,
      deskripsi: description,
      tanggal_ditemukan: date,
      tahap_id: stageId,
      status: 'baru',
      foto_path: uploadedPath,
      created_by: state.user.id
    };
    const { data, error } = await state.supabase.from('laporan_masalah_laundry').insert(payload).select('*').single();
    if (error) throw error;

    showMessage('#issueMessage', `Laporan ${ISSUE_TYPE_LABELS[type].toLowerCase()} berhasil disimpan.`, 'success');
    showToast('Laporan masalah berhasil disimpan.', 'success', 'Laporan tersimpan');
    $('#issueForm').reset();
    state.issueStudent = null;
    $('#issueStudentBio').classList.add('hidden');
    $('#issueDate').value = localDateInputValue();
    await loadIssueReports({ silent: true });
  } catch (error) {
    console.error('Simpan laporan masalah gagal:', error);
    if (uploadedPath) {
      const { error: removeError } = await state.supabase.storage.from(ISSUE_BUCKET).remove([uploadedPath]);
      if (removeError) console.warn('Foto sementara gagal dibersihkan:', removeError);
    }
    const message = /relation .* does not exist|could not find the table|schema cache/i.test(error?.message || '')
      ? 'Tabel laporan masalah belum tersedia. Jalankan file SQL migration sql/05_laporan_masalah.sql di Supabase SQL Editor terlebih dahulu.'
      : /bucket not found|not found/i.test(error?.message || '')
        ? 'Bucket foto belum tersedia. Jalankan file SQL migration sql/05_laporan_masalah.sql di Supabase SQL Editor.'
        : friendlyError(error);
    showMessage('#issueMessage', message, 'error');
  } finally {
    setBusy(saveButton, false);
  }
}

async function loadIssueReports({ silent = false } = {}) {
  if (!state.supabase || !state.user) return;
  const container = $('#issueReportsList');
  if (!container) return;
  container.innerHTML = '<div class="empty-state">Memuat laporan masalah…</div>';
  const request = ++state.issueRequest;
  const pageSize = 20;
  const offset = state.issuePage * pageSize;
  const filter = $('#issueStatusFilter').value;
  const search = $('#issueSearch').value.trim().replace(/[%_*]/g, '');
  const from = $('#issueFrom').value;
  const to = $('#issueTo').value;
  $('#issuePrev').disabled = true;
  $('#issueNext').disabled = true;
  let query = state.supabase.from('laporan_masalah_laundry').select('*', { count: 'exact' });
  if (filter) query = query.eq('status', filter);
  if (search) query = query.ilike($('#issueSearchField').value, `%${search}%`);
  if (from) query = query.gte('tanggal_ditemukan', from);
  if (to) query = query.lte('tanggal_ditemukan', to);
  $('#issuePageLabel').textContent = '';
  if (from && to && from > to) {
    container.textContent = 'Tanggal awal harus sebelum atau sama dengan tanggal akhir.';
    return;
  }
  const { data, count, error } = await query.order('created_at', { ascending: false })
    .order('id').range(offset, offset + pageSize - 1);
  if (request !== state.issueRequest) return;
  if (offset && error?.code === 'PGRST103') {
    state.issuePage = 0;
    return loadIssueReports({ silent });
  }
  if (error) {
    state.issueTableReady = false;
    const missing = /relation .* does not exist|could not find the table|schema cache/i.test(error.message || '');
    container.innerHTML = `<div class="empty-state issue-load-error"><strong>${missing ? 'Modul database belum diaktifkan.' : 'Laporan belum dapat dimuat.'}</strong><p>${missing ? 'Jalankan file SQL migration sql/05_laporan_masalah.sql di Supabase → SQL Editor, lalu muat ulang halaman ini.' : escapeHtml(friendlyError(error))}</p></div>`;
    if (!silent) showToast(missing ? 'Jalankan SQL migration modul Laporan Masalah terlebih dahulu.' : friendlyError(error), 'error');
    return;
  }
  if (offset && offset >= count) {
    state.issuePage = Math.max(0, Math.ceil(count / pageSize) - 1);
    return loadIssueReports({ silent });
  }
  $('#issuePrev').disabled = state.issuePage === 0;
  $('#issueNext').disabled = offset + pageSize >= count;
  $('#issuePageLabel').textContent = count ? `${offset + 1}–${offset + data.length} dari ${count}` : '0 laporan';
  state.issueTableReady = true;
  state.issueReports = data || [];
  await renderIssueReports();
}

async function renderIssueReports() {
  const container = $('#issueReportsList');
  if (!container) return;
  const request = state.issueRequest;
  const rows = state.issueReports;
  if (!rows.length) {
    container.innerHTML = `<div class="empty-state">${state.issueTableReady ? 'Belum ada laporan pada filter ini.' : 'Buka halaman ini untuk memuat laporan masalah.'}</div>`;
    return;
  }

  const cards = await Promise.all(rows.map(async issue => {
    let photoUrl = '';
    if (issue.foto_path && state.supabase) {
      const { data } = await state.supabase.storage.from(ISSUE_BUCKET).createSignedUrl(issue.foto_path, 60 * 60);
      photoUrl = data?.signedUrl || '';
    }
    const stage = state.stages.find(item => item.id === issue.tahap_id);
    const period = stage ? state.periods.find(item => item.id === stage.periode_id) : null;
    const stageLabel = stage ? `${periodLabel(period)} · Tahap ${Number(stage.nomor_tahap)}` : 'Tahap tidak dicantumkan';
    const statusClass = issue.status === 'selesai' ? 'resolved' : issue.status === 'diperiksa' ? 'checking' : 'new';
    const statusOptions = Object.entries(ISSUE_STATUS_LABELS).map(([value, label]) => `<option value="${value}" ${issue.status === value ? 'selected' : ''}>${label}</option>`).join('');
    return `
      <article class="issue-report-card" data-issue-card="${escapeHtml(issue.id)}">
        <div class="issue-report-topline">
          <span class="issue-type-badge">${escapeHtml(ISSUE_TYPE_LABELS[issue.jenis_masalah] || 'Masalah laundry')}</span>
          <span class="issue-status-badge ${statusClass}">${escapeHtml(ISSUE_STATUS_LABELS[issue.status] || issue.status || 'Baru dilaporkan')}</span>
        </div>
        <div class="issue-report-main">
          <div class="issue-report-avatar">${escapeHtml(initials(issue.santri_nama_snapshot))}</div>
          <div class="issue-report-identity"><strong>${escapeHtml(issue.santri_nama_snapshot)}</strong><small>${escapeHtml(issue.jenjang_nama_snapshot || '-')} · Kamar ${escapeHtml(issue.kamar_nama_snapshot || '-')}</small></div>
          <div class="issue-report-date">${escapeHtml(dateLabel(issue.tanggal_ditemukan))}</div>
        </div>
        <details class="issue-detail"><summary>Lihat detail dan foto</summary><div class="issue-report-details">
          <div><small>Pakaian</small><strong>${escapeHtml(issue.nama_pakaian)}</strong></div>
          <div><small>Jumlah</small><strong>${fmtInt.format(Number(issue.jumlah_pakaian || 0))} potong</strong></div>
          <div class="wide"><small>Tahap</small><strong>${escapeHtml(stageLabel)}</strong></div>
          <div class="wide"><small>Keterangan</small><p>${escapeHtml(issue.deskripsi)}</p></div>
        </div>
        ${photoUrl ? `<a class="issue-photo-link" href="${escapeHtml(photoUrl)}" target="_blank" rel="noopener noreferrer"><img class="issue-photo-thumb" src="${escapeHtml(photoUrl)}" alt="Foto bukti laporan" loading="lazy"><span>↗ Lihat foto bukti</span></a>` : '<div class="issue-no-photo">Foto bukti tidak dilampirkan</div>'}</details>
        <div class="issue-report-actions">
          <label class="issue-status-control"><span>Status tindak lanjut</span><select class="issue-status-select" aria-label="Status tindak lanjut">${statusOptions}</select></label>
          <button class="btn btn-light btn-sm" type="button" data-issue-action="status" data-issue-id="${escapeHtml(issue.id)}">Simpan status</button>
          <button class="btn btn-whatsapp btn-sm" type="button" data-issue-action="whatsapp" data-issue-id="${escapeHtml(issue.id)}">☏ WhatsApp + Foto</button>
          <button class="btn btn-danger btn-sm" type="button" data-issue-action="delete" data-issue-id="${escapeHtml(issue.id)}" aria-label="Hapus laporan ${escapeHtml(issue.santri_nama_snapshot)}">Hapus laporan</button>
        </div>
      </article>`;
  }));
  if (request !== state.issueRequest) return;
  container.innerHTML = cards.join('');
}

function buildIssueWhatsAppMessage(issue) {
  const typeLabel = ISSUE_TYPE_LABELS[issue.jenis_masalah] || 'Masalah laundry';
  const stage = state.stages.find(item => item.id === issue.tahap_id);
  const period = stage ? state.periods.find(item => item.id === stage.periode_id) : null;
  const stageLabel = stage
    ? `${periodLabel(period)} · Tahap ${Number(stage.nomor_tahap)} · ${dateLabel(stage.tanggal_laundry)}`
    : 'Belum ditentukan';

  const followUpByType = {
    hilang: 'Boleh bantu cek apakah pakaian ini tertinggal atau tercampur dengan cucian lain, ya?',
    rusak: 'Mohon bantuannya untuk mengecek kondisi pakaian ini dan memberi kabar tindak lanjutnya, ya.',
    tidak_bersih: 'Mohon bantuannya untuk mengecek dan, jika memungkinkan, mencuci ulang pakaian ini, ya.',
    tertukar: 'Boleh bantu cek kembali dan mencocokkan pakaian ini dengan pemiliknya, ya?',
    jumlah_kurang: 'Mohon bantuannya untuk mengecek kembali jumlah pakaian pada proses ini, ya.',
    basah: 'Mohon bantuannya untuk memeriksa dan memastikan pakaian dikeringkan dengan baik, ya.',
    bau: 'Mohon bantuannya untuk mengecek penyebab bau dan menindaklanjuti bila perlu, ya.',
    lainnya: 'Mohon bantuannya untuk mengecek dan menindaklanjuti masalah ini, ya.'
  };

  const lines = [
    '🧺 *LAPORAN MASALAH LAUNDRY*',
    '',
    'Assalamu’alaikum, teman-teman. Izin info ada temuan laundry, ya.',
    '',
    '👤 *DATA SANTRI*',
    `• Nama: ${issue.santri_nama_snapshot || '-'}`,
    `• Jenjang: ${issue.jenjang_nama_snapshot || '-'}`,
    `• Kamar: ${issue.kamar_nama_snapshot || '-'}`,
    '',
    '👕 *DETAIL PAKAIAN*',
    `• Masalah: ${typeLabel}`,
    `• Pakaian: ${issue.nama_pakaian || '-'}`,
    `• Jumlah: ${Number(issue.jumlah_pakaian || 0)} potong`,
    `• Tanggal ditemukan: ${dateLabel(issue.tanggal_ditemukan)}`,
    `• Periode/tahap: ${stageLabel}`,
    '',
    '📝 *KETERANGAN*',
    issue.deskripsi || 'Tidak ada keterangan tambahan.'
  ];

  if (issue.foto_path) {
    lines.push(
      '',
      '📷 *Foto bukti:* Tersedia di laporan SILAS. Kalau belum ikut terkirim, mohon lampirkan foto saat mengirim pesan ini.'
    );
  } else {
    lines.push('', '📷 *Foto bukti:* Belum dilampirkan.');
  }

  lines.push(
    '',
    '🙏 *Mohon bantuan:*',
    followUpByType[issue.jenis_masalah] || followUpByType.lainnya,
    '',
    'Kalau sudah dicek, boleh kabari di grup ini ya supaya tindak lanjutnya bisa dicatat.',
    '',
    'Terima kasih banyak, teman-teman.',
    'Wassalamu’alaikum warahmatullahi wabarakatuh.'
  );

  return lines.join('\n');
}
async function shareIssueReportToWhatsApp(issueId, button) {
  const issue = state.issueReports.find(item => String(item.id) === String(issueId));
  if (!issue) return showToast('Laporan tidak ditemukan. Muat ulang daftar dan coba lagi.', 'error');

  const message = buildIssueWhatsAppMessage(issue);
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;

  if (!issue.foto_path) {
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    showToast('Pesan dibuka di WhatsApp. Laporan ini tidak memiliki foto bukti.', 'info');
    return;
  }

  // Buka jendela cadangan langsung pada interaksi pengguna agar tidak diblokir browser.
  const fallbackWindow = window.open('about:blank', '_blank');
  setBusy(button, true, 'Menyiapkan foto…');
  try {
    const { data: blob, error } = await state.supabase.storage.from(ISSUE_BUCKET).download(issue.foto_path);
    if (error) throw error;

    const fileType = blob?.type || 'image/jpeg';
    const extension = fileType.includes('png') ? 'png' : fileType.includes('webp') ? 'webp' : 'jpg';
    const file = new File([blob], `SILAS-bukti-${issue.id}.${extension}`, { type: fileType });

    // On supported phones/tablets, share the actual image file and message through the OS share sheet.
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      if (fallbackWindow && !fallbackWindow.closed) fallbackWindow.close();
      try {
        await navigator.share({
          files: [file],
          text: message,
          title: 'Laporan Masalah Laundry SILAS'
        });
        showToast('Pilih WhatsApp pada menu berbagi, lalu pilih grup laundry untuk mengirim pesan dan foto.', 'info', 'Siap dibagikan');
      } catch (shareError) {
        if (shareError?.name === 'AbortError') {
          showToast('Berbagi foto dibatalkan. Laporan tetap tersimpan.', 'info');
          return;
        }
        throw shareError;
      }
      return;
    }

    // Desktop/browser fallback: download the actual private photo, then open WhatsApp with text.
    const objectUrl = URL.createObjectURL(blob);
    const downloadLink = document.createElement('a');
    downloadLink.href = objectUrl;
    downloadLink.download = `SILAS-bukti-${issue.id}.${extension}`;
    downloadLink.style.display = 'none';
    document.body.appendChild(downloadLink);
    downloadLink.click();
    downloadLink.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);

    try {
      await navigator.clipboard.writeText(message);
    } catch (clipboardError) {
      console.warn('Clipboard tidak tersedia:', clipboardError);
    }

    if (fallbackWindow && !fallbackWindow.closed) {
      fallbackWindow.location.href = whatsappUrl;
    } else {
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    }

    showToast('Foto bukti sudah diunduh dan WhatsApp dibuka. Lampirkan foto SILAS-bukti yang baru diunduh sebelum mengirim.', 'info', 'Foto siap dilampirkan');
  } catch (error) {
    console.error('Berbagi foto gagal:', error);
    if (fallbackWindow && !fallbackWindow.closed) fallbackWindow.close();
    showToast(`Foto belum berhasil disiapkan: ${friendlyError(error)}. Coba lagi atau buka foto dari laporan.`, 'error');
  } finally {
    setBusy(button, false);
  }
}

async function deleteIssueReportFromWeb(issueId, button) {
  const issue = state.issueReports.find(item => String(item.id) === String(issueId));
  if (!issue) {
    showToast('Laporan tidak ditemukan. Muat ulang daftar dan coba lagi.', 'error');
    return;
  }

  const description = [
    'Hapus laporan masalah ini dari SILAS?',
    '',
    `Santri: ${issue.santri_nama_snapshot || '-'}`,
    `Pakaian: ${issue.nama_pakaian || '-'}`,
    `Masalah: ${ISSUE_TYPE_LABELS[issue.jenis_masalah] || issue.jenis_masalah || '-'}`,
    '',
    'Data laporan akan dihapus. Foto bukti terkait juga akan dihapus dari penyimpanan jika penghapusan berhasil.',
    'Data santri dan riwayat laundry tidak ikut dihapus.'
  ].join('\n');

  if (!window.confirm(description)) return;

  setBusy(button, true, 'Menghapus…');
  try {
    // Delete the report first so a failed database delete never removes its photo prematurely.
    const { data: deletedRow, error: deleteError } = await state.supabase
      .from('laporan_masalah_laundry')
      .delete()
      .eq('id', issueId)
      .select('id, foto_path')
      .maybeSingle();

    if (deleteError) throw deleteError;
    if (!deletedRow) {
      throw new Error('Laporan tidak terhapus. Periksa izin akses akun atau muat ulang daftar.');
    }

    state.issueReports = state.issueReports.filter(item => String(item.id) !== String(issueId));
    await renderIssueReports();

    if (deletedRow.foto_path) {
      const { error: photoDeleteError } = await state.supabase
        .storage
        .from(ISSUE_BUCKET)
        .remove([deletedRow.foto_path]);

      if (photoDeleteError) {
        console.error('Laporan terhapus tetapi foto gagal dihapus:', photoDeleteError);
        showToast('Laporan terhapus, tetapi foto bukti belum berhasil dihapus dari Storage. Minta admin memeriksa Storage.', 'warning', 'Perlu pemeriksaan foto');
        return;
      }
    }

    showToast('Laporan dan foto buktinya berhasil dihapus. Data santri tetap aman.', 'success', 'Laporan dihapus');
  } catch (error) {
    console.error('Hapus laporan gagal:', error);
    showToast(`Laporan belum berhasil dihapus: ${friendlyError(error)}`, 'error', 'Gagal menghapus');
    await loadIssueReports({ silent: true });
  } finally {
    setBusy(button, false);
  }
}

async function onIssueReportsAction(event) {
  const button = event.target.closest('[data-issue-action]');
  if (!button) return;
  const issueId = button.dataset.issueId;
  const issue = state.issueReports.find(item => String(item.id) === String(issueId));
  if (!issue) return;
  if (button.dataset.issueAction === 'whatsapp') {
    await shareIssueReportToWhatsApp(issueId, button);
    return;
  }
  if (button.dataset.issueAction === 'delete') {
    await deleteIssueReportFromWeb(issueId, button);
    return;
  }
  if (button.dataset.issueAction === 'status') {
    const card = button.closest('.issue-report-card');
    const status = card?.querySelector('.issue-status-select')?.value;
    if (!ISSUE_STATUS_LABELS[status]) return showToast('Pilih status yang valid.', 'error');
    setBusy(button, true, 'Menyimpan…');
    const now = new Date().toISOString();
    const payload = {
      status,
      updated_at: now,
      resolved_at: status === 'selesai' ? now : null,
      resolved_by: status === 'selesai' ? state.user?.id || null : null
    };
    const { error } = await state.supabase.from('laporan_masalah_laundry').update(payload).eq('id', issueId).select('id').single();
    setBusy(button, false);
    if (error) return showToast(`Status belum berhasil disimpan: ${friendlyError(error)}`, 'error');
    showToast(`Status laporan diperbarui: ${ISSUE_STATUS_LABELS[status]}.`, 'success');
    await loadIssueReports({ silent: true });
  }
}

async function previewReport() {
  const periodId = $('#reportPeriod').value;
  const summary = $('#reportSummary');
  if (!periodId) { summary.textContent = 'Pilih periode untuk melihat cakupan laporan.'; return; }
  const stages = state.stages.filter(stage => stage.periode_id === periodId);
  summary.textContent = 'Memuat ringkasan…';
  const { data, error } = await state.supabase.rpc('silas_ringkasan', { p_periode_id: periodId });
  if ($('#reportPeriod').value !== periodId) return;
  summary.textContent = error ? friendlyError(error) :
    `${stages.length} tahap terjadwal · ${data.kamar.length} kelompok kamar · ${data.santri} santri tercatat · ${fmt.format(data.kg)} kg`;
}

async function onGenerateReport(event) {
  event.preventDefault();
  hideMessage('#reportMessage');
  const periodId = $('#reportPeriod').value;
  const period = state.periods.find(item => item.id === periodId);
  if (!period) return showMessage('#reportMessage', 'Pilih periode yang valid.', 'error');
  const stages = state.stages.filter(stage => stage.periode_id === periodId).sort((a,b) => a.nomor_tahap - b.nomor_tahap);
  const button = event.submitter;
  setBusy(button, true, 'Menyusun PDF…');
  try {
    const stageIds = stages.map(stage => stage.id);
    let records = [];
    if (stageIds.length) {
      records = await readAll(() => state.supabase.from('catatan_laundry').select('*')
        .in('tahap_id', stageIds).order('santri_nama_snapshot').order('id'));
    }
    await createMonthlyPdf(period, stages, records);
    showMessage('#reportMessage', 'Laporan per kamar berhasil dibuat dan diunduh.', 'success');
    showToast('Laporan PDF berhasil dibuat.', 'success');
  } catch (error) {
    console.error(error);
    showMessage('#reportMessage', friendlyError(error), 'error');
  } finally {
    setBusy(button, false);
  }
}

function safePdfText(value) { return String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim(); }
function addPdfLogo(doc, dataUrl, x, y, w, h, fallbackLabel) {
  if (dataUrl) {
    try {
      const format = dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      doc.addImage(dataUrl, format, x, y, w, h, undefined, 'FAST');
      return;
    } catch (error) { console.warn('Logo tidak dapat ditambahkan ke PDF', error); }
  }
  doc.setDrawColor(180,190,205); doc.setLineWidth(.35); doc.roundedRect(x,y,w,h,1.5,1.5,'S');
  doc.setFont('helvetica','bold'); doc.setFontSize(6); doc.setTextColor(100,116,139);
  const lines = doc.splitTextToSize(fallbackLabel, w-3);
  doc.text(lines, x+w/2, y+h/2, {align:'center', baseline:'middle'});
}

// Logo berlatar putih dibuat tembus pandang agar menyatu dengan kertas krem.
async function removeWhiteBackground(dataUrl) {
  if (!dataUrl) return null;
  const image = new Image();
  image.src = dataUrl;
  try { await image.decode(); } catch { return null; }
  const scale = Math.min(1, 900 / image.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    if (Math.min(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]) > 225) pixels.data[i + 3] = 0;
  }
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/png');
}

// QR halaman pengenalan: https://farhanassq-lab.github.io/SistemLaundryDayah_Ruhul_Qurani/landing.html
// Bila alamat web berubah, kode ini harus dibuat ulang.
const LANDING_QR = [
  '1111111000101110101110010011101111111',
  '1000001000000110011011000101101000001',
  '1011101011101111100011101010101011101',
  '1011101010101000110110101110101011101',
  '1011101010011111111010110010101011101',
  '1000001011111010000010100001101000001',
  '1111111010101010101010101010101111111',
  '0000000010111110101111010011000000000',
  '1011111001011101001100101111101111100',
  '1111100001010001111111010011111101010',
  '0011011110001000001001101101011001111',
  '1000110110101000100011000011100010001',
  '0011011111011100110000111110011010111',
  '0100010101010100110101010010100100010',
  '0000011110110101110011101011010111011',
  '1001010001111011011111010010110110001',
  '1101101000001101100110111110011010111',
  '0000010100001011001110010010111101110',
  '0000111011011011111001000001101100011',
  '1101100011111001000001010011111000001',
  '0101011000010101010100111101011011000',
  '0011100110000000100110111000110001000',
  '1100001011011011001011001101101111011',
  '0110110011110111100001111001000110000',
  '1111001100100000001100101111111010110',
  '1111100110010001100111011100110100000',
  '1000001100111010000001100011001101011',
  '1001100001101100101111101011000010011',
  '1000011111010000010100111110111111110',
  '0000000010100001111110010001100011000',
  '1111111000011111110000100000101010111',
  '1000001011100001111111001010100011011',
  '1011101011011000100100101111111110111',
  '1011101010100111001101010101011011001',
  '1011101011111011100010001011100000011',
  '1000001000111111000111010001111010001',
  '1111111011000111010000011110011010111',
];

// Laporan per kamar bergaya ketikan mesin tik.
async function createMonthlyPdf(period, stages, records) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297, margin = 10, contentWidth = pageWidth - margin * 2, center = pageWidth / 2, tableTop = 58;
  const settings = state.reportSettings || {};
  let defaultLogo = null;
  if (!settings.logo_laundry_data) {
    try { defaultLogo = await imageUrlToDataUrl('./assets/landing/logo-bud-rq.jpg'); } catch (error) { console.warn('Logo BUD RQ tidak dapat dimuat', error); }
  }
  const logo = await removeWhiteBackground(settings.logo_laundry_data || defaultLogo);
  const dayah = safePdfText(settings.nama_dayah || 'Dayah Ruhul Qur’ani');
  const title = safePdfText(settings.judul_laporan || 'REKAPITULASI LAUNDRY SANTRI').toLocaleUpperCase('id-ID');
  const number = Number(period?.nomor_periode || 0);
  const dates = stages.map(s => s.tanggal_laundry).filter(Boolean).sort();
  const rangeText = dates.length ? `${dateLabel(dates[0])} - ${dateLabel(dates[dates.length - 1])}` : 'Jadwal belum diatur';
  const ink = [25, 25, 25], faded = [95, 95, 95], navy = [31, 56, 100];
  const site = 'https://farhanassq-lab.github.io/SistemLaundryDayah_Ruhul_Qurani/landing.html';
  const stageById = new Map(stages.map(s => [s.id, Number(s.nomor_tahap)]));

  doc.setProperties({ title: `${title} - Periode ${number}`, author: dayah, creator: 'SILAS' });

  const missing = row => row.jumlah_pakaian === null || row.jumlah_pakaian === undefined;
  const total = rows => rows.reduce((sum, row) => {
    sum.kg += Number(row.berat_kg || 0);
    if (missing(row)) sum.missing += 1;
    else { sum.pieces += Number(row.jumlah_pakaian); sum.known += 1; }
    return sum;
  }, { kg: 0, pieces: 0, known: 0, missing: 0 });
  const kgText = sum => fmt.format(sum.kg);
  const pcsText = sum => `${sum.known ? fmtInt.format(sum.pieces) : '-'}${sum.missing ? '*' : ''}`;
  const cellPair = rows => rows.length ? [kgText(total(rows)), pcsText(total(rows))] : ['-', '-'];
  const studentKey = row => row.santri_id || row.santri_nama_snapshot;

  const write = (text, x, y, size, style = 'normal', options = { align: 'center' }, color = ink) => {
    doc.setFont('courier', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
    doc.text(text, x, y, options);
  };
  const rule = (y, width = 0.5) => {
    doc.setDrawColor(...ink);
    doc.setLineWidth(width);
    doc.line(margin, y, pageWidth - margin, y);
  };

  // Watermark digambar paling awal sehingga berada di belakang tulisan dan tabel.
  function watermark() {
    if (!logo) return;
    const size = doc.getImageProperties(logo);
    const width = 120, height = width * size.height / size.width;
    doc.saveGraphicsState();
    doc.setGState(new doc.GState({ opacity: 0.1 }));
    doc.addImage(logo, 'PNG', center - width / 2, 124 - height / 2, width, height, 'logo-bud', 'FAST');
    doc.restoreGraphicsState();
  }

  // QR digambar sebagai kotak vektor agar tetap tajam saat dicetak.
  function qrCode(x, y, size) {
    const cell = size / LANDING_QR.length;
    doc.setFillColor(0, 0, 0);
    LANDING_QR.forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit === '1') doc.rect(x + c * cell, y + r * cell, cell + 0.02, cell + 0.02, 'F');
    }));
    doc.link(x, y, size, size, { url: site });
    write('Pindai: kenali SILAS', x + size / 2, y + size + 3.4, 7, 'normal', { align: 'center' }, faded);
  }

  function header(group) {
    watermark();
    if (logo) {
      const size = doc.getImageProperties(logo);
      const scale = Math.min(48 / size.width, 18 / size.height);
      doc.addImage(logo, 'PNG', center - size.width * scale / 2, 7, size.width * scale, size.height * scale, 'logo-bud', 'FAST');
    }
    qrCode(pageWidth - margin - 23, 8, 23);
    write('UNIT LAUNDRY SANTRI', center, 28, 10, 'bold');
    write(dayah.toLocaleUpperCase('id-ID'), center, 32.8, 12.5, 'bold');
    const address = [safePdfText(settings.alamat), safePdfText(settings.kontak)].filter(Boolean).join('  |  ');
    if (address) write(doc.splitTextToSize(address, 240)[0], center, 36.8, 8, 'normal', { align: 'center' }, faded);
    rule(39.2, 0.7);
    rule(40.3, 0.2);

    write(`${title} - PERIODE ${number}`, center, 47, 11.5, 'bold');
    if (!group) return;
    write(`Jenjang : ${group.level}`, margin, 55, 9.5, 'bold', {});
    write(`Kamar : ${group.room}`, pageWidth - margin, 55, 9.5, 'bold', { align: 'right' });
  }

  const groupKey = row => JSON.stringify([row.jenjang_nama_snapshot || 'Jenjang belum diisi', row.kamar_nama_snapshot || 'Kamar belum diisi']);
  const groups = [...new Set(records.map(groupKey))].map(k => {
    const [level, room] = JSON.parse(k);
    return { level, room, rows: records.filter(row => groupKey(row) === k) };
  }).sort((a, b) => a.room.localeCompare(b.room, 'id', { numeric: true }) || a.level.localeCompare(b.level, 'id'));

  if (!groups.length) {
    header(null);
    write(`Belum ada catatan laundry pada Periode ${number}.`, center, 75, 11);
  }

  const nameWidth = stages.length > 8 ? 40 : 48;
  const totalWidth = 15;
  const subWidth = (contentWidth - 7 - nameWidth - totalWidth * 2) / Math.max(stages.length * 2, 1);
  const pieceLabel = stages.length > 8 ? 'Ptg' : 'Potong';
  const lastColumn = stages.length * 2 + 3;
  const columnStyles = { 0: { cellWidth: 7, halign: 'center' }, 1: { cellWidth: nameWidth } };
  stages.forEach((_, i) => {
    columnStyles[i * 2 + 2] = { cellWidth: subWidth, halign: 'center', fontStyle: 'bold' };
    columnStyles[i * 2 + 3] = { cellWidth: subWidth, halign: 'center', textColor: navy };
  });
  columnStyles[lastColumn - 1] = { cellWidth: totalWidth, halign: 'center', fontStyle: 'bold' };
  columnStyles[lastColumn] = { cellWidth: totalWidth, halign: 'center', fontStyle: 'bold', textColor: navy };
  const fontSize = stages.length > 10 ? 6.6 : stages.length > 8 ? 7.2 : 8;
  const middle = { halign: 'center', valign: 'middle' };

  groups.forEach((group, index) => {
    if (index) doc.addPage();
    const students = [...new Set(group.rows.map(studentKey))]
      .map(id => group.rows.filter(row => studentKey(row) === id))
      .sort((a, b) => String(a[0].santri_nama_snapshot).localeCompare(String(b[0].santri_nama_snapshot), 'id'));
    const forStage = (rows, stage) => rows.filter(row => stageById.get(row.tahap_id) === Number(stage.nomor_tahap));
    autoTable(doc, {
      startY: tableTop,
      theme: 'grid',
      margin: { left: margin, right: margin, top: tableTop, bottom: 15 },
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: { font: 'courier', fontSize, textColor: ink, fillColor: false, lineColor: [140, 140, 140], lineWidth: 0.15, valign: 'middle', cellPadding: { top: 0.9, bottom: 0.9, left: 0.4, right: 0.4 } },
      headStyles: { fillColor: false, textColor: ink, fontStyle: 'bold', halign: 'center', lineColor: ink, lineWidth: 0.25 },
      columnStyles,
      head: [
        [{ content: 'No', rowSpan: 2, styles: middle }, { content: 'Nama Santri', rowSpan: 2, styles: middle },
          ...stages.map(s => ({ content: `Tahap ${s.nomor_tahap}\n${shortDate(s.tanggal_laundry)}`, colSpan: 2 })),
          { content: 'TOTAL', colSpan: 2, styles: middle }],
        [...stages.flatMap(() => ['Kg', { content: pieceLabel, styles: { textColor: navy } }]), 'Kg', { content: pieceLabel, styles: { textColor: navy } }]
      ],
      body: students.map((rows, i) => {
        const t = total(rows);
        return [i + 1, safePdfText(rows[0].santri_nama_snapshot || 'Tanpa nama'),
          ...stages.flatMap(s => cellPair(forStage(rows, s))), kgText(t), pcsText(t)];
      }),
      willDrawPage: () => header(group),
      // Garis tebal pemisah antartahap supaya pasangan Kg dan Potong tidak tertukar.
      didDrawCell: data => {
        if (data.column.index >= 2 && data.column.index % 2 === 0) {
          doc.setDrawColor(...ink);
          doc.setLineWidth(0.45);
          doc.line(data.cell.x, data.cell.y, data.cell.x, data.cell.y + data.cell.height);
        }
      }
    });
  });

  const pages = doc.getNumberOfPages();
  const note = records.some(missing) ? '  |  * catatan lama tanpa jumlah pakaian' : '';
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...ink);
    doc.setLineWidth(0.2);
    doc.line(margin, 197, pageWidth - margin, 197);
    write(`Kg = berat  |  Potong/Ptg = jumlah pakaian${note}`, margin, 201, 7, 'normal', {}, faded);
    write(`Halaman ${page} dari ${pages}`, pageWidth - margin, 201, 7, 'normal', { align: 'right' }, faded);
    write('Dicetak melalui web SILAS - Sistem Informasi Laundry Santri', center, 201, 7, 'normal', { align: 'center' }, faded);
    doc.setTextColor(...navy);
    doc.textWithLink(site.replace('https://', ''), center - doc.getTextWidth(site.replace('https://', '')) / 2, 204.5, { url: site });
  }

  doc.save(`SILAS-Rekap-Laundry-Periode-${number}.pdf`);
}
async function imageUrlToDataUrl(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Gagal memuat gambar.');
  const blob = await response.blob();
  return await new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function loadReportSettings() {
  const { data, error } = await state.supabase.from('pengaturan_laporan').select('*').eq('id',1).maybeSingle();
  if (error) {
    console.warn('Pengaturan laporan belum tersedia. Jalankan sql/03_periode_dan_pengaturan.sql.', error);
    renderReportSettingsForm();
    return;
  }
  if (data) state.reportSettings = {...state.reportSettings, ...data};
  renderReportSettingsForm();
}

function renderReportSettingsForm() {
  const settings = state.reportSettings;
  if (!$('#settingDayahName')) return;
  $('#settingDayahName').value = settings.nama_dayah || 'Dayah Ruhul Qur’ani';
  $('#settingAddress').value = settings.alamat || '';
  $('#settingContact').value = settings.kontak || '';
  $('#settingReportTitle').value = settings.judul_laporan || 'REKAPITULASI LAUNDRY SANTRI';
  $('#settingDirectorName').value = settings.nama_direktur || '';
  $('#settingDirectorRole').value = settings.jabatan_direktur || 'Direktur Badan Usaha Dayah Ruhul Qur’ani';
  $('#settingDirectorQuote').value = settings.kata_direktur || 'Kebersihan dan kerapian adalah bagian dari pelayanan. Semoga setiap ikhtiar memudahkan santri dalam menuntut ilmu.';
  renderReportLogoPreviews();
  renderDirectorPhotoPreview();
  renderDirectorCard();
  updateReportSettingsPreview();
}

function directorPlaceholderMarkup(label = 'Foto direktur ditambahkan melalui Pengaturan') {
  return `<div class="director-photo-placeholder"><span>DRQ</span><small>${escapeHtml(label)}</small></div>`;
}

function renderDirectorPhotoPreview() {
  const container = $('#directorPhotoPreview');
  if (!container) return;
  container.innerHTML = state.reportSettings.foto_direktur_data
    ? `<img src="${escapeHtml(state.reportSettings.foto_direktur_data)}" alt="Pratinjau foto direktur">`
    : directorPlaceholderMarkup('Unggah foto direktur');
}

function renderDirectorCard() {
  const photo = $('#directorDashboardPhoto');
  if (!photo) return;
  const settings = state.reportSettings || {};
  photo.innerHTML = settings.foto_direktur_data
    ? `<img src="${settings.foto_direktur_data}" alt="Foto ${escapeHtml(settings.nama_direktur || 'Direktur')}" loading="lazy">`
    : directorPlaceholderMarkup('Foto resmi dapat ditambahkan melalui Pengaturan');
  $('#directorDashboardName').textContent = settings.nama_direktur?.trim() || 'Nama Direktur';
  $('#directorDashboardRole').textContent = settings.jabatan_direktur?.trim() || 'Direktur Badan Usaha Dayah Ruhul Qur’ani';
  $('#directorDashboardQuote').textContent = settings.kata_direktur?.trim() || 'Kebersihan dan kerapian adalah bagian dari pelayanan. Semoga setiap ikhtiar memudahkan santri dalam menuntut ilmu.';
}

async function onDirectorPhotoChange(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!['image/png','image/jpeg','image/webp'].includes(file.type)) {
    showToast('Gunakan foto PNG, JPG, atau WebP.', 'error'); event.target.value = ''; return;
  }
  if (file.size > 1024 * 1024) {
    showToast('Ukuran foto maksimal 1 MB agar pengaturan tetap ringan.', 'error'); event.target.value = ''; return;
  }
  try {
    state.reportSettings.foto_direktur_data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    renderDirectorPhotoPreview();
    renderDirectorCard();
  } catch (error) {
    showToast('Foto tidak dapat dibaca. Coba pilih file lain.', 'error');
  }
}

function renderLogoPreview(containerId, dataUrl, placeholder, defaultData = null) {
  const container = $(`#${containerId}`);
  if (!container) return;
  container.replaceChildren();
  const data = dataUrl || defaultData;
  if (data) {
    const img = document.createElement('img'); img.src = data; img.alt = placeholder; container.append(img);
  } else {
    const span = document.createElement('span'); span.textContent = placeholder; container.append(span);
  }
}

function renderReportLogoPreviews() {
  renderLogoPreview('laundryLogoPreview', state.reportSettings.logo_laundry_data, 'Logo Laundry BUD_RQ');
  renderLogoPreview('dayahLogoPreview', state.reportSettings.logo_dayah_data, 'Logo Dayah', state.defaultDayahLogoData);
  renderLogoPreview('previewLaundryLogo', state.reportSettings.logo_laundry_data, 'Logo Laundry');
  renderLogoPreview('previewDayahLogo', state.reportSettings.logo_dayah_data, 'Logo Dayah', state.defaultDayahLogoData);
  const hero = $('#heroLaundryLogo');
  if (hero) {
    hero.replaceChildren();
    if (state.reportSettings.logo_laundry_data) {
      const img=document.createElement('img'); img.src=state.reportSettings.logo_laundry_data; img.alt='Logo Laundry BUD_RQ'; img.className='hero-uploaded-laundry-logo'; hero.append(img);
    } else {
      const icon=document.createElement('span'); icon.className='laundry-placeholder-icon'; icon.textContent='♧'; hero.append(icon);
      const copy=document.createElement('div'); copy.innerHTML='<strong>Logo Laundry BUD_RQ</strong><small>Tambahkan melalui Pengaturan Laporan</small>'; hero.append(copy);
    }
  }
  updateReportSettingsPreview();
}

function updateReportSettingsPreview() {
  if (!$('#previewDayahName')) return;
  $('#previewDayahName').textContent = ($('#settingDayahName').value || 'Nama Dayah').toLocaleUpperCase('id-ID');
  $('#previewAddress').textContent = 'Informasi PDF: Jenjang dan Kamar';
  $('#previewContact').textContent = 'Watermark siluet RQ · Footer dekoratif';
  $('#previewReportTitle').textContent = ($('#settingReportTitle').value || 'Judul laporan').toLocaleUpperCase('id-ID');
}

async function onLogoFileChange(event, property) {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!['image/png','image/jpeg'].includes(file.type)) { showToast('Gunakan file logo PNG atau JPG.', 'error'); event.target.value=''; return; }
  if (file.size > 1024*1024) { showToast('Ukuran logo maksimal 1 MB.', 'error'); event.target.value=''; return; }
  try {
    state.reportSettings[property] = await new Promise((resolve,reject) => {
      const reader = new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=reject; reader.readAsDataURL(file);
    });
    renderReportLogoPreviews();
  } catch (error) { showToast('Gagal membaca file logo.', 'error'); }
}

async function onSaveReportSettings(event) {
  event.preventDefault();
  hideMessage('#reportSettingsMessage');
  const payload = {
    id:1,
    nama_dayah:$('#settingDayahName').value.trim(),
    alamat:$('#settingAddress').value.trim(),
    kontak:$('#settingContact').value.trim(),
    judul_laporan:$('#settingReportTitle').value.trim(),
    logo_dayah_data:state.reportSettings.logo_dayah_data || null,
    logo_laundry_data:state.reportSettings.logo_laundry_data || null,
    nama_direktur:$('#settingDirectorName').value.trim(),
    jabatan_direktur:$('#settingDirectorRole').value.trim() || 'Direktur Badan Usaha Dayah Ruhul Qur’ani',
    kata_direktur:$('#settingDirectorQuote').value.trim(),
    foto_direktur_data:state.reportSettings.foto_direktur_data || null,
    updated_at:new Date().toISOString()
  };
  if (!payload.nama_dayah || !payload.judul_laporan) return showMessage('#reportSettingsMessage','Nama dayah dan judul laporan wajib diisi.','error');
  const button = event.submitter || $('#saveReportSettingsBtn'); setBusy(button,true,'Menyimpan…');
  const {data,error} = await state.supabase.from('pengaturan_laporan').upsert(payload,{onConflict:'id'}).select().single();
  setBusy(button,false);
  if (error) return showMessage('#reportSettingsMessage',`${friendlyError(error)}. Pastikan script sql/03_periode_dan_pengaturan.sql sudah dijalankan.`, 'error');
  state.reportSettings = {...state.reportSettings,...data};
  renderReportSettingsForm();
  showMessage('#reportSettingsMessage','Pengaturan logo laporan berhasil disimpan dan akan digunakan pada PDF berikutnya.','success');
  showToast('Pengaturan logo laporan disimpan.','success');
}

function resetReportSettingsForm() {
  state.reportSettings = {id:1,nama_dayah:'Dayah Ruhul Qur’ani',alamat:'',kontak:'',judul_laporan:'REKAPITULASI LAUNDRY SANTRI',logo_dayah_data:null,logo_laundry_data:null,nama_direktur:'',jabatan_direktur:'Direktur Badan Usaha Dayah Ruhul Qur’ani',kata_direktur:'Kebersihan dan kerapian adalah bagian dari pelayanan. Semoga setiap ikhtiar memudahkan santri dalam menuntut ilmu.',foto_direktur_data:null};
  $('#laundryLogoFile').value=''; $('#dayahLogoFile').value=''; $('#directorPhotoFile').value='';
  renderReportSettingsForm();
  showMessage('#reportSettingsMessage','Nilai default dipulihkan di formulir. Klik Simpan untuk menerapkannya ke laporan.','info');
}

if (!configured) {
  $('#configWarning').classList.remove('hidden');
  $('#authScreen').classList.add('hidden');
  $('#appShell').classList.add('hidden');
} else {
  initializeSilasApp();
}