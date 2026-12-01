// Encuesta rápida por QR (sin cuentas).
// Estudiante: /encuesta?c=CODIGO  → elige su curso y responde, anónimo.
// Encargada:  /encuesta/panel#c=CODIGO&k=CLAVE → en vivo, resultados, configuración y QR.
// El panel nunca recibe respuestas individuales: solo totales por grupo calculados en el servidor.
import { h, mount, star, toast, loading, download, dec, errBox, showErr, busy, ago, confirmInline } from "../ui.js";
import { sb, errMsg } from "../sb.js";
import { face, check } from "../faces.js";
import { burstFrom } from "../fx.js";

const FACES = [[1, "Muy mal"], [2, "Mal"], [3, "Normal"], [4, "Bien"], [5, "Muy bien"]];
const GAD = [
  "Sentirte nervioso, ansioso o con los nervios de punta",
  "No poder dejar de preocuparte o no poder controlar la preocupación",
  "Preocuparte demasiado por diferentes cosas",
  "Tener dificultad para relajarte",
  "Estar tan inquieto que te cuesta quedarte quieto",
  "Molestarte o irritarte fácilmente",
  "Sentir miedo, como si algo terrible fuera a pasar",
];
const GAD_SHORT = ["Nervios", "No poder parar de preocuparse", "Preocuparse por todo", "Dificultad para relajarse", "Inquietud", "Irritabilidad", "Miedo a que pase algo malo"];
const OPTS = ["Nunca", "Varios días", "Más de la mitad de los días", "Casi todos los días"];
const SEX = [["mujer", "Mujer"], ["hombre", "Hombre"], ["otro", "Otro"], ["nd", "Prefiero no decir"]];
const SEXN = Object.fromEntries(SEX);
const AGES = [12, 13, 14, 15, 16, 17, 18, 19];
const YNM = [["si", "Sí"], ["tal_vez", "Tal vez"], ["no", "No"]];
const WORRIES = [["examenes", "Exámenes"], ["tareas", "Tareas"], ["companeros", "Compañeros"], ["casa", "Casa"], ["futuro", "El futuro"], ["otro", "Otra cosa"]];
const BANDS = ["Mínima (0 a 4)", "Leve (5 a 9)", "Moderada (10 a 14)", "Severa (15 a 21)"];

const MSG = {
  encuesta_no_encontrada: "No encontramos esta encuesta. Revisa el enlace o vuelve a escanear el QR.",
  encuesta_cerrada: "Esta encuesta ya está cerrada. ¡Gracias igual!",
  clave_invalida: "El código o la clave del panel no coinciden.",
  limite_respuestas: "La encuesta llegó a su límite de respuestas.",
  demasiadas_respuestas: "Llegan muchas respuestas a la vez. Espera un minuto y vuelve a enviar.",
  curso_no_valido: "Ese curso ya no está en la encuesta. Vuelve a empezar y elige otro.",
  respuestas_invalidas: "Falta alguna respuesta. Usa Atrás para revisar.",
  sin_preguntas: "Deja al menos una parte de preguntas activada.",
  sin_cursos: "Para abrir la encuesta, agrega al menos un curso.",
  datos_invalidos: "Algún dato no tiene el formato esperado.",
};
const msg = (e) => { const m = String((e && e.message) || e); for (const k in MSG) if (m.includes(k)) return MSG[k]; return errMsg(e); };

