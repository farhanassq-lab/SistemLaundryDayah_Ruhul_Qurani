// Fitur: edit catatan, jenjang & kamar, impor santri dari Excel.
const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';

export function initKelola(app) {
  const { state, $, escapeHtml, showToast, friendlyError, setBusy, refreshAll } = app;
  const key = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('id-ID');
  const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ');
  const rpc = async (name, args) => {
    const { data, error } = await state.supabase.rpc(name, args);
    if (error) throw error;
    return data;
  };

  // ---------- Edit catatan ----------
  const dialog = $('#editRecordDialog');
  let editingId = null;

  function openEdit(record) {
    editingId = record.id;
    const students = state.santri.filter(s => (s.status_aktif && s.kamar) || s.id === record.santri_id);
    $('#editStudent').innerHTML = students.map(s =>
      `<option value="${escapeHtml(s.id)}">${escapeHtml(s.nama)} · ${escapeHtml(s.kamar?.nama || '-')}</option>`).join('');
    $('#editStudent').value = record.santri_id;
    $('#editWeight').value = record.berat_kg;
    $('#editPieces').value = record.jumlah_pakaian ?? '';
    $('#editError').textContent = '';
    dialog.showModal();
  }
  $('#editCancel').addEventListener('click', () => dialog.close());
  $('#editRecordForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#editSave');
    setBusy(button, true, 'Menyimpan…');
    try {
      await rpc('silas_ubah_catatan', {
        p_id: editingId, p_santri_id: $('#editStudent').value,
        p_berat: Number($('#editWeight').value), p_pakaian: Number($('#editPieces').value)
      });
      dialog.close();
      showToast('Catatan diperbarui.', 'success');
      await app.reloadRecords();
    } catch (error) {
      $('#editError').textContent = /duplicate key|unique/i.test(error.message)
        ? 'Santri tersebut sudah punya catatan pada tahap ini.' : friendlyError(error);
    } finally { setBusy(button, false); }
  });

  // ---------- Jenjang & kamar ----------
  function renderMaster() {
    const options = state.jenjang.map(j => `<option value="${j.id}">${escapeHtml(j.nama)}</option>`).join('');
    const old = $('#roomLevel').value;
    $('#roomLevel').innerHTML = `<option value="">Pilih jenjang</option>${options}`;
    $('#roomLevel').value = old;
    $('#masterList').innerHTML = state.jenjang.length ? state.jenjang.map(level => `
      <div class="master-level">
        <div class="master-head"><strong>${escapeHtml(level.nama)}</strong>
          <button type="button" class="text-btn" data-rename-level="${level.id}">Ubah nama</button></div>
        <div class="master-rooms">${state.kamar.filter(r => String(r.jenjang_id) === String(level.id)).map(room =>
          `<button type="button" class="room-chip" data-rename-room="${room.id}" title="Ubah nama kamar">${escapeHtml(room.nama)} ✎</button>`
        ).join('') || '<span class="muted">Belum ada kamar</span>'}</div>
      </div>`).join('') : '<p class="empty-state">Belum ada jenjang.</p>';
  }

  async function saveMaster(name, args, button, message) {
    setBusy(button, true, 'Menyimpan…');
    try {
      await rpc(name, args);
      await refreshAll();
      showToast(message, 'success');
      return true;
    } catch (error) {
      showToast(friendlyError(error), 'error');
      return false;
    } finally { setBusy(button, false); }
  }
  $('#levelForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (await saveMaster('silas_simpan_jenjang', { p_nama: $('#levelName').value }, event.submitter, 'Jenjang ditambahkan.')) $('#levelName').value = '';
  });
  $('#roomForm').addEventListener('submit', async event => {
    event.preventDefault();
    const args = { p_nama: $('#roomName').value, p_jenjang_id: Number($('#roomLevel').value) };
    if (await saveMaster('silas_simpan_kamar', args, event.submitter, 'Kamar ditambahkan.')) $('#roomName').value = '';
  });
  $('#masterList').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const isLevel = 'renameLevel' in button.dataset;
    const id = isLevel ? button.dataset.renameLevel : button.dataset.renameRoom;
    const item = (isLevel ? state.jenjang : state.kamar).find(x => String(x.id) === id);
    const name = window.prompt(`Nama baru untuk ${item.nama}:`, item.nama);
    if (!name || clean(name) === item.nama) return;
    saveMaster(isLevel ? 'silas_simpan_jenjang' : 'silas_simpan_kamar',
      isLevel ? { p_nama: name, p_id: item.id } : { p_nama: name, p_jenjang_id: item.jenjang_id, p_id: item.id },
      button, 'Nama diperbarui.');
  });

  // ---------- Impor santri ----------
  let rows = [];
  let XLSX;
  const loadXlsx = async () => (XLSX ||= await import(XLSX_URL));
  const findRoom = (level, room) => state.kamar.find(r => key(r.nama) === key(room) && key(r.jenjang?.nama) === key(level));

  $('#templateBtn').addEventListener('click', async () => {
    try {
      await loadXlsx();
      const sheet = XLSX.utils.aoa_to_sheet([['Nama', 'NIS', 'Jenjang', 'Kamar']]);
      sheet['!cols'] = [{ wch: 32 }, { wch: 16 }, { wch: 16 }, { wch: 18 }];
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Santri');
      XLSX.writeFile(book, 'Template-Impor-Santri.xlsx');
    } catch (error) { showToast(`Template gagal dibuat: ${friendlyError(error)}`, 'error'); }
  });

  function validate() {
    const createRooms = $('#importCreateRooms').checked;
    const nisSeen = new Set(state.santri.filter(s => s.nis).map(s => key(s.nis)));
    const nameSeen = new Set(state.santri.map(s => `${key(s.nama)}|${s.kamar_id}`));
    const fileSeen = new Set();
    for (const row of rows) {
      const room = findRoom(row.jenjang, row.kamar);
      const twin = `${key(row.nama)}|${key(row.jenjang)}|${key(row.kamar)}`;
      row.error = '';
      if (!row.nama || !row.jenjang || !row.kamar) row.error = 'Nama, Jenjang, dan Kamar wajib diisi';
      else if (row.nama.length > 150) row.error = 'Nama terlalu panjang';
      else if (row.nis && nisSeen.has(key(row.nis))) row.error = 'NIS sudah ada';
      else if (!row.nis && ((room && nameSeen.has(`${key(row.nama)}|${room.id}`)) || fileSeen.has(twin))) row.error = 'Nama sudah ada di kamar ini';
      else if (!room && !createRooms) row.error = 'Kamar belum terdaftar';
      if (!row.error) { if (row.nis) nisSeen.add(key(row.nis)); fileSeen.add(twin); }
    }
    const valid = rows.filter(r => !r.error).length;
    const bad = rows.filter(r => r.error);
    $('#importPreview').innerHTML = rows.length ? `
      <p><strong>${valid} santri siap diimpor</strong>${bad.length ? ` · ${bad.length} baris dilewati` : ''}</p>
      ${bad.length ? `<ul class="import-errors">${bad.slice(0, 50).map(r =>
        `<li>Baris ${r.line}: ${escapeHtml(r.nama || '(tanpa nama)')} — ${r.error}</li>`).join('')}</ul>` : ''}` : '';
    $('#importBtn').disabled = !valid;
  }

  function cellText(sheet, r, c) {
    const cell = c < 0 ? null : sheet[XLSX.utils.encode_cell({ r, c })];
    if (!cell) return '';
    // Pertahankan nol di depan NIS yang diformat angka.
    if (cell.t === 'n' && /^0\d+$/.test(cell.w || '')) return cell.w;
    return clean(cell.v);
  }

  $('#importFile').addEventListener('change', async event => {
    const file = event.target.files[0];
    rows = [];
    validate();
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran file maksimal 5 MB.');
      await loadXlsx();
      const csv = /\.csv$/i.test(file.name);
      const book = csv ? XLSX.read(await file.text(), { type: 'string', raw: true })
        : XLSX.read(await file.arrayBuffer(), { cellNF: true, cellText: true });
      const sheet = book.Sheets[book.SheetNames[0]];
      if (!sheet?.['!ref']) throw new Error('File kosong.');
      const range = XLSX.utils.decode_range(sheet['!ref']);
      const columns = {};
      for (let c = range.s.c; c <= range.e.c; c++) columns[key(cellText(sheet, range.s.r, c))] = c;
      if (['nama', 'jenjang', 'kamar'].some(name => !(name in columns))) {
        throw new Error('Baris pertama harus berisi kolom Nama, NIS, Jenjang, dan Kamar.');
      }
      for (let r = range.s.r + 1; r <= range.e.r; r++) {
        const get = name => cellText(sheet, r, columns[name] ?? -1);
        const row = { line: r + 1, nama: get('nama'), nis: get('nis'), jenjang: get('jenjang'), kamar: get('kamar') };
        if (row.nama || row.nis || row.jenjang || row.kamar) rows.push(row);
      }
      if (!rows.length) throw new Error('Tidak ada baris data.');
      if (rows.length > 2000) { rows = []; throw new Error('Maksimal 2.000 baris sekali impor.'); }
      validate();
    } catch (error) {
      rows = [];
      $('#importBtn').disabled = true;
      $('#importPreview').innerHTML = `<p class="import-errors">${escapeHtml(friendlyError(error))}</p>`;
    }
  });
  $('#importCreateRooms').addEventListener('change', validate);

  $('#importBtn').addEventListener('click', async () => {
    const button = $('#importBtn');
    validate();
    const valid = rows.filter(r => !r.error);
    if (!valid.length || !window.confirm(`Impor ${valid.length} santri?`)) return;
    setBusy(button, true, 'Mengimpor…');
    let done = 0;
    try {
      const levels = new Map(state.jenjang.map(j => [key(j.nama), j.id]));
      const rooms = new Map(state.kamar.map(r => [`${key(r.jenjang?.nama)}|${key(r.nama)}`, r.id]));
      for (const row of valid) {
        const roomKey = `${key(row.jenjang)}|${key(row.kamar)}`;
        if (rooms.has(roomKey)) continue;
        if (!levels.has(key(row.jenjang))) levels.set(key(row.jenjang), await rpc('silas_simpan_jenjang', { p_nama: row.jenjang }));
        rooms.set(roomKey, await rpc('silas_simpan_kamar', { p_nama: row.kamar, p_jenjang_id: levels.get(key(row.jenjang)) }));
      }
      for (let i = 0; i < valid.length; i += 100) {
        const batch = valid.slice(i, i + 100).map(row => ({
          nama: row.nama, nis: row.nis || null,
          kamar_id: rooms.get(`${key(row.jenjang)}|${key(row.kamar)}`), status_aktif: true
        }));
        const { error } = await state.supabase.from('santri').insert(batch);
        if (error) throw error;
        done += batch.length;
      }
      showToast(`${done} santri berhasil diimpor.`, 'success');
      $('#importPreview').innerHTML = `<p><strong>${done} santri berhasil diimpor.</strong></p>`;
    } catch (error) {
      $('#importPreview').innerHTML = `<p class="import-errors">${done} santri masuk, lalu berhenti: ${escapeHtml(friendlyError(error))}</p>`;
    }
    rows = [];
    $('#importFile').value = '';
    setBusy(button, false);
    button.disabled = true;
    await refreshAll();
  });

  return { openEdit, renderMaster };
}
