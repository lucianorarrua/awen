import { isCancel, select, text } from "@clack/prompts";
import type { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { toBook, type Section } from "./book.ts";
import { asRanges, type Chapters } from "./chapter-numbers.ts";
import { CANCELLED, untilClosed, type Terminal } from "./choose.ts";
import { cleaningUp } from "./cleanup.ts";
import { saveFile } from "./files.ts";
import { formulaPage, heardAs, type Reviewed, type ReviewedChapter } from "./formula-page.ts";
import { aroundIn, checkedReading, readingsOf, type Proposals, type ShownFormula } from "./formula-readings.ts";
import { formulaFinder, sayingFor, type FoundFormula } from "./formulas.ts";
import { unlessUnusable } from "./illustrations.ts";
import { chaptersAsked, chosenBefore, commandToReview, languageOf } from "./chapters.ts";
import { printable } from "./listing.ts";
import { usage } from "./report.ts";
import { Refusal, UnpreparedImage, type BookReader, type FlattenImage, type FormulaDecision, type FormulaDecisions, type FormulaReader, type Image, type Progress } from "./ports.ts";
import { NOTICE } from "./spoken-form.ts";

export type FormulasOptions = { chapters: Chapters | undefined; language: string | undefined };

type Tools = { reader: BookReader; progress: Progress; formulaReader: FormulaReader; flatten: FlattenImage; /** Where the page of a Book goes. */ pageOf(fingerprint: string): string };

/**
 * Proposes how the formulas of some chapters are read, and lets the person check and change each one. Only what they accept is
 * ever read aloud. Without a terminal it leaves the proposals in a page, and accepts nothing.
 */
export async function reviewFormulas(path: string, options: FormulasOptions, { reader, progress, formulaReader, flatten, pageOf }: Tools, terminal: Terminal & { stderr: Writable }): Promise<number> {
  const { stdin, stdout, stderr } = terminal;
  const content = await reader.read(path);
  const book = toBook(content);
  const narrated = await chosenBefore(book, progress, path);
  // Before anything is sent.
  const language = languageOf(content, options.language);
  if (!/^en(-|$)/i.test(language)) throw new Refusal(`awen can only read the formulas of books in English for now, and this one is in ${language}.`);
  const numbers = await chaptersAsked(book, narrated, options.chapters, { question: "The formulas of which chapters?", enter: "see them", command: "see the formulas of" }, terminal);
  if (numbers === "cancelled") {
    stdout.write("Nothing changed.\n");
    return CANCELLED;
  }
  if (numbers === "listed") return 0;

  const decisions = await progress.loadFormulas(book.fingerprint);
  const readings = readingsOf({ fingerprint: book.fingerprint, title: book.title, reader: formulaReader, progress });
  const finder = formulaFinder(content.image);
  const inText: { number: number; chapter: Section; formulas: FoundFormula[] }[] = [];
  const pending = new Set<string>();
  for (const number of numbers) {
    const chapter = narrated[number - 1]!;
    const formulas = await finder.formulasIn(chapter);
    inText.push({ number, chapter, formulas });
    for (const formula of formulas) if (!decisions[formula.key] && !pending.has(formula.key) && !(await readings.load(formula))) pending.add(formula.key);
  }
  // Before looking at any image, which takes longer.
  if (pending.size) await cleaningUp(() => formulaReader.close(), () => formulaReader.check());

  const found = await withImages(inText, pending, { flatten, stdout });
  if (!found.length) {
    stdout.write(`${numbers.length === 1 ? "This chapter has" : "These chapters have"} no formulas.\n`);
    return 0;
  }
  const page = pageOf(book.fingerprint);
  const chaptersWith = (decisions: FormulaDecisions) => found.map(({ number, chapter, formulas }) => reviewed(number, chapter, formulas, decisions, readings.proposals));
  const savePage = async (decisions: FormulaDecisions) => saveFile(page, formulaPage(book.title, chaptersWith(decisions)));
  // Also before asking, so that a place where it cannot be written does not waste what was answered.
  await savePage(decisions);
  const failure = await ask(found, pending, { readings, formulaReader, stdout });
  await savePage(decisions);
  if (failure) stderr.write(`${explained(failure.error)}\n`);
  stdout.write(`See each formula beside its reading in this page:\n  ${printable(pathToFileURL(page).href)}\n`);

  if (!stdin.isTTY || !stdout.isTTY) {
    const waiting = chaptersWith(decisions).filter((chapter) => chapter.formulas.some(({ accepted }) => !accepted));
    stdout.write(
      waiting.length
        ? `\nNothing was accepted. Change or accept them in a terminal, with:\n  ${printable(commandToReview(path, waiting.map(({ number }) => number), narrated.length, options.language))}\n`
        : "\nAll of them were accepted already. Run this in a terminal to change any.\n",
    );
    return failure ? 1 : 0;
  }
  // After a failure, those that were answered whole can still be checked.
  const ready = failure ? found.filter(({ formulas }) => formulas.every(({ key }) => decisions[key] || readings.proposals.has(key))) : found;
  if (!ready.length) return 1;

  const decide = async (made: FormulaDecisions, { onlyNew = false } = {}) => {
    // Read again, so that what another command decided meanwhile is not lost.
    const latest = await progress.loadFormulas(book.fingerprint);
    await progress.saveFormulas(book.fingerprint, onlyNew ? { ...made, ...latest } : { ...latest, ...made });
  };
  let accepted = true;
  for (const { number, chapter, formulas } of ready) {
    const now = async () => reviewed(number, chapter, formulas, await progress.loadFormulas(book.fingerprint), readings.proposals);
    accepted = await reviewChapter(now, decide, terminal);
    if (!accepted) break;
  }
  await savePage(await progress.loadFormulas(book.fingerprint));
  if (!accepted) {
    stdout.write("The chapters that you did not accept still wait. What you accepted or changed is kept.\n");
    return CANCELLED;
  }
  stdout.write(`Accepted the formulas of ${ready.length === 1 ? "chapter" : "chapters"} ${asRanges(ready.map(({ number }) => number))}. They are read the next time that awen generate makes ${ready.length === 1 ? "it" : "them"}.\n`);
  return failure ? 1 : 0;
}

/** How many images are prepared at once. */
const AT_ONCE = 4;

/** The chapters with formulas that can be seen, and each image as it will be sent. Those that are not pending were seen before, when they were asked for, and take long to prepare. */
async function withImages(chapters: { number: number; chapter: Section; formulas: FoundFormula[] }[], pending: ReadonlySet<string>, { flatten, stdout }: { flatten: FlattenImage; stdout: Terminal["stdout"] }) {
  const images = new Map(chapters.flatMap(({ formulas }) => formulas.flatMap(({ key, image }): [string, Image][] => (image && pending.has(key) ? [[key, image]] : []))));
  const flattened = new Map<string, Image | undefined>();
  const left = [...images];
  try {
    while (left.length) {
      if (stdout.isTTY) stdout.write(`\r\x1b[K  ${flattened.size} of ${images.size} images prepared`);
      await Promise.all(left.splice(0, AT_ONCE).map(async ([key, image]) => flattened.set(key, await flatten(image).catch(notPrepared))));
    }
  } finally {
    if (images.size) clearLine(stdout);
  }
  // One that is blank or damaged is not shown, so it is not read.
  const isSeen = ({ key }: FoundFormula) => !images.has(key) || flattened.get(key) !== undefined;
  return chapters
    .map(({ number, chapter, formulas }) => ({
      number,
      chapter,
      formulas: formulas.filter(isSeen).map((formula): ShownFormula => {
        const flat = flattened.get(formula.key);
        return { ...formula, ...(flat && { flat }) };
      }),
    }))
    .filter(({ formulas }) => formulas.length);
}

function clearLine(stdout: Terminal["stdout"]): void {
  if (stdout.isTTY) stdout.write("\r\x1b[K");
}

function notPrepared(error: unknown): undefined {
  if (error instanceof UnpreparedImage) throw new Refusal(`An image of a formula cannot be prepared: ${error.message}.`);
  return unlessUnusable(error);
}

/** What ended the asking. Something that nobody expected goes on as it is. */
function explained(error: unknown): string {
  if (error instanceof Refusal) return printable(error.message);
  throw error;
}

/** Asks for the formulas that have no proposal. What made it stop, if anything, leaves what was answered before. */
async function ask(found: { chapter: Section; formulas: ShownFormula[] }[], pending: ReadonlySet<string>, { readings, formulaReader, stdout }: { readings: ReturnType<typeof readingsOf>; formulaReader: FormulaReader; stdout: Terminal["stdout"] }): Promise<{ error: unknown } | undefined> {
  const asked = new Set<string>();
  const toAsk = found.map(({ chapter, formulas }) => ({
    chapter,
    formulas: formulas.filter(({ key }) => pending.has(key) && !asked.has(key) && asked.add(key)),
  })).filter(({ formulas }) => formulas.length);
  if (!toAsk.length) return undefined;
  const images = toAsk.flatMap(({ formulas }) => formulas.filter(({ flat }) => flat)).length;
  stdout.write(`${formulaReader.notice}\nAsking how to read ${asked.size} ${asked.size === 1 ? "formula" : "formulas"}, ${images} of them as ${images === 1 ? "an image" : "images"}.\n`);
  let failure: { error: unknown } | undefined;
  await cleaningUp(
    () => {
      formulaReader.close();
      clearLine(stdout);
    },
    async () => {
      for (const { chapter, formulas } of toAsk) {
        await readings.ask(chapter, formulas, (done) => {
          if (stdout.isTTY) stdout.write(`\r\x1b[K  ${done} of ${asked.size} formulas answered`);
        });
      }
    },
  ).catch((error: unknown) => (failure = { error }));
  const { requests, tokens } = readings.used();
  stdout.write(`Made ${usage(requests, tokens)}.\n`);
  const answers = [...asked].map((key) => readings.proposals.get(key));
  const without = answers.filter((answer) => answer && answer.isFormula === undefined).length;
  if (without) stdout.write(`${without} ${without === 1 ? "formula" : "formulas"} got no reading that can be used.\n`);
  const left = answers.filter((answer) => !answer).length;
  if (left) stdout.write(`${left} ${left === 1 ? "formula is" : "formulas are"} still to be asked for.\n`);
  return failure;
}

/** The formulas of a chapter, in the order they are seen, with those that have no reading first. */
function reviewed(number: number, chapter: Section, formulas: ShownFormula[], decisions: FormulaDecisions, proposals: Proposals): ReviewedChapter {
  const around = aroundIn(chapter);
  const all = formulas.map((formula, i): Reviewed => {
    const decided = decisions[formula.key];
    const proposed = proposals.get(formula.key);
    return { number: i + 1, formula, ...around(formula), decision: decided ?? decisionFrom(proposed), accepted: decided !== undefined, asked: decided !== undefined || proposed !== undefined };
  });
  const lacks = ({ decision, accepted }: Reviewed) => !accepted && !decision.reading && decision.say !== "nothing";
  return { number, title: chapter.title, formulas: [...all.filter(lacks), ...all.filter((one) => !lacks(one))] };
}

function decisionFrom(proposed: ReturnType<Proposals["get"]>): FormulaDecision {
  if (proposed?.isFormula === undefined) return { reading: "", say: "notice" };
  return proposed.isFormula ? { reading: proposed.reading, say: sayingFor(proposed.reading) } : { reading: "", say: "nothing" };
}

type Decide = (made: FormulaDecisions, options?: { onlyNew?: boolean }) => Promise<void>;

/** Shows a chapter until the person accepts it. False when they leave. What they change is kept at once. */
async function reviewChapter(load: () => Promise<ReviewedChapter>, decide: Decide, terminal: Terminal): Promise<boolean> {
  const { stdout } = terminal;
  let { number, title, formulas } = await load();
  stdout.write(`\nChapter ${number}  ${printable(title)}\n`);
  for (const one of formulas) stdout.write(`${rowOf(one)}\n`);
  while (true) {
    const answer = await asking(terminal, (common) =>
      text({
        ...common,
        message: `Type the number of one to change it, or press Enter to accept ${formulas.length === 1 ? "it" : `all ${formulas.length}`}. Escape to leave.`,
        validate: (value) => (!value?.trim() || formulas.some((one) => `${one.number}` === value.trim()) ? undefined : `There is no formula ${printable(value.trim())} in this chapter.`),
      }),
    );
    if (answer === undefined) return false;
    const chosen = formulas.find((one) => `${one.number}` === answer.trim());
    if (!chosen) {
      // Those that were decided stay as they are.
      await decide(Object.fromEntries(formulas.filter(({ accepted }) => !accepted).map(({ formula, decision }) => [formula.key, decision])), { onlyNew: true });
      return true;
    }
    const decision = await changed(chosen, terminal);
    if (!decision) continue;
    await decide({ [chosen.formula.key]: decision });
    ({ formulas } = await load());
    stdout.write(`${rowOf(formulas.find((one) => one.number === chosen.number)!)}\n`);
  }
}

const rowOf = ({ number, formula, decision, accepted }: Reviewed): string =>
  `${`${number}`.padStart(4)}  ${formula.line ? `${printable(formula.line.text)}: ` : ""}${printable(heardAs(decision))}${accepted ? " (accepted)" : ""}`;

/** What the person wants for a formula instead. Undefined when they leave it as it is. */
async function changed({ number, decision: { reading } }: Reviewed, terminal: Terminal): Promise<FormulaDecision | undefined> {
  const say = await asking(terminal, (common) =>
    select<FormulaDecision["say"] | "write">({
      ...common,
      message: `What should be heard for formula ${number}? Arrows to choose, Enter to save, Escape to go back.`,
      options: [
        ...(reading ? [{ value: "reading" as const, label: `“${printable(reading)}”` }] : []),
        { value: "write", label: "Write how it is read" },
        { value: "notice", label: `“${NOTICE}”` },
        { value: "nothing", label: "Nothing: it is not a formula" },
      ],
    }),
  );
  if (say === undefined) return undefined;
  if (say !== "write") return { reading, say };
  const written = await asking(terminal, (common) =>
    text({
      ...common,
      message: "Write it in words, as it is said. Only letters, commas, apostrophes and hyphens.",
      initialValue: reading,
      validate: (value) => (checkedReading(value ?? "") ? undefined : "Use only words, with no digits or symbols, and up to 60 of them."),
    }),
  );
  const checked = written === undefined ? undefined : checkedReading(written);
  // It was written to be heard, however long it is.
  return checked ? { reading: checked, say: "reading" } : undefined;
}

/** Undefined when the person leaves it. */
async function asking<Value>({ stdin, stdout }: Terminal, prompt: (common: { input: Terminal["stdin"]; output: Terminal["stdout"]; signal: AbortSignal }) => Promise<Value>): Promise<Exclude<Value, symbol> | undefined> {
  const cancel = new AbortController();
  const answer = await untilClosed(stdin, cancel, () => prompt({ input: stdin, output: stdout, signal: cancel.signal }));
  return isCancel(answer) ? undefined : (answer as Exclude<Value, symbol>);
}
