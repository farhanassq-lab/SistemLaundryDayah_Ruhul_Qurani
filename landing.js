(() => {
  'use strict';
  document.getElementById('year').textContent = new Date().getFullYear();

  document.querySelectorAll('.flip').forEach(card => card.addEventListener('click', () => {
    card.setAttribute('aria-pressed', String(card.getAttribute('aria-pressed') !== 'true'));
  }));

  const aamiin = document.getElementById('aamiin');
  aamiin.addEventListener('click', () => {
    aamiin.textContent = 'Jazakumullahu khairan';
    aamiin.classList.remove('terkirim');
    void aamiin.offsetWidth;
    aamiin.classList.add('terkirim');
  });

  const tenang = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Panggung kartu: empat tahap, bergantian peran santri dan laundry.
  const panggung = document.getElementById('kartu');
  if (panggung) {
    const q = s => panggung.querySelector(s);
    const semua = s => [...panggung.querySelectorAll(s)];
    const lembar = q('.lembar'), pena = q('.pena'), hitung = q('#hitung'), tukar = q('.tukar'), putarBtn = q('#ulang');
    const TAHAP = [null,
      { peran: 'santri', teks: 'Santri menulis rincian pakaiannya' },
      { peran: 'laundry', teks: 'Laundry menimbang, mengisi bukti, lalu cap' },
      { peran: 'laundry', teks: 'Bukti serah disobek, diberikan ke santri' },
      { peran: 'santri', teks: 'Pakaian kembali: santri mencocokkan' }];
    const isian = {
      1: semua('.isi .w').filter(el => !el.closest('.berat')),
      2: semua('.berat .w, .stub .w:not(.balik)')
    };
    let token = 0, tahapKini = 0;
    const jeda = ms => new Promise(r => setTimeout(r, ms));
    const ukur = () => {
      const stub = q('.stub'), tinggi = stub.offsetTop + stub.offsetHeight + lembar.offsetWidth * 0.08;
      if (lembar.offsetWidth) lembar.style.setProperty('--rasio', (lembar.offsetWidth / tinggi).toFixed(3));
    };

    // Keadaan kartu tepat sebelum tahap ke-n dimulai.
    const siapkan = n => {
      panggung.classList.add('main');
      semua('.ada').forEach(el => el.classList.remove('ada'));
      if (n > 1) isian[1].forEach(el => el.classList.add('ada'));
      if (n > 2) { isian[2].forEach(el => el.classList.add('ada')); semua('.cap').forEach(el => el.classList.add('ada')); }
      lembar.classList.toggle('lepas', n > 3);
      hitung.textContent = '0';
      pena.style.opacity = 0;
      tahapKini = n;
      panggung.dataset.tahap = n;
      panggung.dataset.peran = TAHAP[n].peran;
      q('#tahap-no').textContent = n;
      q('#tahap-teks').textContent = TAHAP[n].teks;
      semua('.titik button').forEach(b => b.toggleAttribute('aria-current', false));
      q(`.titik [data-s="${n}"]`).setAttribute('aria-current', 'step');
    };

    const tulis = async (el, id) => {
      if (id !== token) return;
      const lama = tenang ? 0 : Math.min(460, 80 + el.textContent.length * 30);
      const a = el.getBoundingClientRect(), k = pena.parentElement.getBoundingClientRect();
      const x = a.left - k.left, y = a.bottom - k.top - 28;
      el.classList.add('ada');
      if (!lama) return;
      el.animate([{ clipPath: 'inset(-20% 100% -20% 0)' }, { clipPath: 'inset(-20% 0 -20% 0)' }], { duration: lama });
      pena.style.opacity = 1;
      pena.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: `translate(${x + a.width / 2}px,${y - 5}px)` }, { transform: `translate(${x + a.width}px,${y}px)` }], { duration: lama, fill: 'forwards' });
      await jeda(lama + 30);
    };

    const gantiPeran = async (peran, id) => {
      const laundry = peran === 'laundry';
      q('#tukar-ik').innerHTML = q(`.pb.${peran} svg`).outerHTML;
      q('#tukar-nama').textContent = laundry ? 'Giliran Laundry' : 'Giliran Santri';
      q('#tukar-ket').textContent = laundry ? 'kartu & pakaian diterima' : 'pakaian bersih diterima';
      tukar.style.setProperty('--tw', laundry ? 'var(--gold)' : 'var(--aqua)');
      panggung.dataset.peran = peran;
      tukar.classList.add('ada');
      await jeda(1700);
      if (id === token) tukar.classList.remove('ada');
      await jeda(300);
    };

    const jalankan = async (n, id) => {
      if (n <= 2) for (const el of isian[n]) await tulis(el, id);
      if (id !== token) return;
      pena.style.opacity = 0;
      if (n === 2) semua('.cap').forEach(el => el.classList.add('ada'));
      if (n === 3) {
        if (!tenang) await q('.gunting').animate([{ left: '2%', opacity: 1, rotate: '-14deg' }, { rotate: '14deg' }, { rotate: '-14deg' }, { rotate: '14deg' }, { rotate: '-14deg' }, { left: '90%', opacity: 1, rotate: '0deg' }], { duration: 1500 }).finished;
        if (id !== token) return;
        lembar.classList.add('lepas');
      }
      if (n === 4) {
        for (let i = 1; i <= 25; i++) { await jeda(tenang ? 0 : 60); if (id !== token) return; hitung.textContent = i; }
        q('.hasil').classList.add('ada');
        await jeda(400);
        await tulis(q('.balik'), id);
        pena.style.opacity = 0;
      }
    };

    // terus = lanjut otomatis ke tahap berikutnya.
    const buka = async (n, terus) => {
      const id = ++token;
      const sebelum = tahapKini;
      tukar.classList.remove('ada');
      putarBtn.textContent = terus ? '⏸ Jeda' : '▶ Putar';
      for (let s = n; s <= 4; s++) {
        const dari = s === n ? sebelum : s - 1;
        siapkan(s);
        if (dari && TAHAP[dari].peran !== TAHAP[s].peran) await gantiPeran(TAHAP[s].peran, id);
        if (id !== token) return;
        await jalankan(s, id);
        if (id !== token) return;
        if (!terus) return;
        await jeda(1100);
        if (id !== token) return;
      }
      putarBtn.textContent = '↻ Ulangi';
    };

    const keLayar = () => panggung.scrollIntoView({ block: 'start', behavior: tenang ? 'auto' : 'smooth' });
    putarBtn.addEventListener('click', () => {
      if (putarBtn.textContent.includes('Jeda')) { token++; tukar.classList.remove('ada'); pena.style.opacity = 0; putarBtn.textContent = '▶ Putar'; return; }
      keLayar();
      const ulang = putarBtn.textContent.includes('Ulangi') || !tahapKini;
      if (ulang) tahapKini = 0;
      buka(ulang ? 1 : tahapKini, true);
    });
    q('#maju').addEventListener('click', () => buka(Math.min(4, tahapKini + 1), false));
    q('#mundur').addEventListener('click', () => buka(Math.max(1, tahapKini - 1), false));
    semua('.titik button').forEach(b => b.addEventListener('click', () => buka(Number(b.dataset.s), false)));

    q('#perbesar').addEventListener('click', () => {
      const salinan = lembar.cloneNode(true);
      salinan.classList.remove('lepas');
      salinan.removeAttribute('style');
      salinan.querySelector('.cocok').remove();
      salinan.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
      q('#zoom-isi').replaceChildren(salinan);
      q('#zoom').showModal();
    });

    (document.fonts ? document.fonts.ready : Promise.resolve()).then(ukur);
    addEventListener('resize', ukur);
    if ('IntersectionObserver' in window && !tenang) {
      siapkan(1);
      tahapKini = 0;
      const lihat = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return;
        lihat.disconnect();
        if (!token) buka(1, true);
      }, { threshold: 0.7 });
      lihat.observe(panggung);
    }
  }

  // Peta perjalanan: jalur berkelok mengikuti posisi halte, keranjang bergerak saat digulir.
  const rute = document.getElementById('rute');
  if (rute) {
    const svg = rute.querySelector('.jejak'), dasar = svg.querySelector('.dasar'), isi = svg.querySelector('.isi-jalan'), buntal = rute.querySelector('.buntal');
    let panjang = 0, contoh = [];
    const gerak = () => {
      if (!panjang) return;
      const batas = innerHeight * 0.55 - rute.getBoundingClientRect().top;
      let l = 0;
      for (const [jarak, y] of contoh) { if (y > batas) break; l = jarak; }
      isi.style.strokeDasharray = `${l} ${panjang}`;
      const p = dasar.getPointAtLength(l);
      buntal.style.transform = `translate(${p.x}px,${p.y}px)`;
    };
    const gambar = () => {
      const titik = [...rute.querySelectorAll('.halte')].map(h => {
        const li = h.parentElement;
        return [li.offsetLeft + h.offsetLeft + h.offsetWidth / 2, li.offsetTop + h.offsetTop + h.offsetHeight / 2];
      });
      let d = `M ${titik[0][0]} ${titik[0][1]}`;
      for (let i = 1; i < titik.length; i++) {
        const [x0, y0] = titik[i - 1], [x1, y1] = titik[i], t = (y1 - y0) * 0.6;
        d += ` C ${x0} ${y0 + t}, ${x1} ${y1 - t}, ${x1} ${y1}`;
      }
      dasar.setAttribute('d', d);
      isi.setAttribute('d', d);
      panjang = dasar.getTotalLength();
      contoh = Array.from({ length: 121 }, (_, i) => [panjang * i / 120, dasar.getPointAtLength(panjang * i / 120).y]);
      gerak();
    };
    // offsetParent .halte adalah .st (posisi relative), jadi koordinatnya dijumlahkan dengan li.
    new ResizeObserver(gambar).observe(rute);
    addEventListener('scroll', gerak, { passive: true });
  }

  const items = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('js');
  const observer = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    entry.target.classList.add('in');
    observer.unobserve(entry.target);
  }), { threshold: 0.15 });
  items.forEach(item => observer.observe(item));
})();