async function call(name, args) {
  const { data, error } = await sb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
const chip = (label, pressed, onclick, cls = "chip-t") => h("button", { type: "button", class: cls, "aria-pressed": String(!!pressed), onclick }, label);
const doneKey = (code) => "pulso.encuesta." + code;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const level = (v) => (v >= 3.5 ? "estable" : v >= 2.7 ? "atencion" : "alerta");
const LVN = { estable: "Estable", atencion: "Atención", alerta: "Alerta" };
const logo = () => h("div", { class: "survey-logo" }, star(), "PULSO");
// Burbuja de vidrio con la estrella blanca de PULSO.
const orb = (cls = "") => h("div", { class: "orb-star " + cls, "aria-hidden": "true" }, h("span", { class: "orb-shine" }), star("orb-ic"));

// Pantalla de carga tipo app: burbuja, nombre y barra de progreso.
function splash(root, text) {
  const el = h("section", { class: "splash" },
    orb("big"),
    h("div", { class: "splash-name" }, "PULSO"),
    h("p", { class: "splash-tag" }, "Escuchar a cada curso, sin exponer a nadie."),
    h("div", { class: "splash-bar" }, h("i")),
    h("p", { class: "splash-txt" }, text));
  mount(root, el);
  return el;
}

// =====================================================================
// Estudiante
// =====================================================================
export async function surveyStudent(root) {
  document.title = "Encuesta · PULSO";
  const code = (new URLSearchParams(location.search).get("c") || "").toUpperCase();
  if (!code) return askCode(root);
  let info = null;
  splash(root, "Preparando tu encuesta...");
  const minWait = new Promise((r) => setTimeout(r, 1400));
  try { info = await call("qs_public", { p_code: code }); } catch { info = null; }
  await minWait;
  if (!info) return screen(root, "No encontramos esta encuesta", "Revisa el enlace o vuelve a escanear el código QR.");
  if (!info.is_open) return screen(root, "La encuesta no está abierta", "Todavía no empezó o ya terminó. Si crees que es un error, avisa a tu profesor o profesora.");

  const A = { course: null, sex: null, age: null, mood: null, gad: Array(7).fill(null), weekly: null, chat: null, worries: new Set() };
  // Enlace por curso: /encuesta?c=CODIGO&curso=5to%20Sociales deja el curso ya elegido.
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const wanted = norm(new URLSearchParams(location.search).get("curso"));
  const fixedCourse = wanted ? info.courses.find((c) => norm(c) === wanted) || null : null;
  if (fixedCourse) A.course = fixedCourse;
  const steps = ["intro", "about"];
  if (info.ask_mood) steps.push("mood");
  if (info.ask_gad) GAD.forEach((_, i) => steps.push("gad" + i));
  if (info.ask_opinion) steps.push("opinion");
  else steps.push("send");
  let i = 0;
  const card = h("div", { class: "card survey-card" });
  const bar = h("div", { class: "survey-bar" }, h("i"));
  mount(root, h("section", { class: "view survey" }, bar, card));

  const next = () => { i = Math.min(i + 1, steps.length - 1); paint(); };
  const back = () => { i = Math.max(i - 1, 1); paint(); };
  const backBtn = () => h("button", { type: "button", class: "btn soft sm", onclick: back }, "Atrás");

  function paint() {
    bar.firstChild.style.width = Math.round((i / steps.length) * 100) + "%";
    const s = steps[i];
    card.classList.remove("pop-in"); void card.offsetWidth; card.classList.add("pop-in");
    if (s === "intro") {
      let already = false;
      try { already = localStorage.getItem(doneKey(code)) === "1"; } catch { /* sin almacenamiento */ }
      const mins = (info.ask_gad ? 2 : 0) + 1;
      mount(card,
        orb("intro"),
        h("h1", { class: "sm center" }, info.title),
        info.institution ? h("p", { class: "lede" }, info.institution) : null,
        info.intro ? h("p", { class: "ink2" }, info.intro) : null,
        h("div", { class: "survey-badges" }, h("span", null, "Anónima"), h("span", null, `${mins} a ${mins + 1} minutos`), h("span", null, "Voluntaria")),
        h("p", { class: "small ink2" }, "No pedimos tu nombre. Nadie, ni tus profes ni la psicóloga, puede saber qué respondiste: los resultados se ven solo por grupo, y solo si respondieron al menos cinco personas."),
        already ? h("p", { class: "note" }, "En este celular ya se respondió. Si eres otra persona, puedes empezar igual.") : null,
        h("button", { type: "button", class: "btn block big", onclick: next }, "Empezar"));
    } else if (s === "about") {
      const ok = () => A.course && (!info.ask_profile || A.sex);
      const go = h("button", { type: "button", class: "btn block", disabled: !ok(), onclick: next }, "Seguir");
      const refresh = () => { go.disabled = !ok(); };
      const group = (title, items, key) => {
        const box = h("div", { class: "chips survey-chips" });
        const draw = () => mount(box, items.map(([v, t]) => chip(t, A[key] === v, () => { A[key] = v; draw(); refresh(); })));
        draw();
        return h("div", { class: "stack tight" }, h("p", { class: "survey-q" }, title), box);
      };
      mount(card,
        h("p", { class: "eyebrow" }, star(), "Primero"),
        fixedCourse
          ? h("div", { class: "stack tight" }, h("p", { class: "survey-q" }, "Tu curso"), h("div", { class: "chips survey-chips" }, h("span", { class: "chip-t", "aria-pressed": "true" }, fixedCourse)))
          : group("¿En qué curso estás?", info.courses.map((c) => [c, c]), "course"),
        info.ask_profile ? group("Eres…", SEX, "sex") : null,
        info.ask_profile ? group("¿Cuántos años tienes? (opcional)", [...AGES.map((a) => [a, String(a)]), [null, "Prefiero no decir"]], "age") : null,
        go);
    } else if (s === "mood") {
      mount(card,
        h("p", { class: "eyebrow" }, star(), "Hoy"),
        h("h2", null, info.mood_prompt || "¿Cómo te sientes hoy?"),
        h("div", { class: "moods" }, FACES.map(([f, t], v) => h("button", {
          type: "button", class: "mood", "aria-pressed": String(A.mood === v + 1), "aria-label": t,
          onclick: () => { A.mood = v + 1; paint(); setTimeout(next, 200); },
        }, face(f), h("small", null, t)))),
        h("div", { class: "row between" }, backBtn(), h("span", { class: "tiny muted" }, "Toca una carita")));
    } else if (s.startsWith("gad")) {
      const q = Number(s.slice(3));
      mount(card,
        h("p", { class: "eyebrow" }, star(), `Pregunta ${q + 1} de 7`),
        h("p", { class: "small muted" }, "En las últimas dos semanas, ¿con qué frecuencia te pasó esto?"),
        h("h2", null, GAD[q]),
        h("div", { class: "survey-opts" }, OPTS.map((o, v) => h("button", {
          type: "button", class: "survey-opt", "aria-pressed": String(A.gad[q] === v),
          onclick: () => { A.gad[q] = v; paint(); setTimeout(next, 200); },
        }, o))),
        h("div", { class: "row between" }, backBtn(), h("span", { class: "tiny muted" }, "No hay respuestas buenas ni malas")));
    } else if (s === "opinion") {
      const err = errBox();
      const send = h("button", { type: "button", class: "btn block big", onclick: () => submit(send, err) }, "Enviar respuestas");
      const yn = (title, key) => {
        const box = h("div", { class: "chips survey-chips" });
        const draw = () => mount(box, YNM.map(([v, t]) => chip(t, A[key] === v, () => { A[key] = v; draw(); })));
        draw();
        return h("div", { class: "stack tight" }, h("p", { class: "survey-q" }, title), box);
      };
      const wbox = h("div", { class: "chips survey-chips" });
      const drawW = () => mount(wbox, WORRIES.map(([v, t]) => chip(t, A.worries.has(v), () => { A.worries.has(v) ? A.worries.delete(v) : A.worries.add(v); drawW(); })));
      drawW();
      mount(card,
        h("p", { class: "eyebrow" }, star(), "Tu opinión"),
        yn("¿Responderías algo así cada semana en una página del colegio?", "weekly"),
        yn("¿Usarías un chat confidencial con la psicóloga del colegio?", "chat"),
        h("div", { class: "stack tight" }, h("p", { class: "survey-q" }, "¿Qué te preocupa más? (puedes marcar varias, o ninguna)"), wbox),
        err, h("div", { class: "row" }, backBtn()), send);
    } else if (s === "send") {
      const err = errBox();
      const send = h("button", { type: "button", class: "btn block big", onclick: () => submit(send, err) }, "Enviar respuestas");
      mount(card, h("p", { class: "eyebrow" }, star(), "Listo"), h("h2", null, "¿Enviamos tus respuestas?"), err, h("div", { class: "row" }, backBtn()), send);
    }
  }

  async function submit(btn, err) {
    showErr(err, "");
    if (info.ask_opinion && (!A.weekly || !A.chat)) return showErr(err, "Responde las dos preguntas de Sí, Tal vez o No.");
    if ((info.ask_gad && A.gad.some((x) => x === null)) || (info.ask_mood && !A.mood) || !A.course || (info.ask_profile && !A.sex)) {
      return showErr(err, MSG.respuestas_invalidas);
    }
    await busy(btn, async () => {
      try {
        const r = await call("qs_submit", {
          p_code: code, p_course: A.course, p_sex: info.ask_profile ? A.sex : null, p_age: info.ask_profile ? A.age : null,
          p_mood: info.ask_mood ? A.mood : null, p_gad: info.ask_gad ? A.gad : null,
          p_weekly: A.weekly, p_chat: A.chat, p_worries: [...A.worries],
        });
        try { localStorage.setItem(doneKey(code), "1"); } catch { /* sin almacenamiento */ }
        thanks(r.suggest_talk);
      } catch (e) { showErr(err, msg(e)); }
    });
  }

  function thanks(talk) {
    bar.firstChild.style.width = "100%";
    mount(card,
      h("div", { class: "survey-done" }, check()),
      h("h1", { class: "sm center" }, "¡Gracias por responder!"),
      h("p", { class: "lede center" }, "Tus respuestas ayudan a que el colegio cuide mejor a todos."),
      talk ? h("div", { class: "note" }, "Parece que estos días han sido pesados. No tienes que cargarlo solo: puedes hablar con la psicóloga del colegio o con alguien de confianza.") : null,
      h("div", { class: "card ink stack tight" },
        h("p", { class: "tiny" }, "Si necesitas hablar con alguien ahora"),
        h("p", null, h("b", null, "Familia Segura, UNICEF Bolivia")),
        h("p", { class: "small" }, "Línea gratuita 800 11 30 40 · WhatsApp 77797667")),
      h("p", { class: "small ink2 center" }, "Un tip: respira lento contando hasta 4 al tomar aire y hasta 6 al soltarlo. Repite tres veces."),
      h("button", { type: "button", class: "btn soft block", onclick: () => location.reload() }, "Otra persona va a responder en este celular"));
    requestAnimationFrame(() => setTimeout(() => burstFrom(card.querySelector(".survey-done"), 22, 150), 180));
  }
  paint();
}

function askCode(root) {
  const inp = h("input", { class: "input mono center", maxlength: 12, placeholder: "CÓDIGO", autocapitalize: "characters", "aria-label": "Código de la encuesta" });
  const go = () => { if (inp.value.trim()) location.href = "/encuesta?c=" + encodeURIComponent(inp.value.trim().toUpperCase()); };
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  mount(root, h("section", { class: "view narrow survey" }, h("div", { class: "card survey-card" },
    logo(),
    h("h1", { class: "sm" }, "Encuesta de bienestar"),
    h("p", { class: "ink2" }, "Escribe el código que ves en la pizarra o escanea el QR del aula."),
    inp,
    h("button", { type: "button", class: "btn block", onclick: go }, "Entrar"))));
}

function screen(root, title, text) {
  mount(root, h("section", { class: "view narrow survey" }, h("div", { class: "card survey-card center" },
    logo(), h("h1", { class: "sm" }, title), h("p", { class: "ink2" }, text))));
}

// =====================================================================
// Panel de la encargada
// =====================================================================
export async function surveyPanel(root) {
  document.title = "Panel · Encuesta PULSO";
  const hp = new URLSearchParams(location.hash.slice(1));
  const code = (hp.get("c") || "").toUpperCase(), key = hp.get("k") || "";
  if (!code || !key) return panelLogin(root);
  mount(root, loading("Cargando el panel"));
  let R;
  try { R = await call("qs_admin", { p_code: code, p_token: key }); }
  catch (e) { return panelLogin(root, msg(e)); }

  const studentUrl = `${location.origin}/encuesta?c=${R.code}`;
  let tab = "vivo";
  let timer = null;
  const body = h("div", { class: "stack" });
  const statusPill = h("span");
  const toggleBtn = h("button", { type: "button", class: "btn big" });
  const tabsEl = h("div", { class: "tabs", role: "tablist" });
  const TABS = [["vivo", "En vivo"], ["resultados", "Resultados"], ["configurar", "Configurar"], ["qr", "QR"]];

  async function reload(quiet) {
    try { R = await call("qs_admin", { p_code: code, p_token: key }); }
    catch (e) { if (!quiet) toast(msg(e)); return false; }
    paintHead();
    return true;
  }
  function paintHead() {
    statusPill.className = "pill " + (R.is_open ? "p-open" : "p-soft");
    statusPill.textContent = R.is_open ? "● Abierta, recibiendo respuestas" : "Cerrada";
    toggleBtn.textContent = R.is_open ? "Cerrar encuesta" : "Abrir encuesta";
    toggleBtn.className = "btn " + (R.is_open ? "ghost" : "");
  }
  toggleBtn.addEventListener("click", async (e) => {
    await busy(e.currentTarget, async () => {
      try {
        await call("qs_admin_save", { p_code: code, p_token: key, p_cfg: { is_open: !R.is_open } });
        toast(R.is_open ? "Encuesta cerrada" : "Encuesta abierta: ya pueden responder");
        await reload();
      } catch (x) { toast(msg(x)); }
    });
    paintHead(); show(tab);
  });

  function show(k) {
    tab = k;
    clearInterval(timer); timer = null;
    mount(tabsEl, TABS.map(([v, t]) => h("button", { type: "button", role: "tab", "aria-selected": String(v === k), onclick: () => show(v) }, t)));
    ({ vivo, resultados, configurar, qr })[k]();
  }

  // ---------------------------------------------------------------- en vivo
  function vivo() {
    const totalEl = h("div", { class: "live-total num" });
    const grid = h("div", { class: "live-grid" });
    const note = h("p", { class: "small ink2" });
    const prev = new Map();
    function paint() {
      totalEl.textContent = String(R.total);
      const counts = new Map(R.live.map((x) => [x.course, x]));
      const all = [...new Set([...R.courses, ...R.live.map((x) => x.course)])];
      all.sort((a, b) => (counts.get(b)?.n || 0) - (counts.get(a)?.n || 0) || a.localeCompare(b, "es"));
      const started = all.filter((c) => counts.get(c)).length;
      note.textContent = R.is_open
        ? `${started} de ${R.courses.length} cursos ya empezaron. Se actualiza solo cada pocos segundos.`
        : "La encuesta está cerrada. Ábrela para que los estudiantes puedan responder.";
      mount(grid, all.map((c) => {
        const x = counts.get(c), n = x ? x.n : 0;
        const bumped = prev.has(c) && prev.get(c) < n;
        prev.set(c, n);
        const ok = n >= R.min_k;
        return h("div", { class: "live-tile" + (n ? " on" : "") + (bumped ? " bump" : "") + (!R.courses.includes(c) ? " old" : "") },
          h("div", { class: "row between" }, h("b", null, c), ok ? h("span", { class: "pill p-ok" }, R.min_k + "+") : null),
          h("div", { class: "live-n num" }, String(n)),
          h("span", { class: "tiny muted" }, n ? "Última respuesta " + ago(x.last_at) : "Aún no empieza"));
      }));
    }
    mount(body,
      h("div", { class: "grid-2 live-top" },
        h("div", { class: "card stack center live-card" }, h("p", { class: "eyebrow" }, star(), "Respuestas totales"), totalEl, note),
        h("div", { class: "card stack" },
          h("h3", null, "Cómo usarla en clase"),
          h("ol", { class: "steps-ol" },
            h("li", null, "Pulsa ", h("b", null, "Abrir encuesta"), "."),
            h("li", null, "Muestra el ", h("b", null, "QR"), " en la pizarra o proyéctalo."),
            h("li", null, "Mira aquí cómo va respondiendo cada curso."),
            h("li", null, "Al terminar, pulsa ", h("b", null, "Cerrar encuesta"), " y abre ", h("b", null, "Resultados"), ".")),
          h("button", { type: "button", class: "btn soft sm", onclick: () => show("qr") }, "Ver el QR"))),
      h("div", { class: "card stack" }, h("h3", null, "Cursos"), grid));
    paint();
    timer = setInterval(async () => {
      if (!grid.isConnected) { clearInterval(timer); return; }
      if (document.hidden) return;
      if (await reload(true)) paint();
    }, 6000);
  }

  // ---------------------------------------------------------------- resultados
  let dim = "curso";
  function resultados() {
    if (R.is_open) {
      mount(body, h("div", { class: "card stack center" },
        h("h2", null, "Cierra la encuesta para ver los resultados"),
        h("p", { class: "ink2" }, `Ya hay ${R.total} respuestas. Los resultados se muestran con la encuesta cerrada para que nadie pueda adivinar una respuesta comparando cómo cambian los números mientras llegan. Puedes volver a abrirla después.`),
        h("div", { class: "row centered" }, h("button", { type: "button", class: "btn", onclick: () => toggleBtn.click() }, "Cerrar encuesta"))));
      return;
    }
    if (!R.overall) {
      mount(body, h("div", { class: "empty" }, `Hay ${R.total} respuestas. Se necesitan al menos ${R.min_k} para mostrar resultados y cuidar el anonimato.`));
      return;
    }
    const O = R.overall, n = O.n;
    const kpi = (v, k, d, cls = "") => h("div", { class: "card kpi " + cls }, h("div", { class: "v" }, v), h("div", { class: "k" }, k), d ? h("div", { class: "d" }, d) : null);
    const kpis = [kpi(String(n), "Respuestas", "En total")];
    if (O.mood_avg !== null) kpis.push(kpi(dec(O.mood_avg, 1), "Ánimo promedio", "De 1 a 5 · " + LVN[level(O.mood_avg)], "lvk-" + level(O.mood_avg)));
    if (O.gad_n) kpis.push(kpi(pct(O.gad_high, O.gad_n) + "%", "Con señal de ansiedad", `GAD-7 de 10 o más (${O.gad_high})`, O.gad_high / O.gad_n >= 0.25 ? "lvk-alerta" : ""));
    if (O.opinion_n) kpis.push(kpi(pct(O.weekly.si, O.opinion_n) + "%", "Lo usaría cada semana", "Respondió sí"), kpi(pct(O.chat.si, O.opinion_n) + "%", "Usaría el chat", "Respondió sí"));

    const bars = (items, max, cls) => h("div", { class: "hbars" }, items.map(([label, v, sub], idx) => {
      const b = h("i", { class: typeof cls === "function" ? cls(idx) : cls || "" });
      b.style.width = (max ? (v / max) * 100 : 0) + "%";
      return h("div", { class: "hbar" }, h("span", { class: "hl" }, label), h("span", { class: "ht" }, b), h("span", { class: "hv" }, sub ?? String(v)));
    }));
    const ynBar = (obj, tot) => h("div", { class: "stackbar yn" }, YNM.map(([v, t], j) => {
      const x = obj[v]; const s = h("i", { class: "y" + j }, x ? `${t} ${pct(x, tot)}%` : ""); s.style.flex = String(x || 0.0001); return s;
    }));
    const blocks = [];
    if (O.mood_avg !== null) {
      const mx = Math.max(...O.mood_dist, 1);
      blocks.push(h("div", { class: "card stack" }, h("h3", null, "¿Cómo se sienten?"),
        h("div", { class: "facebars" }, O.mood_dist.map((c, v) => {
          const b = h("i", { class: "m" + v }); b.style.height = (c / mx) * 100 + "%";
          return h("div", { class: "fb" }, h("span", { class: "fbv" }, String(c)), b, h("span", { class: "fbf" }, face(v + 1)), h("span", { class: "tiny muted" }, FACES[v][1]));
        }))));
    }
    if (O.gad_n) {
      blocks.push(h("div", { class: "card stack" }, h("h3", null, "Nivel de ansiedad (GAD-7)"),
        h("div", { class: "stackbar" }, O.gad_bands.map((c, b) => { const s = h("i", { class: "b" + b }, c ? pct(c, O.gad_n) + "%" : ""); s.style.flex = String(c || 0.0001); return s; })),
        h("div", { class: "legend" }, BANDS.map((b, j) => h("span", null, h("i", { class: "lg b" + j }), `${b}: ${O.gad_bands[j]}`))),
        h("p", { class: "tiny muted" }, "El GAD-7 orienta, no diagnostica. Un puntaje de 10 o más sugiere conversar con un profesional.")));
      const sym = GAD_SHORT.map((t, q) => [t, pct((O.symptoms || [])[q] || 0, O.gad_n)]).sort((a, b) => b[1] - a[1]);
      blocks.push(h("div", { class: "card stack" }, h("h3", null, "Síntomas más frecuentes"),
        h("p", { class: "tiny muted" }, "Porcentaje que lo siente más de la mitad de los días o casi todos los días"),
        bars(sym.map(([t, p]) => [t, p, p + "%"]), 100, "sym")));
    }
    if (O.opinion_n) {
      const wor = WORRIES.map(([v, t]) => [t, O.worries[v] || 0]).sort((a, b) => b[1] - a[1]);
      blocks.push(h("div", { class: "card stack" }, h("h3", null, "¿Qué les preocupa más?"),
        bars(wor.map(([t, c]) => [t, c, `${c} (${pct(c, O.opinion_n)}%)`]), Math.max(...wor.map((w) => w[1]), 1), (i) => "w" + Math.min(i, 3))));
      blocks.push(h("div", { class: "card stack" }, h("h3", null, "Opinión sobre PULSO"),
        h("p", { class: "small" }, "¿Respondería algo así cada semana?"), ynBar(O.weekly, O.opinion_n),
        h("p", { class: "small" }, "¿Usaría un chat confidencial con la psicóloga?"), ynBar(O.chat, O.opinion_n)));
    }

    // Comparación por grupos
    const dims = [["curso", "Curso"], ["grado", "Grado"]];
    if (R.ask_profile || (R.segments.sexo || []).some((g) => g.label)) dims.push(["sexo", "Sexo"], ["edad", "Edad"]);
    const label = (d, v) => v === null || v === undefined ? "No dijo"
      : d === "sexo" ? SEXN[v] || v : d === "edad" ? v + " años" : d === "grado" && /^\d+$/.test(v) ? v + ".º" : v;
    const seg = [...(R.segments[dim] || [])].sort((a, b) => (a.label === null) - (b.label === null)
      || String(a.label).localeCompare(String(b.label), "es", { numeric: true }));
    const segRows = seg.map((g) => {
      if (!g.shown) return h("tr", { class: "prot" }, h("td", null, label(dim, g.label)), h("td", null, String(g.n)), h("td", { colspan: 4 }, "Protegido: muy pocas respuestas para mostrar sin riesgo"));
      const l = g.mood_avg !== null ? level(g.mood_avg) : null, hp2 = g.gad_n ? pct(g.gad_high, g.gad_n) : null;
      const mini = h("span", { class: "mini" }, (() => { const b = h("i"); b.style.width = (hp2 || 0) + "%"; return b; })());
      return h("tr", null, h("td", null, h("b", null, label(dim, g.label))), h("td", null, String(g.n)),
        h("td", null, l ? [h("span", { class: "dot lv-" + l }), dec(g.mood_avg, 1)] : "–"),
        h("td", null, l ? h("span", { class: "pill lvp-" + l }, LVN[l]) : "–"),
        h("td", null, hp2 !== null ? [mini, " ", hp2 + "%"] : "–"),
        h("td", null, g.opinion_n ? pct(g.weekly.si, g.opinion_n) + "%" : "–"));
    });

    mount(body,
      h("div", { class: "kpis" }, kpis),
      h("div", { class: "card stack" },
        h("div", { class: "row between" }, h("h3", null, "Comparar por grupo"),
          h("div", { class: "tabs" }, dims.map(([k, t]) => h("button", { type: "button", "aria-selected": String(dim === k), onclick: () => { dim = k; resultados(); } }, t)))),
        h("div", { class: "t-wrap" }, h("table", { class: "t" },
          h("thead", null, h("tr", null, ["Grupo", "Respuestas", "Ánimo", "Semáforo", "Señal de ansiedad", "Lo usaría"].map((x) => h("th", null, x)))),
          h("tbody", null, segRows))),
        h("p", { class: "tiny muted" }, `Un grupo se muestra solo si tiene ${R.min_k} respuestas o más. Si al ocultar uno se pudiera calcular restando, también se oculta el siguiente más pequeño.`)),
      h("div", { class: "grid-2" }, blocks),
      h("div", { class: "row end" }, h("button", { type: "button", class: "btn soft sm", onclick: () => exportCsv() }, "Descargar resumen (CSV)")));
  }

  function exportCsv() {
    const head = ["dimension", "grupo", "respuestas", "visible", "animo_promedio", "gad7_10_o_mas", "gad7_respuestas", "lo_usaria_semanal_si", "usaria_chat_si", "opinion_respuestas"];
    const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
    const lines = [["general", "todos", R.overall.n, "si", R.overall.mood_avg, R.overall.gad_high, R.overall.gad_n, R.overall.weekly.si, R.overall.chat.si, R.overall.opinion_n]];
    for (const [d, arr] of Object.entries(R.segments)) for (const g of arr) {
      lines.push(g.shown
        ? [d, g.label ?? "no dijo", g.n, "si", g.mood_avg, g.gad_high, g.gad_n, g.weekly.si, g.chat.si, g.opinion_n]
        : [d, g.label ?? "no dijo", g.n, "no (protegido)", "", "", "", "", "", ""]);
    }
    download(`encuesta_${R.code}_resumen.csv`, "﻿" + [head, ...lines].map((r) => r.map(esc).join(",")).join("\n"), "text/csv");
  }

  // ---------------------------------------------------------------- configurar
  function configurar() {
    const title = h("input", { class: "input", maxlength: 80, value: R.title, id: "qs-title" });
    const inst = h("input", { class: "input", maxlength: 120, value: R.institution || "", id: "qs-inst" });
    const intro = h("textarea", { class: "input", maxlength: 300, rows: 2, id: "qs-intro", placeholder: "Opcional. Un mensaje corto que verán al empezar." });
    intro.value = R.intro || "";
    const courses = [...R.courses];
    const courseBox = h("div", { class: "chips" });
    const addIn = h("input", { class: "input", maxlength: 30, placeholder: "Ejemplo: 5to A", id: "qs-add" });
    const drawCourses = () => mount(courseBox, courses.length
      ? courses.map((c, i) => h("button", { type: "button", class: "chip-t", "aria-pressed": "true", title: "Quitar", onclick: () => { courses.splice(i, 1); drawCourses(); } }, c, " ×"))
      : h("span", { class: "small muted" }, "Todavía no hay cursos."));
    const add = () => {
      addIn.value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean).forEach((c) => { if (!courses.includes(c) && courses.length < 60) courses.push(c); });
      addIn.value = ""; drawCourses(); addIn.focus();
    };
    addIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
    drawCourses();
    const sw = (id, labelText, hint, on) => {
      const cb = h("input", { type: "checkbox", id, checked: on });
      return { cb, el: h("label", { class: "check sw-row", for: id }, cb, h("span", null, h("b", null, labelText), h("br"), h("span", { class: "small muted" }, hint))) };
    };
    const sProfile = sw("qs-p", "Sexo y edad", "Para poder comparar por grupos. La edad siempre es opcional.", R.ask_profile);
    const sMood = sw("qs-m", "Carita de ánimo", "Una pregunta con cinco caritas.", R.ask_mood);
    const sGad = sw("qs-g", "Cuestionario GAD-7", "Siete preguntas validadas sobre ansiedad (unos 2 minutos).", R.ask_gad);
    const sOp = sw("qs-o", "Opinión sobre PULSO", "Si usarían la página cada semana, el chat y qué les preocupa.", R.ask_opinion);
    const prompt = h("input", { class: "input", maxlength: 120, value: R.mood_prompt || "", id: "qs-prompt", placeholder: "¿Cómo te sientes hoy?" });
    const k = h("input", { class: "input", type: "number", min: 3, max: 15, value: R.min_k, id: "qs-k" });
    const err = errBox();
    const save = h("button", { type: "submit", class: "btn" }, "Guardar cambios");
    const holder = h("div");
    mount(body, h("div", { class: "grid-2" },
      h("form", {
        class: "card stack", novalidate: true,
        onsubmit: (e) => {
          e.preventDefault();
          busy(save, async () => {
            showErr(err, "");
            if (addIn.value.trim()) add();
            const kv = Number(k.value);
            if (!Number.isInteger(kv) || kv < 3 || kv > 15) return showErr(err, "El mínimo debe estar entre 3 y 15.");
            try {
              await call("qs_admin_save", { p_code: code, p_token: key, p_cfg: {
                title: title.value, institution: inst.value, intro: intro.value, courses,
                ask_profile: sProfile.cb.checked, ask_mood: sMood.cb.checked, ask_gad: sGad.cb.checked, ask_opinion: sOp.cb.checked,
                mood_prompt: prompt.value, min_k: kv,
              } });
              toast("Cambios guardados");
              await reload(); configurar();
            } catch (x) { showErr(err, msg(x)); }
          });
        },
      },
        h("h3", null, "La encuesta"),
        h("label", { class: "f", for: "qs-title" }, "Título", title),
        h("label", { class: "f", for: "qs-inst" }, "Colegio", inst),
        h("label", { class: "f", for: "qs-intro" }, "Mensaje de bienvenida", intro),
        h("div", { class: "f" }, "Cursos que pueden responder",
          h("div", { class: "row" }, h("div", { class: "grow" }, addIn), h("button", { type: "button", class: "btn soft", onclick: add }, "Agregar")),
          h("span", { class: "hint" }, "Escribe un curso y pulsa Agregar. Puedes pegar varios separados por comas. Toca uno para quitarlo."),
          courseBox),
        h("h3", { class: "mt" }, "Qué preguntar"),
        sProfile.el, sMood.el,
        h("label", { class: "f", for: "qs-prompt" }, "Pregunta de la carita", prompt),
        sGad.el, sOp.el,
        h("label", { class: "f", for: "qs-k" }, "Mínimo de respuestas para mostrar un grupo", k),
        err, h("div", { class: "row end" }, save)),
      h("div", { class: "stack" },
        h("div", { class: "card flat stack tight" },
          h("h3", null, "Antes de usarla"),
          h("p", { class: "small ink2" }, "Haz una prueba tú misma desde tu celular: abre la encuesta, responde y mira cómo aparece en En vivo. Después borra esas respuestas de prueba con el botón de abajo."),
          h("p", { class: "small ink2" }, "Pide la autorización de la dirección y avisa a la psicóloga del colegio, por si algún estudiante necesita conversar.")),
        h("div", { class: "card stack" },
          h("h3", null, "Borrar respuestas"),
          h("p", { class: "small ink2" }, `Elimina para siempre las ${R.total} respuestas de esta encuesta. La configuración y el QR se mantienen.`),
          h("button", { type: "button", class: "btn danger", disabled: !R.total, onclick: () => confirmInline(holder, `Se borrarán ${R.total} respuestas y no se pueden recuperar.`, "Borrar todo", async () => {
            try { const r = await call("qs_admin_clear", { p_code: code, p_token: key }); toast(`${r.deleted} respuestas borradas`); await reload(); configurar(); }
            catch (x) { toast(msg(x)); }
          }) }, "Borrar respuestas"),
          holder))));
  }

  // ---------------------------------------------------------------- QR
  async function makeQr(size) {
    const { default: qrcode } = await import("../../vendor/qrcode.js");
    const q = qrcode(0, "M"); q.addData(studentUrl); q.make();
    const n = q.getModuleCount(), cell = 8, full = (n + 8) * cell;
    const svg = h("svg", { viewBox: `0 0 ${full} ${full}`, class: "qr-svg " + (size || ""), role: "img", "aria-label": "Código QR de la encuesta" },
      h("rect", { width: full, height: full, fill: "#ffffff" }));
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${(c + 4) * cell} ${(r + 4) * cell}h${cell}v${cell}h-${cell}z`;
    svg.appendChild(h("path", { d, fill: "#1d1838" }));
    return svg;
  }
  async function qr() {
    const svg = await makeQr();
    mount(body, h("div", { class: "card qr-card stack center print-area" },
      logo(),
      h("h2", null, R.title),
      h("p", { class: "ink2" }, "Escanea con tu celular · Anónima · Voluntaria"),
      svg,
      h("p", { class: "small muted" }, "¿No funciona la cámara? Entra a ", h("b", null, location.host + "/encuesta"), " y escribe el código"),
      h("p", { class: "codebox" }, R.code),
      h("div", { class: "row centered no-print" },
        h("button", { class: "btn", type: "button", onclick: () => projector() }, "Modo proyector"),
        h("button", { class: "btn soft", type: "button", onclick: () => window.print() }, "Imprimir"),
        h("button", { class: "btn soft", type: "button", onclick: async () => {
          try { await navigator.clipboard.writeText(studentUrl); toast("Enlace copiado"); } catch { toast("Copia el enlace a mano: " + studentUrl); }
        } }, "Copiar enlace"))));
  }
  async function projector() {
    const svg = await makeQr("big");
    const count = h("span", { class: "num" }, String(R.total));
    let t = null, closed = false;
    const onKey = (e) => { if (e.key === "Escape" || e.key === "Esc") close(); };
    // Si el navegador sale de pantalla completa (Esc, gesto o botón del sistema), también se cierra el modo proyector.
    const onFs = () => { if (!document.fullscreenElement && !document.webkitFullscreenElement) close(); };
    function close() {
      if (closed) return;
      closed = true;
      if (t) clearInterval(t);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("webkitfullscreenchange", onFs);
      ov.remove();
      try {
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        else if (document.webkitFullscreenElement) document.webkitExitFullscreen?.();
      } catch { /* nada que cerrar */ }
    }
    const ov = h("div", { class: "proj", role: "dialog", "aria-modal": "true", "aria-label": "QR en pantalla completa" },
      h("button", { type: "button", class: "btn proj-x", onclick: close }, "Salir"),
      h("div", { class: "proj-in", onclick: (e) => e.stopPropagation() },
        h("div", { class: "proj-qr" }, svg),
        h("div", { class: "proj-side" },
          logo(),
          h("h1", null, "Escanea y responde"),
          h("p", { class: "lede" }, R.title),
          h("p", { class: "proj-hint" }, "Es anónima: nadie sabrá qué respondiste."),
          h("div", { class: "proj-count" }, count, h("span", null, "respuestas")),
          h("p", { class: "small" }, "Código: ", h("b", { class: "mono" }, R.code)),
          h("p", { class: "tiny muted" }, "Para salir: botón Salir o tecla Esc"))));
    document.body.appendChild(ov);
    document.addEventListener("keydown", onKey);
    t = setInterval(async () => {
      if (!ov.isConnected) { clearInterval(t); return; }
      if (await reload(true)) {
        if (count.textContent !== String(R.total)) { count.textContent = String(R.total); count.classList.remove("bump"); void count.offsetWidth; count.classList.add("bump"); }
      }
    }, 5000);
    try {
      const fs = ov.requestFullscreen ? ov.requestFullscreen() : ov.webkitRequestFullscreen?.();
      if (fs && fs.then) await fs.catch(() => {});
      if (!closed && (document.fullscreenElement || document.webkitFullscreenElement)) {
        document.addEventListener("fullscreenchange", onFs);
        document.addEventListener("webkitfullscreenchange", onFs);
      }
    } catch { /* pantalla completa opcional */ }
  }

  mount(root, h("section", { class: "view survey-panel" },
    h("div", { class: "panel-head" },
      h("div", null,
        h("p", { class: "eyebrow" }, star(), R.institution || "Encuesta PULSO"),
        h("h1", { class: "sm" }, R.title),
        h("p", { class: "mt-s" }, statusPill, h("span", { class: "small muted" }, " · código " + R.code))),
      toggleBtn),
    tabsEl, body));
  paintHead();
  show("vivo");
}

function panelLogin(root, error) {
  const c = h("input", { class: "input mono", placeholder: "CÓDIGO", autocapitalize: "characters", maxlength: 12, id: "pl-code", "aria-label": "Código" });
  const k = h("input", { class: "input mono", type: "password", placeholder: "Clave del panel", autocomplete: "off", id: "pl-key", "aria-label": "Clave" });
  const err = errBox();
  mount(root, h("section", { class: "view narrow" }, h("form", {
    class: "card stack", novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      if (!c.value.trim() || !k.value.trim()) return showErr(err, "Escribe el código y la clave.");
      location.hash = "c=" + encodeURIComponent(c.value.trim().toUpperCase()) + "&k=" + encodeURIComponent(k.value.trim());
      surveyPanel(root);
    },
  },
    logo(),
    h("h1", { class: "sm" }, "Panel de la encuesta"),
    h("p", { class: "ink2" }, "Entra con el enlace que te dieron, o escribe el código y la clave."),
    c, k, err, h("button", { class: "btn block", type: "submit" }, "Entrar"))));
  if (error) showErr(err, error);
}
