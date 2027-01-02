// Every palette, in light and in dark, has to pass this before it is used: node design/checks/contrast.mjs
import { readFileSync } from "node:fs";

// foreground, background, WCAG minimum: 4.5 for text, 3 for icons
const PAIRS = [
  ["ink", "ground", 4.5], ["quiet", "ground", 3], ["voice-ink", "voice", 4.5], ["voice-quiet", "voice", 3], ["edge", "ground", 1.5], ["voice-aside", "voice", 4.5],
  ["dock-ink", "dock", 4.5], ["lit", "dock", 4.5], ["heard", "dock", 3], ["lit", "unheard", 3], ["press-ink", "press", 4.5],
];
// The spoken block has to stand out from the page by its fill or by the line each binding draws around it.
const EDGES = [["woven", "voice-quiet"], ["ruled", "voice-ink"]];
const design = readFileSync(new URL("../../DESIGN.md", import.meta.url), "utf8");
const css = readFileSync(new URL("../css/palettes.css", import.meta.url), "utf8");
const luminance = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

// A drawing takes the colors of the page by the formula of DESIGN.md. Black is the ink and white the ground, and the
// strong colors that books draw with have to stand out from the ground as an icon does. A pale one stays pale. One that is
// lit brings its own dark ground, which it keeps in the dark: black is the ground there.
const DRAWN = ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#00ffff", "#ff00ff", "#ff8000", "#1f77b4", "#ff7f0e", "#2ca02c", "#d62728", "#9467bd", "#8c564b", "#bcbd22", "#17becf"];
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const drawn = (hex, ground, ink, lit = false) => {
  const own = channels(hex);
  const light = 0.2126 * own[0] + 0.7152 * own[1] + 0.0722 * own[2];
  const place = (light + 3 * (lit ? Math.max : Math.min)(...own)) / 4;
  const [black, white] = (lit ? [ground, ink] : [ink, ground]).map(channels);
  return `#${black.map((from, i) => from + (white[i] - from) * place + 0.4 * (own[i] - light))
    .map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("")}`;
};

// Any other image is dimmed in the dark, no further than what keeps black on its white readable.
const LEAST_DIM = 0.46;
const dimmed = `#${Math.round(LEAST_DIM * 255).toString(16).repeat(3)}`;

let failed = false;
if (contrast("#000000", dimmed) < 4.5 || !design.includes(`never under ${LEAST_DIM} on the page`)) {
  failed = true;
  console.log(`black on a white figure is ${contrast("#000000", dimmed).toFixed(2)} in the dark, needs 4.5, and DESIGN.md has to say that the factor is ${LEAST_DIM}`);
}
for (const [, palette, body] of css.matchAll(/data-palette="([\w-]+)"\] \{([^}]*)\}/g)) {
  const roles = Object.fromEntries([...body.matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)].map(([, role, light, dark]) => [role, { light, dark }]));
  for (const theme of ["light", "dark"]) {
    // DESIGN.md repeats the values for whoever builds the app, so they cannot drift apart.
    for (const [role, value] of Object.entries(roles)) {
      if (design.includes(`${palette}-${theme}-${role}: "${value[theme]}"`)) continue;
      failed = true;
      console.log(`${palette} ${theme}: DESIGN.md does not say that ${role} is ${value[theme]}`);
    }
    for (const [front, behind, minimum] of PAIRS) {
      const ratio = roles[front] && roles[behind] ? contrast(roles[front][theme], roles[behind][theme]) : 0;
      if (ratio >= minimum) continue;
      failed = true;
      console.log(`${palette} ${theme}: ${front} on ${behind} is ${ratio.toFixed(2)}, needs ${minimum}`);
    }
    const [ground, ink] = [roles.ground[theme], roles.ink[theme]];
    if (drawn("#000000", ground, ink) !== ink || drawn("#ffffff", ground, ink) !== ground) {
      failed = true;
      console.log(`${palette} ${theme}: the black and the white of a drawing are not its ink and its ground`);
    }
    for (const color of DRAWN) {
      const ratio = contrast(drawn(color, ground, ink), ground);
      if (ratio >= 3) continue;
      failed = true;
      console.log(`${palette} ${theme}: ${color} in a drawing is ${ratio.toFixed(2)} on ground, needs 3`);
    }
    if (theme === "dark") {
      for (const color of [...DRAWN, "#ffffff"]) {
        const ratio = contrast(drawn(color, ground, ink, true), ground);
        if (ratio >= 3) continue;
        failed = true;
        console.log(`${palette} ${theme}: ${color} in a drawing on black is ${ratio.toFixed(2)} on ground, needs 3`);
      }
    }
    // The chosen option has to stand out too, among the choices of a ruled dock.
    if (Math.max(...["voice", "voice-ink"].map((role) => contrast(roles[role][theme], roles.dock[theme]))) < 3) {
      failed = true;
      console.log(`${palette} ${theme}: the chosen option does not stand out from the dock`);
    }
    for (const [binding, edge] of EDGES) {
      const ratio = Math.max(...["voice", edge].map((role) => contrast(roles[role][theme], roles.ground[theme])));
      if (ratio >= 3) continue;
      failed = true;
      console.log(`${palette} ${theme}: the ${binding} block stands out by ${ratio.toFixed(2)}, needs 3`);
    }
  }
  console.log(`${palette}: ${Object.keys(roles).length} roles checked`);
}
process.exitCode = failed ? 1 : 0;
