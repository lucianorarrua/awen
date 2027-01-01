import type { Line } from "./ports.ts";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escaped = (text: string): string => text.replace(/[&<>"']/g, (character) => ENTITIES[character]!);

/** A line as HTML, with nothing in it that could be taken for anything else, for the page that a person opens and for the language model. */
export function markedUp({ text, scripts = [] }: Line): string {
  const characters = [...text];
  let [html, done] = ["", 0];
  const until = (end: number) => {
    html += escaped(characters.slice(done, end).join(""));
    done = end;
  };
  for (const { from, to, type } of scripts) {
    until(from);
    html += `<${type}>`;
    until(to);
    html += `</${type}>`;
  }
  until(characters.length);
  return html;
}
