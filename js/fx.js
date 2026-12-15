// Small feedback effects: a particle burst and a haptic tick. Both respect reduced motion.
const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function haptic(ms = 12) {
  try { navigator.vibrate?.(ms); } catch {}
}

// Burst particles out of an element (or the screen centre). big = more, further.
export function burst(el, big = false) {
  if (reduced()) return;
  const r = el?.getBoundingClientRect?.();
  const x = r ? r.left + r.width / 2 : innerWidth / 2;
  const y = r ? r.top + r.height / 2 : innerHeight / 2;
  const n = big ? 28 : 12;
  const layer = document.createElement('div');
  layer.className = 'fx-layer';
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    const angle = (Math.PI * 2 * i) / n + Math.random() * 0.5;
    const dist = (big ? 90 : 42) + Math.random() * (big ? 70 : 26);
    p.style.cssText = `left:${x}px;top:${y}px;background:${COLORS[i % COLORS.length]};`
      + `--dx:${Math.cos(angle) * dist}px;--dy:${Math.sin(angle) * dist - (big ? 30 : 10)}px;--rot:${Math.random() * 360}deg;`
      + `animation-delay:${Math.random() * 60}ms`;
    layer.appendChild(p);
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 1100);
}
