// Encuesta piloto sin cuentas: el estudiante entra por QR, elige su curso y responde.
// Panel de resultados con segmentación por curso, grado, sexo y edad.
import { h, mount, star, toast, loading, download, dec, errBox, showErr, busy } from "../ui.js";
import { sb, errMsg } from "../sb.js";

const FACES = [["😣", "Muy mal"], ["😕", "Mal"], ["😐", "Normal"], ["🙂", "Bien"], ["😄", "Muy bien"]];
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
const AGES = [12, 13, 14, 15, 16, 17, 18];
const YNM = [["si", "Sí"], ["talvez", "Tal vez"], ["no", "No"]];
const WORRIES = [["examenes", "Exámenes"], ["tareas", "Tareas"], ["companeros", "Compañeros"], ["casa", "Casa"], ["futuro", "El futuro"], ["otro", "Otra cosa"]];
const K = 5;

async function call(name, args) {
  const { data, error } = await sb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
const SURVEY_MSG = {
  encuesta_no_encontrada: "No encontramos esta encuesta. Revisa el enlace o el código QR.",
  encuesta_cerrada: "Esta encuesta ya está cerrada. ¡Gracias igual!",
  clave_invalida: "El código o la clave no coinciden.",
  limite_respuestas: "La encuesta alcanzó su límite de respuestas.",
};
const msg = (e) => { const m = String(e.message || e); for (const k in SURVEY_MSG) if (m.includes(k)) return SURVEY_MSG[k]; return errMsg(e); };

const chip = (label, pressed, onclick, cls = "chip-t") => h("button", { type: "button", class: cls, "aria-pressed": String(!!pressed), onclick }, label);
const doneKey = (code) => "pulso.encuesta." + code;

// =====================================================================
// Estudiante
// =====================================================================
export async function surveyStudent(root) {
  document.title = "Encuesta · PULSO";
  const code = (new URLSearchParams(location.search).get("c") || "").toUpperCase();
  if (!code) return askCode(root);
  let info;
  try { info = await call("survey_info", { p_code: code }); } catch (e) { info = null; }
  if (!info) return screen(root, "No encontramos esta encuesta", "Revisa el enlace o vuelve a escanear el código QR.");
  if (!info.open) return screen(root, "La encuesta está cerrada", "Gracias por tu interés. Si crees que es un error, avisa a tu profesor.");

  const A = { course: null, sex: null, age: null, mood: null, gad: Array(7).fill(null), weekly: null, chat: null, worries: new Set() };
  const steps = ["intro", "about", "mood", ...GAD.map((_, i) => "gad" + i), "opinion", "send"];
  let i = 0;
  const card = h("div", { class: "card survey-card" });
  const bar = h("div", { class: "survey-bar" }, h("i"));
  mount(root, h("section", { class: "view survey" }, bar, card));

  const next = () => { i = Math.min(i + 1, steps.length - 1); paint(); };
  const back = () => { i = Math.max(i - 1, 1); paint(); };
  const backBtn = () => h("button", { type: "button", class: "btn soft sm", onclick: back }, "Atrás");

  function paint() {
    bar.firstChild.style.width = Math.round((i / (steps.length - 1)) * 100) + "%";
    const s = steps[i];
    card.classList.remove("pop-in"); void card.offsetWidth; card.classList.add("pop-in");
    if (s === "intro") {
      let already = false;
      try { already = localStorage.getItem(doneKey(code)) === "1"; } catch { }
      mount(card,
        h("div", { class: "survey-logo" }, star(), "PULSO"),
        h("h1", { class: "sm" }, info.title),
        h("p", { class: "lede" }, info.institution),
        h("div", { class: "survey-badges" }, h("span", null, "🔒 Anónima"), h("span", null, "⏱ 3 minutos"), h("span", null, "🙋 Voluntaria")),
        h("p", { class: "small ink2" }, "No pedimos tu nombre. Nadie, ni tus profes ni la psicóloga, puede saber qué respondiste. Los resultados se ven solo por curso, y solo si respondieron al menos cinco personas."),
        already ? h("p", { class: "note" }, "En este celular ya se respondió la encuesta. Si eres otra persona, puedes empezar igual.") : null,
        h("button", { type: "button", class: "btn block big", onclick: next }, "Empezar"));
    } else if (s === "about") {
      const ok = () => A.course && A.sex;
      const go = h("button", { type: "button", class: "btn block", disabled: !ok(), onclick: next }, "Seguir");
      const refresh = () => { go.disabled = !ok(); };
      const group = (title, items, key, extra) => {
        const box = h("div", { class: "chips survey-chips" });
        const draw = () => mount(box, items.map(([v, t]) => chip(t, A[key] === v, () => { A[key] = v; draw(); refresh(); })));
        draw();
        return h("div", { class: "stack tight" }, h("p", { class: "survey-q" }, title), extra || null, box);
      };
      mount(card,
        h("p", { class: "eyebrow" }, star(), "Sobre ti"),
        group("¿En qué curso estás?", info.courses.map((c) => [c, c]), "course"),
        group("Eres…", SEX, "sex"),
        group("¿Cuántos años tienes? (opcional)", [...AGES.map((a) => [a, String(a)]), [null, "Prefiero no decir"]], "age"),
        go);
    } else if (s === "mood") {
      mount(card,
        h("p", { class: "eyebrow" }, star(), "Hoy"),
        h("h2", null, "¿Cómo te sientes hoy?"),
        h("div", { class: "moods" }, FACES.map(([f, t], v) => h("button", {
          type: "button", class: "mood", "aria-pressed": String(A.mood === v + 1), "aria-label": t,
          onclick: () => { A.mood = v + 1; setTimeout(next, 180); paint(); },
        }, f, h("small", null, t)))),
        h("div", { class: "row between" }, backBtn(), h("span", { class: "tiny muted" }, "Toca una carita")));
    } else if (s.startsWith("gad")) {
      const q = Number(s.slice(3));
      mount(card,
        h("p", { class: "eyebrow" }, star(), `Pregunta ${q + 1} de 7`),
        h("p", { class: "small muted" }, "En las últimas dos semanas, ¿con qué frecuencia te pasó esto?"),
        h("h2", null, GAD[q]),
        h("div", { class: "survey-opts" }, OPTS.map((o, v) => h("button", {
          type: "button", class: "survey-opt", "aria-pressed": String(A.gad[q] === v),
          onclick: () => { A.gad[q] = v; setTimeout(next, 180); paint(); },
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
        h("div", { class: "stack tight" }, h("p", { class: "survey-q" }, "¿Qué te preocupa más? (puedes marcar varias)"), wbox),
        err, h("div", { class: "row between" }, backBtn(), h("span")), send);
    }
  }

  async function submit(btn, err) {
    showErr(err, "");
    if (!A.weekly || !A.chat) return showErr(err, "Responde las dos preguntas de opinión.");
    if (A.gad.some((x) => x === null) || !A.mood || !A.course || !A.sex) return showErr(err, "Falta alguna respuesta. Usa Atrás para revisar.");
    await busy(btn, async () => {
      try {
        const r = await call("survey_submit", {
          p_code: code, p_course: A.course, p_sex: A.sex, p_age: A.age, p_mood: A.mood,
          p_gad: A.gad, p_weekly: A.weekly, p_chat: A.chat, p_worries: [...A.worries],
        });
        try { localStorage.setItem(doneKey(code), "1"); } catch { }
        thanks(r.suggest_talk);
      } catch (e) { showErr(err, msg(e)); }
    });
  }

  function thanks(talk) {
    bar.firstChild.style.width = "100%";
    mount(card,
      h("div", { class: "survey-done" }, "✓"),
      h("h1", { class: "sm center" }, "¡Gracias por responder!"),
      h("p", { class: "lede center" }, "Tus respuestas ayudan a que el colegio cuide mejor a todos."),
      talk ? h("div", { class: "note" }, "Parece que estos días han sido pesados. No tienes que cargarlo solo: puedes hablar con la psicóloga del colegio o con alguien de confianza.") : null,
      h("div", { class: "card ink stack tight" },
        h("p", { class: "tiny" }, "Si necesitas hablar con alguien ahora"),
        h("p", null, h("b", null, "Familia Segura, UNICEF Bolivia")),
        h("p", { class: "small" }, "Línea gratuita 800 11 30 40 · WhatsApp 77797667")),
      h("p", { class: "small ink2 center" }, "Un tip: respira lento contando hasta 4 al inhalar y hasta 6 al soltar el aire. Repite tres veces."),
      h("button", { type: "button", class: "btn soft block", onclick: () => { location.reload(); } }, "Otro estudiante va a responder en este celular"));
  }
  paint();
}

function askCode(root) {
  const inp = h("input", { class: "input mono center", maxlength: 12, placeholder: "CÓDIGO", autocapitalize: "characters" });
  mount(root, h("section", { class: "view narrow survey" }, h("div", { class: "card survey-card stack" },
    h("div", { class: "survey-logo" }, star(), "PULSO"),
    h("h1", { class: "sm" }, "Encuesta de bienestar"),
    h("p", { class: "ink2" }, "Escribe el código que te dieron o escanea el QR del aula."),
    inp,
    h("button", { type: "button", class: "btn block", onclick: () => { if (inp.value.trim()) location.href = "/encuesta?c=" + encodeURIComponent(inp.value.trim().toUpperCase()); } }, "Entrar"))));
}

function screen(root, title, text) {
  mount(root, h("section", { class: "view narrow survey" }, h("div", { class: "card survey-card stack center" },
    h("div", { class: "survey-logo" }, star(), "PULSO"), h("h1", { class: "sm" }, title), h("p", { class: "ink2" }, text))));
}

// =====================================================================
// Panel de resultados
// =====================================================================
const grade = (c) => { const m = String(c).match(/^\s*(\d+)\s*(ro|do|to|ero|vo|mo|no|°|º)?/i); return m ? m[1] + (m[2] ? m[2].toLowerCase().replace("ero", "ro") : "°") : c; };
const SEXN = Object.fromEntries(SEX);
const level = (v) => (v >= 3.5 ? "estable" : v >= 2.7 ? "atencion" : "alerta");
const LVN = { estable: "Estable", atencion: "Atención", alerta: "Alerta" };
const gadBand = (s) => (s <= 4 ? 0 : s <= 9 ? 1 : s <= 14 ? 2 : 3);
const BANDS = ["Mínima (0 a 4)", "Leve (5 a 9)", "Moderada (10 a 14)", "Severa (15 a 21)"];
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

export async function surveyPanel(root) {
  document.title = "Resultados · Encuesta PULSO";
  const hp = new URLSearchParams(location.hash.slice(1));
  let code = (hp.get("c") || "").toUpperCase(), key = hp.get("k") || "";
  if (!code || !key) return panelLogin(root);
  mount(root, loading("Cargando resultados"));
  let R;
  try { R = await call("survey_results", { p_code: code, p_key: key }); }
  catch (e) { return panelLogin(root, msg(e)); }

  const rows = R.answers.map((a) => ({ ...a, gr: grade(a.c) }));
  const F = { c: new Set(), gr: new Set(), s: new Set(), a: new Set() };
  let compareBy = "c";
  const body = h("div", { class: "stack" });
  const studentUrl = `${location.origin}/encuesta?c=${R.code}`;

  const head = h("div", { class: "panel-head" },
    h("div", null,
      h("p", { class: "eyebrow" }, star(), R.institution),
      h("h1", { class: "sm" }, R.title),
      h("p", { class: "lede mt-s" }, `${rows.length} respuestas · código ${R.code} · `,
        h("span", { class: "pill " + (R.open ? "p-dark" : "p-soft") }, R.open ? "Abierta" : "Cerrada"))),
    h("div", { class: "row" },
      h("button", { class: "btn sm", type: "button", onclick: () => surveyPanel(root) }, "Actualizar"),
      h("button", { class: "btn soft sm", type: "button", onclick: () => showQR() }, "QR para el aula"),
      h("button", { class: "btn soft sm", type: "button", onclick: () => exportCsv() }, "Descargar datos"),
      h("button", { class: "btn soft sm", type: "button", onclick: (e) => busy(e.currentTarget, async () => {
        try { await call("survey_admin", { p_code: code, p_key: key, p_action: R.open ? "cerrar" : "abrir" }); toast(R.open ? "Encuesta cerrada" : "Encuesta abierta"); surveyPanel(root); }
        catch (x) { toast(msg(x)); }
      }) }, R.open ? "Cerrar encuesta" : "Abrir encuesta"),
      h("button", { class: "btn soft sm", type: "button", onclick: () => editCourses() }, "Editar cursos")));
  const extra = h("div");

  function filters() {
    const dims = [
      ["c", "Curso", [...new Set(rows.map((r) => r.c))].sort()],
      ["gr", "Grado", [...new Set(rows.map((r) => r.gr))].sort()],
      ["s", "Sexo", SEX.map((x) => x[0]).filter((v) => rows.some((r) => r.s === v))],
      ["a", "Edad", [...new Set(rows.map((r) => r.a).filter((x) => x))].sort((a, b) => a - b)],
    ];
    return h("div", { class: "card stack tight filters" },
      h("div", { class: "row between" }, h("h3", null, "Filtrar"), h("button", { class: "btn soft sm", type: "button", onclick: () => { Object.values(F).forEach((s) => s.clear()); draw(); } }, "Ver todo")),
      dims.map(([k, t, vals]) => vals.length ? h("div", { class: "frow" }, h("span", { class: "flabel" }, t),
        h("div", { class: "chips" }, vals.map((v) => chip(k === "s" ? SEXN[v] : String(v), F[k].has(v), () => { F[k].has(v) ? F[k].delete(v) : F[k].add(v); draw(); })))) : null));
  }
  const pass = (r) => (!F.c.size || F.c.has(r.c)) && (!F.gr.size || F.gr.has(r.gr)) && (!F.s.size || F.s.has(r.s)) && (!F.a.size || F.a.has(r.a));

  function draw() {
    const D = rows.filter(pass);
    const n = D.length;
    const protectedMsg = h("div", { class: "empty" }, `Con los filtros elegidos hay ${n} ${n === 1 ? "respuesta" : "respuestas"}. Para cuidar el anonimato se necesitan al menos ${K}.`);
    if (!rows.length) {
      mount(body, h("div", { class: "card stack center" }, h("h2", null, "Todavía no hay respuestas"),
        h("p", { class: "ink2" }, "Muestra el QR en el aula o comparte el enlace con los estudiantes."),
        h("p", { class: "codebox" }, studentUrl), h("div", { class: "row centered" }, h("button", { class: "btn", type: "button", onclick: () => showQR() }, "Mostrar QR"))));
      return;
    }
    if (n < K) { mount(body, filters(), protectedMsg); return; }
    const mood = avg(D.map((r) => r.m)), lv = level(mood);
    const high = D.filter((r) => r.gs >= 10).length;
    const weeklyYes = D.filter((r) => r.w === "si").length, chatYes = D.filter((r) => r.ch === "si").length;

    const kpi = (v, k, d, cls = "") => h("div", { class: "card kpi " + cls }, h("div", { class: "v" }, v), h("div", { class: "k" }, k), d ? h("div", { class: "d" }, d) : null);
    const bars = (items, max, colorFn) => h("div", { class: "hbars" }, items.map(([label, v, sub], idx) =>
      h("div", { class: "hbar" }, h("span", { class: "hl" }, label),
        h("span", { class: "ht" }, (() => { const b = h("i", { class: colorFn ? colorFn(idx) : "" }); b.style.width = (max ? (v / max) * 100 : 0) + "%"; return b; })()),
        h("span", { class: "hv" }, sub ?? String(v)))));

    // Distribuciones
    const moodCounts = [1, 2, 3, 4, 5].map((v) => D.filter((r) => r.m === v).length);
    const bandCounts = [0, 1, 2, 3].map((b) => D.filter((r) => gadBand(r.gs) === b).length);
    const stack = h("div", { class: "stackbar" }, bandCounts.map((c, b) => { const s = h("i", { class: "b" + b, title: `${BANDS[b]}: ${c}` }); s.style.flex = String(c || 0.0001); return s; }));
    const sym = GAD_SHORT.map((t, q) => [t, pct(D.filter((r) => r.g[q] >= 2).length, n)]).sort((a, b) => b[1] - a[1]);
    const wor = WORRIES.map(([v, t]) => [t, D.filter((r) => (r.p || []).includes(v)).length]).sort((a, b) => b[1] - a[1]);
    const ynBar = (key) => { const c = YNM.map(([v]) => D.filter((r) => r[key] === v).length);
      return h("div", { class: "stackbar yn" }, c.map((x, j) => { const s = h("i", { class: "y" + j }, x ? `${YNM[j][1]} ${pct(x, n)}%` : ""); s.style.flex = String(x || 0.0001); return s; })); };

    // Comparación por segmento
    const segKey = { c: (r) => r.c, gr: (r) => r.gr, s: (r) => SEXN[r.s], a: (r) => (r.a ? r.a + " años" : "No dijo") }[compareBy];
    const groups = {}; D.forEach((r) => { const g = segKey(r); (groups[g] = groups[g] || []).push(r); });
    const segRows = Object.entries(groups).map(([g, xs]) => {
      if (xs.length < K) return h("tr", { class: "prot" }, h("td", null, g), h("td", null, String(xs.length)), h("td", { colspan: 4 }, "Protegido: menos de 5 respuestas"));
      const m = avg(xs.map((r) => r.m)), l = level(m), hp2 = pct(xs.filter((r) => r.gs >= 10).length, xs.length);
      const bar = h("span", { class: "mini" }, (() => { const b = h("i"); b.style.width = hp2 + "%"; return b; })());
      return h("tr", null, h("td", null, h("b", null, g)), h("td", null, String(xs.length)),
        h("td", null, h("span", { class: "dot lv-" + l }), dec(m, 1)),
        h("td", null, h("span", { class: "pill lvp-" + l }, LVN[l])),
        h("td", null, bar, " ", hp2 + "%"),
        h("td", null, pct(xs.filter((r) => r.w === "si").length, xs.length) + "%"));
    });

    mount(body,
      filters(),
      h("div", { class: "kpis" },
        kpi(String(n), "Respuestas", F.c.size || F.gr.size || F.s.size || F.a.size ? "Con los filtros elegidos" : "En total"),
        kpi(dec(mood, 1), "Ánimo promedio", "De 1 (muy mal) a 5 (muy bien) · " + LVN[lv], "lvk-" + lv),
        kpi(pct(high, n) + "%", "Con señal de ansiedad", "GAD-7 de 10 o más (" + high + ")", high / n >= 0.25 ? "lvk-alerta" : ""),
        kpi(pct(weeklyYes, n) + "%", "Lo usaría cada semana", "Respondió sí"),
        kpi(pct(chatYes, n) + "%", "Usaría el chat", "Respondió sí")),
      h("div", { class: "grid-2" },
        h("div", { class: "card stack" }, h("h3", null, "¿Cómo se sienten hoy?"),
          h("div", { class: "facebars" }, moodCounts.map((c, v) => h("div", { class: "fb" },
            h("span", { class: "fbv" }, String(c)),
            (() => { const b = h("i", { class: "m" + v }); b.style.height = (Math.max(...moodCounts) ? (c / Math.max(...moodCounts)) * 100 : 0) + "%"; return b; })(),
            h("span", { class: "fbf" }, FACES[v][0]), h("span", { class: "tiny muted" }, FACES[v][1]))))),
        h("div", { class: "card stack" }, h("h3", null, "Nivel de ansiedad (GAD-7)"), stack,
          h("div", { class: "legend" }, BANDS.map((b, j) => h("span", null, h("i", { class: "lg b" + j }), `${b}: ${bandCounts[j]} (${pct(bandCounts[j], n)}%)`))),
          h("p", { class: "tiny muted" }, "El GAD-7 orienta, no diagnostica. Un puntaje de 10 o más sugiere conversar con un profesional."))),
      h("div", { class: "card stack" },
        h("div", { class: "row between" }, h("h3", null, "Comparar por"),
          h("div", { class: "tabs" }, [["c", "Curso"], ["gr", "Grado"], ["s", "Sexo"], ["a", "Edad"]].map(([k, t]) =>
            h("button", { type: "button", "aria-selected": String(compareBy === k), onclick: () => { compareBy = k; draw(); } }, t)))),
        h("div", { class: "t-wrap" }, h("table", { class: "t" },
          h("thead", null, h("tr", null, ["Grupo", "Respuestas", "Ánimo", "Semáforo", "Señal de ansiedad", "Lo usaría"].map((x) => h("th", null, x)))),
          h("tbody", null, segRows)))),
      h("div", { class: "grid-2" },
        h("div", { class: "card stack" }, h("h3", null, "Síntomas más frecuentes"), h("p", { class: "tiny muted" }, "Porcentaje que lo siente más de la mitad de los días o casi todos los días"),
          bars(sym.map(([t, p]) => [t, p, p + "%"]), 100, () => "sym")),
        h("div", { class: "card stack" }, h("h3", null, "¿Qué les preocupa más?"),
          bars(wor.map(([t, c]) => [t, c, `${c} (${pct(c, n)}%)`]), Math.max(...wor.map((w) => w[1]), 1), (i) => "w" + Math.min(i, 3)))),
      h("div", { class: "card stack" }, h("h3", null, "Opinión sobre PULSO"),
        h("p", { class: "small" }, "¿Respondería algo así cada semana?"), ynBar("w"),
        h("p", { class: "small" }, "¿Usaría un chat confidencial con la psicóloga?"), ynBar("ch")));
  }

  function showQR() {
    import("../../vendor/qrcode.js").then(({ default: qrcode }) => {
      const q = qrcode(0, "M"); q.addData(studentUrl); q.make();
      const n = q.getModuleCount(), cell = 8, size = (n + 8) * cell;
      const svg = h("svg", { viewBox: `0 0 ${size} ${size}`, class: "qr-svg", role: "img", "aria-label": "Código QR de la encuesta" },
        h("rect", { width: size, height: size, fill: "#fff" }));
      let d = "";
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${(c + 4) * cell} ${(r + 4) * cell}h${cell}v${cell}h-${cell}z`;
      svg.appendChild(h("path", { d, fill: "#1d1838" }));
      mount(extra, h("div", { class: "card qr-card stack center print-area" },
        h("div", { class: "survey-logo" }, star(), "PULSO"),
        h("h2", null, "Encuesta de bienestar"),
        h("p", { class: "ink2" }, "Escanea con tu celular · Anónima · 3 minutos"),
        svg,
        h("p", { class: "codebox" }, studentUrl.replace(/^https?:\/\//, "")),
        h("div", { class: "row centered no-print" },
          h("button", { class: "btn", type: "button", onclick: () => window.print() }, "Imprimir"),
          h("button", { class: "btn soft", type: "button", onclick: () => { navigator.clipboard?.writeText(studentUrl).then(() => toast("Enlace copiado")); } }, "Copiar enlace"),
          h("button", { class: "btn soft", type: "button", onclick: () => mount(extra) }, "Ocultar"))));
      extra.scrollIntoView({ behavior: "smooth" });
    });
  }

  function editCourses() {
    const ta = h("textarea", { class: "input", rows: 8 }); ta.value = R.courses.join("\n");
    const err = errBox();
    mount(extra, h("div", { class: "card stack" }, h("h3", null, "Cursos de la encuesta"),
      h("p", { class: "small ink2" }, "Uno por línea, tal como quieres que los vean los estudiantes. Por ejemplo: 5to A"),
      ta, err,
      h("div", { class: "row end" },
        h("button", { class: "btn soft", type: "button", onclick: () => mount(extra) }, "Cancelar"),
        h("button", { class: "btn", type: "button", onclick: (e) => busy(e.currentTarget, async () => {
          const list = ta.value.split(/\n+/).map((s) => s.trim()).filter(Boolean);
          if (!list.length) return showErr(err, "Escribe al menos un curso.");
          try { await call("survey_admin", { p_code: code, p_key: key, p_action: "cursos", p_courses: list }); toast("Cursos guardados"); surveyPanel(root); }
          catch (x) { showErr(err, msg(x)); }
        }) }, "Guardar"))));
  }

  function exportCsv() {
    const head = ["curso", "grado", "sexo", "edad", "animo", ...GAD.map((_, i) => "gad" + (i + 1)), "gad_total", "nivel_gad", "semanal", "chat", "preocupaciones", "fecha"];
    const esc = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    const lines = rows.map((r) => [r.c, r.gr, SEXN[r.s], r.a ?? "", r.m, ...r.g, r.gs, BANDS[gadBand(r.gs)], r.w, r.ch, (r.p || []).join(" "), r.d].map(esc).join(","));
    download(`encuesta_${R.code}.csv`, "﻿" + [head.join(","), ...lines].join("\n"), "text/csv");
  }

  mount(root, h("section", { class: "view survey-panel" }, head, extra, body));
  draw();
}

function panelLogin(root, error) {
  const c = h("input", { class: "input mono", placeholder: "CÓDIGO", autocapitalize: "characters", maxlength: 12 });
  const k = h("input", { class: "input mono", type: "password", placeholder: "Clave de resultados", autocomplete: "off" });
  const err = errBox();
  mount(root, h("section", { class: "view narrow" }, h("form", {
    class: "card stack", novalidate: true,
    onsubmit: (e) => { e.preventDefault(); if (!c.value.trim() || !k.value.trim()) return showErr(err, "Escribe el código y la clave.");
      location.hash = "c=" + encodeURIComponent(c.value.trim().toUpperCase()) + "&k=" + encodeURIComponent(k.value.trim()); surveyPanel(root); },
  },
    h("div", { class: "survey-logo" }, star(), "PULSO"),
    h("h1", { class: "sm" }, "Resultados de la encuesta"),
    h("p", { class: "ink2" }, "Entra con el código de la encuesta y la clave de resultados."),
    c, k, err, h("button", { class: "btn block", type: "submit" }, "Ver resultados"))));
  if (error) showErr(err, error);
}
