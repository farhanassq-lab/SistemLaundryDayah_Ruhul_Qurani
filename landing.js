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

  // Animasi kartu: ditulis, ditimbang, disobek, lalu dicocokkan.
  const kartu = document.getElementById('kartu');
  if (kartu && kartu.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const q = s => kartu.querySelector(s);
    const semua = s => [...kartu.querySelectorAll(s)];
    const pena = q('.pena'), lembar = q('.lembar'), hitung = q('#hitung');
    let putaran = 0;
    const jeda = ms => new Promise(r => setTimeout(r, ms));
    const tahap = (no, teks) => { q('#tahap-no').textContent = no; q('#tahap-teks').textContent = teks; };

    const tulis = async (el, id) => {
      if (id !== putaran) return;
      const lama = Math.min(560, 90 + el.textContent.length * 38);
      const a = el.getBoundingClientRect(), k = kartu.getBoundingClientRect();
      const x = a.left - k.left, y = a.bottom - k.top - 28;
      el.classList.add('ada');
      el.animate([{ clipPath: 'inset(-20% 100% -20% 0)' }, { clipPath: 'inset(-20% 0 -20% 0)' }], { duration: lama, easing: 'linear' });
      pena.style.opacity = 1;
      pena.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: `translate(${x + a.width / 2}px,${y - 5}px)` }, { transform: `translate(${x + a.width}px,${y}px)` }], { duration: lama, fill: 'forwards' });
      await jeda(lama + 40);
    };

    const putar = async () => {
      const id = ++putaran;
      const batal = () => id !== putaran;
      kartu.classList.add('main');
      semua('.ada').forEach(el => el.classList.remove('ada'));
      lembar.classList.remove('lepas');
      hitung.textContent = '0';

      tahap(1, 'Santri menulis rincian pakaiannya');
      for (const el of semua('.isi .w:not(.berat .w)')) await tulis(el, id);
      if (batal()) return;

      tahap(2, 'Laundry menimbang, mengisi bukti, lalu cap');
      for (const el of semua('.berat .w')) await tulis(el, id);
      for (const el of semua('.stub .w:not(.balik)')) await tulis(el, id);
      if (batal()) return;
      pena.style.opacity = 0;
      semua('.cap').forEach(el => el.classList.add('ada'));
      await jeda(900); if (batal()) return;

      tahap(3, 'Disobek: bukti serah dipegang santri');
      await q('.gunting').animate([{ left: '2%', opacity: 1, rotate: '-12deg' }, { rotate: '12deg' }, { rotate: '-12deg' }, { rotate: '12deg' }, { rotate: '-12deg' }, { left: '92%', opacity: 1, rotate: '0deg' }], { duration: 1500 }).finished;
      if (batal()) return;
      lembar.classList.add('lepas');
      await jeda(1500); if (batal()) return;

      tahap(4, 'Pakaian kembali: jumlahnya dicocokkan');
      q('.cocok').classList.add('ada');
      for (let n = 1; n <= 25; n++) { await jeda(65); if (batal()) return; hitung.textContent = n; }
      q('.hasil').classList.add('ada');
      await jeda(500); if (batal()) return;
      await tulis(q('.balik'), id);
      if (!batal()) pena.style.opacity = 0;
    };

    q('#ulang').addEventListener('click', putar);
    if ('IntersectionObserver' in window) {
      kartu.classList.add('main');
      const lihat = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return;
        lihat.disconnect();
        putar();
      }, { rootMargin: '0px 0px -45% 0px' });
      lihat.observe(lembar);
    }
  } else if (kartu) {
    kartu.querySelector('#ulang').hidden = true;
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
