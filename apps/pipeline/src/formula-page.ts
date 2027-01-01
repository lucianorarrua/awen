import { escaped, markedUp } from "./formula-reader.ts";
import type { ShownFormula } from "./formula-readings.ts";
import type { FormulaDecision } from "./ports.ts";
import { NOTICE } from "./spoken-form.ts";

/** A formula with what is proposed or decided for it. */
export type Reviewed = { /** Counted from 1 in its chapter. */ number: number; formula: ShownFormula; before: string; after: string; decision: FormulaDecision; accepted: boolean };
export type ReviewedChapter = { number: number; title: string; formulas: Reviewed[] };

const STYLE = `body{font:16px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a;background:#fff}
article{display:grid;grid-template-columns:3rem minmax(0,1fr);gap:.25rem 1rem;padding:1rem 0;border-top:1px solid #ccc}
article>*{grid-column:2;margin:0;overflow-wrap:anywhere}article>.number{grid-column:1;grid-row:1;font-weight:700}
img{max-width:100%;height:auto}.line{font-size:1.25rem}.around{color:#555}.around b{color:#1a1a1a}.missing{color:#a00000}`;

/** A page to see the formulas of some chapters beside how they are read, which a terminal cannot show. Everything in it is escaped, and it opens nothing else. */
export function formulaPage(title: string, chapters: ReviewedChapter[]): string {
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
${chapters.map(({ number, title, formulas }) => `<h2>Chapter ${number}: ${escaped(title)}</h2>\n${formulas.map(articleOf).join("\n")}`).join("\n")}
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

function articleOf({ number, formula, before, after, decision, accepted }: Reviewed): string {
  const shown = formula.line ? `<p class="line">${markedUp(formula.line)}</p>` : `<p><img alt="" src="data:image/${formula.flat!.type};base64,${formula.flat!.data.toString("base64")}"></p>`;
  const missing = !decision.reading && decision.say !== "nothing";
  return `<article>
<p class="number">${number}</p>
${shown}
<p${missing ? ' class="missing"' : ""}>${missing ? "It has no reading. " : ""}Heard as: ${escaped(heardAs(decision))}${accepted ? " (accepted)" : ""}</p>
<p class="around">${escaped(before)}<b>[${number}]</b>${escaped(after)}</p>
</article>`;
}
