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
