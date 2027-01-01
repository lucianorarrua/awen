import { escaped, markedUp } from "./html.ts";
import type { ShownFormula } from "./formula-readings.ts";
import type { FormulaDecision } from "./ports.ts";
import { NOTICE } from "./spoken-form.ts";

/** A formula with what is proposed or decided for it. */
export type Reviewed = { /** Counted from 1 in its chapter. */ number: number; formula: ShownFormula; before: string; after: string; decision: FormulaDecision; accepted: boolean; /** Whether there is an answer for it, also one without a reading. */ asked: boolean };
export type ReviewedChapter = { number: number; title: string; formulas: Reviewed[] };

const STYLE = `body{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a;background:#fff;overflow-wrap:anywhere}
article{display:grid;grid-template-columns:3rem minmax(0,1fr);gap:.25rem 1rem;padding:1rem 0;border-top:1px solid #ccc}
article>*{grid-column:2;margin:0}article>.number{grid-column:1;grid-row:1;font-weight:700}
img{max-width:100%;height:auto;background:#fff}.line{font-size:1.25rem}.around{color:#555}.around b{color:#1a1a1a}.missing{color:#a00000}`;

/** A page to see the formulas of some chapters beside how they are read, which a terminal cannot show. Everything in it is escaped, and it opens nothing else. */
export function formulaPage(title: string, chapters: ReviewedChapter[]): string {
  /** Where each image is. Once in the page, since one in every chapter would make it as large as the book many times over. */
  const shown = new Map<string, string>();
  const imageOf = (chapter: number, { number, formula }: Reviewed): string => {
    const before = shown.get(formula.key);
    if (before) return `<p>The same image as ${before}.</p>`;
    shown.set(formula.key, `formula ${number} of chapter ${chapter}`);
    const { type, data } = formula.flat ?? formula.image!;
    return `<p><img alt="" src="data:image/${type === "jpg" ? "jpeg" : type};base64,${data.toString("base64")}"></p>`;
  };
  const sections = chapters.map(({ number, title, formulas }) => `<h2>Chapter ${number}: ${escaped(title)}</h2>\n${formulas.map((one) => articleOf(one, one.formula.line ? `<p class="line">${markedUp(one.formula.line)}</p>` : imageOf(number, one))).join("\n")}`);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width">
<title>Formulas of ${escaped(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>Formulas of ${escaped(title)}</h1>
<p>Change or accept them in the terminal, by their number.</p>
${sections.join("\n")}
</body>
</html>
`;
}

/** What is heard for a formula, in words. */
export function heardAs({ reading, say }: FormulaDecision): string {
  if (say === "nothing") return "not a formula, so nothing is said for it";
  if (say === "reading") return `“${reading}”`;
  return `“${NOTICE}”${reading ? ` instead of “${reading}”` : ""}`;
}

function articleOf({ number, before, after, decision, accepted, asked }: Reviewed, shown: string): string {
  const missing = !decision.reading && decision.say !== "nothing";
  return `<article>
<p class="number">${number}</p>
${shown}
<p${missing ? ' class="missing"' : ""}>${asked ? `${missing ? "It has no reading. " : ""}Heard as: ${escaped(heardAs(decision))}${accepted ? " (accepted)" : ""}` : "Its reading was not asked for yet."}</p>
<p class="around">${escaped(before)}<b>[${number}]</b>${escaped(after)}</p>
</article>`;
}
