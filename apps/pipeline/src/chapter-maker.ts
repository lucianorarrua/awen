import { alignedNarration, type AlignedChapter } from "./alignment.ts";
import { countWords, type Section } from "./book.ts";
import { chapterKeys, findingsOf, narrateChapter, type SpokenForms } from "./chapter.ts";
import type { Terminal } from "./choose.ts";
import { USUAL, type stopwatch, type Work } from "./estimate.ts";
import { FIRST_SEED, narrationWith, passageKey, type ReadBy, type Told } from "./narration.ts";
import type { Aligner, Encode, FinishedChapter, NarrationModel, Progress, Transcriber } from "./ports.ts";
import { estimator } from "./progress-line.ts";

type Tools = { model: NarrationModel; transcriber: Transcriber; aligner: Aligner; encode: Encode; progress: Progress; watch: Awaited<ReturnType<typeof stopwatch>> };

/**
 * Makes finished chapters of one Book, read in one way, and finds those that were made before.
 * @param names the words that the Book uses as names
 */
export function chapterMaker({ model, transcriber, aligner, encode, progress, watch }: Tools, reading: ReadBy, { names, spoken }: { names: ReadonlySet<string>; spoken: SpokenForms }, stdout: Terminal["stdout"]) {
  const { fingerprint, voice, decoder } = reading;
  const keysFor = (by: Pick<ReadBy, "voice" | "decoder">) => chapterKeys({ ...by, model, transcriber, aligner, names });
  const keyOf = keysFor({ voice, decoder });
  const narrating: Work = { by: `${model.id} ${decoder} ${transcriber.id}`, usual: USUAL.narrating[decoder] };
  const aligning: Work = { by: aligner.id, usual: USUAL.aligning };
  /** How long this run spent on it, also in chapters that failed later, in milliseconds. */
  const took = { aligning: 0, checking: 0 };
  let line = estimator([], stdout);

  /** Read as this one is made for, unless it says another way. */
  const saved = (chapter: Section, by?: Pick<ReadBy, "voice" | "decoder">): Promise<FinishedChapter | undefined> => progress.loadChapter(fingerprint, (by ? keysFor(by) : keyOf)(chapter, spoken));
  /** What the voice says of some chapters, sentence by sentence. */
  const saidIn = (chapters: Section[]) => chapters.flatMap(({ blocks }) => blocks.flat()).map((sentence) => ({ text: spoken.get(sentence.at)?.text ?? sentence.text }));
  const closeSpeech = () => {
    model.close();
    transcriber.close();
    line.modelClosed();
  };

  return {
    took,
    saved,
    /**
     * Says which chapters `make` will be asked for, and returns how many words of them have to be said, and all the work they
     * need. Of those that were finished before, that is only the words of what the aligner could not work with.
     */
    async expect(chapters: Section[], finished: ReadonlyMap<Section, FinishedChapter>): Promise<{ toSay: number; work: [Work, words: number][] }> {
      const sentences = saidIn(chapters);
      line = estimator(sentences, stdout);
      let toSay = 0;
      for (const { text } of sentences) {
        // Having been said once says that most of its work is done, without opening the audio of a whole Book.
        const first = passageKey(model.id, text, { voice, decoder, seed: FIRST_SEED });
        if (!(await progress.hasPassage(fingerprint, first))) toSay += countWords(text);
      }
      const toPlace = chapters.reduce((sum, chapter) => sum + (finished.get(chapter)?.findings.unaligned.reduce((words, text) => words + countWords(text), 0) ?? saidIn([chapter]).reduce((words, { text }) => words + countWords(text), 0)), 0);
      return { toSay, work: [[narrating, toSay], [aligning, toPlace]] };
    },
    /** Passages that were already said are not said again. After it rejects, the next chapter starts the models again. */
    async make(chapter: Section): Promise<FinishedChapter> {
      const told: Told[] = [];
      let aligned: AlignedChapter | undefined;
      const said = narrationWith(model, progress, reading, {
        transcriber,
        names,
        onPassage(passage) {
          line.passage(passage);
          told.push(passage);
          took.checking += passage.checkMs;
        },
      });
      const narration = alignedNarration(said, aligner, progress, fingerprint, {
        // Both start again by themselves for the next chapter. All three at once may not fit in memory.
        beforeAligning: closeSpeech,
        onProgress(done, of) {
          if (stdout.isTTY) stdout.write(`\r\x1b[K  words of ${done} of ${of} passages placed`);
          else if (!done) stdout.write(`  Placing the words of ${of} ${of === 1 ? "passage" : "passages"}.\n`);
        },
        onChapter(found) {
          aligned = found;
          took.aligning += found.sought.ms;
        },
      });
      try {
        const narrated = await narrateChapter(chapter, narration, encode, spoken);
        await progress.saveChapter(fingerprint, keyOf(chapter, spoken), { ...narrated, findings: findingsOf(narrated, told, aligned!) });
      } catch (error) {
        line.skip(saidIn([chapter]).slice(told.length));
        // A server that stopped is only started again once it is closed.
        closeSpeech();
        throw error;
      } finally {
        line.clear();
      }
      // One that was only listened to, or said again, would make saying look faster than it is.
      const fresh = told.filter(({ whole }) => whole);
      await watch.took(narrating, { ms: fresh.reduce((sum, { ms }) => sum + ms!, 0), words: fresh.reduce((sum, { text }) => sum + countWords(text), 0) });
      await watch.took(aligning, aligned!.sought);
      // Read back, so that the audio of a whole Book does not stay in memory.
      const finished = await saved(chapter);
      if (!finished) throw new Error("a chapter that was just saved is not there");
      return finished;
    },
    /** Safe to call more than once. */
    close(): void {
      closeSpeech();
      aligner.close();
    },
  };
}
