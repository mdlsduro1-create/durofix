// Caritas de ánimo dibujadas en SVG (sin emojis). v va de 1 (muy mal) a 5 (muy bien).
import { h } from "./ui.js";

const MOUTH = [
  "M15 31 Q24 23 33 31", // muy mal
  "M16 30 Q24 26 32 30", // mal
  "M16 29 L32 29",       // normal
  "M16 27 Q24 32 32 27", // bien
  "M14 26 Q24 36 34 26", // muy bien
];
const BROW = [
  ["M13 15 L20 18", "M35 15 L28 18"],
  ["M14 17 L20 17", "M34 17 L28 17"],
  null, null, null,
];

export function face(v, cls = "face") {
  const i = Math.min(Math.max(v, 1), 5) - 1;
  const kids = [
    h("circle", { cx: 24, cy: 24, r: 21, fill: "none", stroke: "currentColor", "stroke-width": 2.6 }),
    h("circle", { cx: 17.5, cy: 21, r: 2.4, fill: "currentColor" }),
    h("circle", { cx: 30.5, cy: 21, r: 2.4, fill: "currentColor" }),
    h("path", { d: MOUTH[i], fill: "none", stroke: "currentColor", "stroke-width": 2.6, "stroke-linecap": "round" }),
  ];
  if (BROW[i]) BROW[i].forEach((d) => kids.push(h("path", { d, fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round" })));
  return h("svg", { viewBox: "0 0 48 48", class: cls, "aria-hidden": "true" }, ...kids);
}

export function check(cls = "check-ic") {
  return h("svg", { viewBox: "0 0 24 24", class: cls, "aria-hidden": "true" },
    h("path", { d: "M5 12.5 L10 17.5 L19 7", fill: "none", stroke: "currentColor", "stroke-width": 2.6, "stroke-linecap": "round", "stroke-linejoin": "round" }));
}
