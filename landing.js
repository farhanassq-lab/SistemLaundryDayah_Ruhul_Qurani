(() => {
  'use strict';
  document.getElementById('year').textContent = new Date().getFullYear();

  document.querySelectorAll('.flip').forEach(card => card.addEventListener('click', () => {
    card.setAttribute('aria-pressed', String(card.getAttribute('aria-pressed') !== 'true'));
  }));

  const copy = document.getElementById('copyLink');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(copy.dataset.link);
      copy.textContent = 'Tautan tersalin ✓';
    } catch {
      window.prompt('Salin tautan ini:', copy.dataset.link);
    }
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
