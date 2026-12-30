import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { inspect, rows, savedBook, tempFolder } from "./run.ts";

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

test("only asks when both ends are a terminal", async () => {
  for (const redirected of ["stdin", "stdout"] as const) {
    const result = await inspect(alice, { redirected });
    assert.equal(result.code, 0);
    assert.match(result.out, /This is a proposal/);
  }
});
