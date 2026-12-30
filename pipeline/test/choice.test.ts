import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { epub } from "./make-epub.ts";
import { inspect, rows, save, savedBook, tempFolder } from "./run.ts";

const [SPACE, ENTER, DOWN, ESCAPE, CTRL_C, CTRL_D] = [" ", "\r", "\x1b[B", "\x1b", "\x03", "\x04"];
const alice = {
  pages: { "1.xhtml": "<p>Copyright</p>", "2.xhtml": "<p>Alice sat.</p>", "3.xhtml": "<p>She slept.</p>", "4.xhtml": '<img src="a.png"/>' },
  contents: ["Copyright", "One", "Two", "Plates"].map((title, i) => `<li><a href="${i + 1}.xhtml">${title}</a></li>`).join(""),
};
const choiceFile = async (data: string) => join(data, "books", (await readdir(join(data, "books")))[0]!, "choice.json");

test("proposes, lets the person change it, and remembers", async () => {
  const data = await tempFolder();
  const before = await inspect(alice, { data });
  assert.deepEqual(rows(before), ["[ ] 1 Copyright", "[x] 2 One", "[x] 2 Two", "[ ] 0 Plates"]);
  assert.match(before.out, /This is a proposal/);
  const book = await savedBook(data);

  // Marks Copyright, unmarks One.
  const chosen = await inspect(alice, { data, keys: [SPACE, DOWN, SPACE, ENTER] });
  assert.equal(chosen.code, 0);
  assert.match(chosen.out, /Saved\. 2 of 4 sections, 3 words/);
  assert.deepEqual(await savedBook(data), book);

  const after = await inspect(alice, { data });
  assert.deepEqual(rows(after), ["[x] 1 Copyright", "[ ] 2 One", "[x] 2 Two", "[ ] 0 Plates"]);
  assert.match(after.out, /This is your saved choice/);

  // The saved choice is where the next change starts from.
  await inspect(alice, { data, keys: [DOWN, SPACE, ENTER] });
  assert.deepEqual(rows(await inspect(alice, { data })), ["[x] 1 Copyright", "[x] 2 One", "[x] 2 Two", "[ ] 0 Plates"]);
});

test("accepting the proposal saves it", async () => {
  const { data } = await inspect(alice, { keys: [ENTER] });
  assert.match((await inspect(alice, { data })).out, /This is your saved choice/);
});

test("cancelling changes nothing", async () => {
  const data = await tempFolder();
  await inspect(alice, { data, keys: [SPACE, ENTER] });
  const saved = await readFile(await choiceFile(data), "utf8");
  for (const key of [ESCAPE, CTRL_C, CTRL_D]) {
    const result = await inspect(alice, { data, keys: [DOWN, SPACE, key] });
    assert.equal(result.code, 130);
    assert.match(result.out, /Nothing changed\./);
    assert.ok(result.out.lastIndexOf("\x1b[?25h") > result.out.lastIndexOf("\x1b[?25l"), "the cursor is back");
    assert.equal(await readFile(await choiceFile(data), "utf8"), saved);
  }
});

test("needs at least one section", async () => {
  const result = await inspect(alice, { keys: [DOWN, SPACE, DOWN, SPACE, ENTER, ESCAPE] });
  assert.match(result.out, /Choose at least one section/);
  assert.equal(result.code, 130);
});

test("a repackaged copy keeps the choice, and says when part of it no longer fits", async () => {
  const data = await tempFolder();
  await inspect(alice, { data, keys: [SPACE, DOWN, SPACE, ENTER] });
  const split = { pages: { "a.xhtml": "<p>Copyright</p>", "b.xhtml": "<p>Alice</p>", "c.xhtml": "<p>sat.</p>", "d.xhtml": "<p>She slept.</p>" } };
  const kept = await inspect(split, { data });
  assert.deepEqual(rows(kept), ["[x] 1 Copyright", "[ ] 1 Alice", "[ ] 1 sat.", "[x] 2 She slept."]);
  assert.doesNotMatch(kept.out, /check/);

  const merged = await inspect({ pages: { "a.xhtml": "<p>Copyright</p>", "b.xhtml": "<p>Alice sat.</p><p>She slept.</p>" } }, { data });
  assert.deepEqual(rows(merged), ["[x] 1 Copyright", "[x] 4 Alice sat."]);
  assert.match(merged.out, /1 section is divided differently than when you chose/);
  assert.match(kept.out, /This is your saved choice\.$/m);
  assert.doesNotMatch(merged.out, /This is your saved choice\./);
  assert.match(merged.out, /This is your saved choice, with the proposal where it no longer fits\.$/m);
});

test("reports a saved choice that cannot be read instead of replacing it", async () => {
  const { data } = await inspect(alice, { keys: [ENTER] });
  const path = await choiceFile(data);
  for (const content of ["{ half", "null", '{"version":2,"sections":[]}']) {
    await writeFile(path, content);
    const result = await inspect(alice, { data, keys: [ENTER] });
    assert.equal(result.code, 1);
    assert.match(result.err, /The saved choice in .*choice\.json cannot be read\. Fix or delete that file\./);
    assert.equal(await readFile(path, "utf8"), content);
  }
});

