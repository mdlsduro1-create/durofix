// Efectos de PULSO: estrellas de fondo, entrada de vidrio y estallido de estrellitas al presionar.
// Todo respeta "reducir movimiento" del sistema.
const STAR = "M12 0 L14.5 9.5 L24 12 L14.5 14.5 L12 24 L9.5 14.5 L0 12 L9.5 9.5 Z";
const NS = "http://www.w3.org/2000/svg";
const calm = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

function starEl(size) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("class", "fx-star");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", STAR);
  s.appendChild(p);
  s.style.width = s.style.height = size + "px";
  return s;
}

// Estallido de estrellitas blancas desde un punto de la pantalla.
export function burst(x, y, n = 9, spread = 70) {
  if (calm()) return;
  for (let i = 0; i < n; i++) {
    const size = 6 + Math.random() * 9;
    const s = starEl(size);
    s.style.left = x - size / 2 + "px";
    s.style.top = y - size / 2 + "px";
    document.body.appendChild(s);
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.6;
    const d = spread * (0.55 + Math.random() * 0.6);
    const rot = (Math.random() * 2 - 1) * 220;
    const anim = s.animate([
      { transform: "translate(0,0) scale(.2) rotate(0deg)", opacity: 1 },
      { transform: `translate(${Math.cos(a) * d * 0.7}px, ${Math.sin(a) * d * 0.7}px) scale(1) rotate(${rot * 0.6}deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d + 18}px) scale(.3) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 650 + Math.random() * 350, easing: "cubic-bezier(.2,.8,.2,1)" });
    anim.onfinish = () => s.remove();
  }
}

// Estallido grande desde el centro de un elemento (por ejemplo, el visto de "Gracias").
export function burstFrom(el, n = 16, spread = 120) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height / 2, n, spread);
}

function sky() {
  const box = document.querySelector(".stars");
  if (!box || box.dataset.ready) return;
  box.dataset.ready = "1";
  box.textContent = "";
  const count = Math.min(26, Math.round((innerWidth * innerHeight) / 52000) + 10);
  for (let i = 0; i < count; i++) {
    const size = 4 + Math.random() * (i % 5 === 0 ? 14 : 7);
    const s = starEl(size);
    s.style.left = Math.random() * 100 + "%";
    s.style.top = Math.random() * 100 + "%";
    s.style.opacity = String(0.12 + Math.random() * 0.4);
    s.style.animationDelay = -Math.random() * 8 + "s";
    s.style.animationDuration = 5 + Math.random() * 6 + "s";
    box.appendChild(s);
  }
}

const PRESS = "button, .btn, a.brand, .mood, .survey-opt, .chip-t, [role='tab']";

export function initFx() {
  sky();
  document.addEventListener("pointerdown", (e) => {
    const t = e.target.closest && e.target.closest(PRESS);
    if (!t || t.disabled) return;
    const big = t.classList.contains("mood") || t.classList.contains("btn") && t.classList.contains("big");
    burst(e.clientX, e.clientY, big ? 12 : 7, big ? 90 : 55);
  }, { passive: true });
  // La estrella de la marca gira al tocarla.
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".brand, .survey-logo");
    if (!b || calm()) return;
    const s = b.querySelector("svg");
    if (s) s.animate([{ transform: "rotate(0) scale(1)" }, { transform: "rotate(180deg) scale(1.5)" }, { transform: "rotate(360deg) scale(1)" }], { duration: 700, easing: "cubic-bezier(.3,1.4,.5,1)" });
  });
}