test("shows every section with its words while choosing, and a short result", async () => {
  const { out } = await inspect(alice, { keys: [ENTER] });
  const text = stripVTControlCharacters(out);
  for (const row of [/◻ +1 {2}Copyright/, /◼ +2 {2}One/, /◼ +2 {2}Two/, /0 {2}Plates +1 image/]) assert.match(text, row);
  assert.doesNotMatch(text.slice(text.indexOf("Saved.")), /One|Two/);
});

test("a section with nothing to read cannot be chosen", async () => {
  const { data, out } = await inspect(alice, { keys: ["a", DOWN, DOWN, DOWN, SPACE, SPACE, ENTER] });
  assert.match(out, /Saved\. 3 of 4 sections/);
  assert.deepEqual(rows(await inspect(alice, { data })), ["[x] 1 Copyright", "[x] 2 One", "[x] 2 Two", "[ ] 0 Plates"]);
});

const [WRAP_OFF, WRAP_ON] = ["\x1b[?7l", "\x1b[?7h"];

test("a terminal does not wrap lines while choosing, and does again however it ends", async () => {
  for (const key of [ENTER, ESCAPE, CTRL_C, CTRL_D]) {
    const { out } = await inspect(alice, { keys: [DOWN, key] });
    assert.equal(out.split(WRAP_OFF).length, 2);
    assert.equal(out.split(WRAP_ON).length, 2);
    assert.ok(out.indexOf("Warnings") < out.indexOf(WRAP_OFF) && out.indexOf(WRAP_OFF) < out.indexOf("Which sections"));
    assert.ok(out.indexOf(WRAP_ON) > out.lastIndexOf("Two") && out.indexOf(WRAP_ON) < out.search(/Saved|Nothing changed/));
  }
  assert.doesNotMatch((await inspect(alice)).out, /\x1b/);
  assert.doesNotMatch((await inspect(alice, { redirected: "stdout" })).out, /\x1b/);
});

test("a terminal wraps lines and shows its cursor again when the program is stopped or fails while choosing", async () => {
  const path = await save(epub(alice));
  const program = `
    import { main } from ${JSON.stringify(new URL("../src/main.ts", import.meta.url).href)};
    Object.assign(process.stdin, { isTTY: true, setRawMode() {} });
    Object.assign(process.stdout, { isTTY: true, columns: 100, rows: 30 });
    process.stdin.on("keypress", (_, key) => { if (key.name === "x") throw new Error("boom"); });
    process.exitCode = await main(["inspect", ${JSON.stringify(path)}], process);`;
  for (const [end, code] of [["SIGTERM", 143], ["SIGHUP", 129], ["SIGINT", 130], ["x", 1]] as const) {
    const child = spawn(process.execPath, ["--input-type=module", "-e", program], { env: { AWEN_DATA_DIR: await tempFolder() } });
    let out = "";
    child.stdout.on("data", (chunk) => {
      const asked = out.includes("space to change");
      out += chunk;
      if (asked || !out.includes("space to change")) return;
      if (end === "x") child.stdin.write("x");
      else child.kill(end);
    });
    const [exit] = await once(child, "close");
    assert.equal(exit, code, end);
    assert.ok(out.includes(WRAP_OFF) && out.lastIndexOf(WRAP_ON) > out.lastIndexOf(WRAP_OFF), end);
    assert.ok(out.includes("\x1b[?25l") && out.lastIndexOf("\x1b[?25h") > out.lastIndexOf("\x1b[?25l"), `${end}: the cursor is back`);
  }
});

test("a row too long for a narrow terminal goes on in the next line, also when its vowel signs take a column", async () => {
  const hindi = "\u0915\u0940".repeat(10);
  const { out } = await inspect({ pages: { "1.xhtml": '<p>Alice sat.</p><img src="a.png"/><math><mi>x</mi></math>' }, contents: `<li><a href="1.xhtml">${hindi}</a></li>` }, { keys: [ESCAPE], columns: 40 });
  const shown = stripVTControlCharacters(out.slice(out.indexOf(WRAP_OFF), out.indexOf(WRAP_ON))).split("\n");
  const first = shown.findIndex((line) => line.includes(hindi));
  assert.ok(first > 0);
  // Each of these letters has one vowel sign that the terminal gives a column.
  assert.ok([...shown[first]!].length <= 40, shown[first]);
  assert.equal(shown.slice(first, first + 2).join(" ").replace(/\s+/g, " ").trim(), `\u276f \u25fc 2 ${hindi} 1 image, 1 formula`);
});

test("only asks when both ends are a terminal", async () => {
  for (const redirected of ["stdin", "stdout"] as const) {
    const result = await inspect(alice, { redirected });
    assert.equal(result.code, 0);
    assert.match(result.out, /This is a proposal/);
  }
});
