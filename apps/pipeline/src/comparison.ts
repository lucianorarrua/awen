/**
 * Compares a text with what a transcriber heard when it was said. A transcriber spells what it hears in its own way,
 * so a word only differs when it could not be that way of writing the same sounds.
 */

/** A run of words that do not match, as written and as heard. One side is empty when words were added or left out. */
export type Difference = { written: string; heard: string; /** How many words are wrong. */ words: number };

/** The most words that can stand for one, such as a long number said in words. */
const LONGEST = 8;

export function differences(text: string, heard: string): Difference[] {
  const [written, said] = [words(text), words(heard)];
  // The fewest wrong words that turn the first `i` written into the first `j` heard, and the step that got there.
  const best = Array.from({ length: written.length + 1 }, () => new Array<{ cost: number; a: number; b: number }>(said.length + 1));
  for (let i = 0; i <= written.length; i++) {
    for (let j = 0; j <= said.length; j++) {
      let found = { cost: i || j ? Infinity : 0, a: 0, b: 0 };
      const take = (a: number, b: number, price: number) => {
        const cost = best[i - a]![j - b]!.cost + price;
        if (cost < found.cost) found = { cost, a, b };
      };
      // One word can stand for several, on either side.
      for (let a = 1; a <= Math.min(i, LONGEST); a++) if (j && sounds(written.slice(i - a, i), said.slice(j - 1, j))) take(a, 1, 0);
      for (let b = 2; b <= Math.min(j, LONGEST); b++) if (i && sounds(written.slice(i - 1, i), said.slice(j - b, j))) take(1, b, 0);
      if (i && j) take(1, 1, 1);
      if (i) take(1, 0, 1);
      if (j) take(0, 1, 1);
      best[i]![j] = found;
    }
  }

  const result: Difference[] = [];
  let [a, b] = [[] as Word[], [] as Word[]];
  let count = 0;
  const close = () => {
    if (count) result.unshift({ written: shown(text, a), heard: shown(heard, b), words: count });
    [a, b, count] = [[], [], 0];
  };
  for (let i = written.length, j = said.length; i || j; ) {
    const step = best[i]![j]!;
    const price = step.cost - best[i - step.a]![j - step.b]!.cost;
    if (price) {
      a.unshift(...written.slice(i - step.a, i));
      b.unshift(...said.slice(j - step.b, j));
      count += price;
    } else close();
    i -= step.a;
    j -= step.b;
  }
  close();
  return result;
}

/** A word, or a number or symbol, and every way it may be said, each as letters with no spaces. */
type Word = { forms: string[]; name: boolean; /** A number or a symbol, which may take many words to say. */ long: boolean; from: number; to: number };

const shown = (text: string, run: Word[]): string => (run.length ? text.normalize("NFKC").slice(run[0]!.from, run.at(-1)!.to) : "");

/** Whether two runs of words can be the same sounds. */
function sounds(written: Word[], heard: Word[]): boolean {
  const [a, b] = [written.length, heard.length];
  // Only a number or a symbol takes more than a few words to say.
  if (Math.max(a, b) > 4 && !written.concat(heard).some((word) => word.long)) return false;
  const others = new Set(joined(heard).map(spelling));
  const forms = joined(written);
  if (forms.some((form) => others.has(spelling(form)))) return true;
  // A name, which a transcriber can only guess how to spell.
  if (a !== 1 || !written[0]!.name || b > 3) return false;
  const like = (run: Word[]) => joined(run).some((other) => forms.some((form) => resembles(form, other)));
  // When one of several heard words is the name by itself, the others were added.
  return like(heard) && (b === 1 || !heard.some((word) => like([word])));
}

/** Every way of saying a run of words. */
const joined = (run: Word[]): string[] => run.reduce((all, { forms }) => all.flatMap((start) => forms.map((form) => start + form)).slice(0, 64), [""]);

const TOKEN = /(?<!\d)\d{1,6}\/\d{1,6}(?!\d)|\d{1,2}:\d\d|(?<![\p{L}\p{N}])-(?=[$£€]?\d)|°[CF]\b|[$£€]\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s(?:thousand|million|billion|trillion)\b)?|\d+(?:,\d{3})*(?:\.\d+)?(?:'?s\b|st\b|nd\b|rd\b|th\b)?%?|\p{L}+(?:'\p{L}+)*|[=+×÷−%&°<>≤≥√#]/gu;
/** Words that start with a capital for other reasons than being a name. */
const COMMON = new Set("the a an and but or nor so yet if then than that this these those there here when where what which who whom whose why how he she it they we you i his her its their our your my him them us me is are was were be been am do does did have has had not no yes all some any each every one two for from with without into onto upon over under after before while since because though although of to in on at by as".split(" "));

function words(text: string): Word[] {
  const plain = text.normalize("NFKC");
  // Without accents and with one kind of apostrophe, at the same positions.
  const clean = plain
    .replace(/[’‘ʼ]/g, "'")
    .replace(/\p{L}/gu, (letter) => (letter.length === 1 ? letter.normalize("NFD")[0]! : letter))
    .replace(/\b([ei])\.\s?([ge])\./gi, (all, first: string, second: string) => (first + second).padEnd(all.length, " "));
  const found = [...clean.matchAll(TOKEN)];
  const capitalized = found.filter(([token]) => /^\p{Lu}/u.test(token)).length;
  // In a title every word has a capital, which then says nothing.
  const title = found.length > 2 && capitalized * 2 > found.length;
  const result = found.map(({ 0: token, index }, i): Word => {
    const lower = token.toLowerCase();
    const number = /\d/.test(token);
    const opens = i === 0 || /(?:["“:]|(?:^|\s)')\s*$/.test(clean.slice(0, index));
    const name = !opens && !title && /^\p{Lu}/u.test(token) && lower.length > 2 && !COMMON.has(lower);
    const beforeNumber = /^\.?\s*\d/.test(clean.slice(index + token.length));
    const forms = SYMBOLS[lower] ?? (number ? numberForms(lower) : lower === "no" && beforeNumber ? ["no", "number"] : [...wordForms(lower), ...romanForms(token)]);
    return { forms, name, long: number || lower in SYMBOLS, from: index, to: index + token.length };
  });
  // "One hundred and five" and "one hundred five" are the same number.
  return result.filter((word, i) => !(word.forms[0] === "and" && /^(hundred|thousand|million|billion)$/.test(result[i - 1]?.forms[0] ?? "") && isNumberWord(result[i + 1])));
}

const SYMBOLS: Record<string, string[]> = {
  "=": ["equals", "equal", "isequalto"],
  "+": ["plus"],
  "×": ["times", "multipliedby"],
  "÷": ["dividedby"],
  "−": ["minus"],
  "%": ["percent"],
  "&": ["and"],
  "°": ["degrees", "degree"],
  "<": ["lessthan", "islessthan"],
  ">": ["greaterthan", "isgreaterthan"],
  "≤": ["lessthanorequalto", "islessthanorequalto"],
  "≥": ["greaterthanorequalto", "isgreaterthanorequalto"],
  "#": ["number", "hash"],
  "-": ["minus", "negative"],
  "°c": ["degreescelsius", "degreescentigrade", "degreesc"],
  "°f": ["degreesfahrenheit", "degreesf"],
  "√": ["squarerootof", "thesquarerootof", "root"],
};

const ABBREVIATIONS: Record<string, string[]> = {
  mr: ["mister"],
  mrs: ["missus", "misses"],
  dr: ["doctor", "drive"],
  st: ["saint", "street"],
  mt: ["mount"],
  prof: ["professor"],
  jr: ["junior"],
  sr: ["senior"],
  vs: ["versus"],
  etc: ["etcetera"],
  eg: ["forexample"],
  ie: ["thatis"],
  fig: ["figure"],
  gonna: ["goingto"],
  wanna: ["wantto"],
  gotta: ["gotto"],
  km: ["kilometers", "kilometres", "kilometer"],
  cm: ["centimeters", "centimetres", "centimeter"],
  mm: ["millimeters", "millimetres", "millimeter"],
  kg: ["kilograms", "kilogram", "kilos"],
  mph: ["milesperhour"],
  ok: ["okay"],
};

function wordForms(word: string): string[] {
  const plain = word.replaceAll("'", "");
  const more = (ABBREVIATIONS[word] ?? []).slice();
  const [, stem, ending] = /^(.*?)(n't|'[a-z]+)$/.exec(word) ?? [];
  if (stem !== undefined) {
    if (ending === "n't") more.push(`${{ ca: "can", wo: "will", sha: "shall" }[stem] ?? stem}not`);
    const endings: Record<string, string[]> = { "'m": ["am"], "'re": ["are"], "'ve": ["have"], "'ll": ["will", "shall"], "'d": ["would", "had", "did"], "'s": ["is", "has"] };
    for (const full of endings[ending!] ?? []) more.push(stem + full);
    if (word === "let's") more.push("letus");
  }
  return [plain, ...more];
}

/** Words that sound the same and are spelled apart, which only the context tells. */
const HOMOPHONES = new Map(
  "red read|bred bread|led lead|to too two|for four fore|their there theyre|your youre|hear here|know no|knew new|one won|see sea|by buy bye|right write rite|would wood|whose whos|passed past|principal principle|weather whether|which witch|wear where ware|peace piece|plain plane|brake break|die dye|aloud allowed|threw through|some sum|cell sell|sight site cite|flour flower|mail male|pair pear pare|fair fare|role roll|sole soul|steal steel|tail tale|wait weight|weak week|ate eight|be bee|meet meat|son sun|whole hole|blue blew|not knot|our hour|i eye|foul fowl"
    .split("|")
    .flatMap((group) => group.split(" ").map((word) => [word, group.split(" ")[0]!] as const)),
);

const SPELLINGS: Record<string, string> = { grey: "gray", programme: "program", programmes: "programs", judgement: "judgment", judgements: "judgments" };

/** One spelling for those that British and American English write apart. */
function spelling(word: string): string {
  const same = HOMOPHONES.get(word) ?? word;
  const usual = SPELLINGS[same];
  if (usual) return usual;
  if (same.length < 5) return same;
  return same
    .replace(/our(?=s?$|ed$|ing$|ful|less|hood|ite)/, "or")
    .replace(/(?<=[bt])re(?=s?$)/, "er")
    .replace(/is(?=e[sd]?$|ing$|ation)/, "iz")
    .replace(/yse/, "yze")
    // "Travelled" and "traveled", but not "filled" and "filed".
    .replace(/(?<=..[aeo])ll(?=ed$|ing$|er$)/, "l")
    .replace(/ence(?=s?$)/, "ense");
}

/** Roughly how a name sounds, however it is spelled. */
const soundKey = (word: string): string =>
  word
    .replace(/ph/g, "f")
    .replace(/ck|q|c(?![eiyh])/g, "k")
    .replace(/w(?=r)|(?<=[aeiou])h|(?<=^k)(?=n)/g, "")
    .replace(/y/g, "i")
    .replace(/z/g, "s")
    .replace(/(.)\1/g, "$1");

/** Whether two spellings are close enough to be the same name: a letter in four apart, and none when it is short. */
function resembles(name: string, other: string): boolean {
  if (other.length < 3) return false;
  const [a, b] = [soundKey(name), soundKey(other)];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]! <= (a.length < 5 ? 0 : Math.floor(a.length / 4));
}

const digitByDigit = (digits: string): string => [...digits].map((digit) => ONES[Number(digit)]!).join("");

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "  twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const ORDINALS: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
const NUMBER_WORDS = new Set([...ONES, ...TENS.filter(Boolean)]);
const isNumberWord = (word: Word | undefined): boolean => !!word && NUMBER_WORDS.has(word.forms[0]!);

function cardinal(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? ONES[n % 10]! : "");
  for (const [size, name] of [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"], [100, "hundred"]] as const) {
    if (n >= size) return cardinal(Math.floor(n / size)) + name + (n % size ? cardinal(n % size) : "");
  }
  return "";
}

const ordinal = (words: string): string => {
  const last = Object.keys(ORDINALS).find((one) => words.endsWith(one));
  if (last) return words.slice(0, -last.length) + ORDINALS[last];
  return words.endsWith("y") ? `${words.slice(0, -1)}ieth` : `${words}th`;
};

/** A year, as in "eighteen sixty-five" or "nineteen oh five". */
function year(n: number): string[] {
  if (n < 1100 || n > 2099 || n % 1000 < 10) return [];
  const [high, low] = [cardinal(Math.floor(n / 100)), n % 100];
  if (!low) return [`${high}hundred`];
  return low < 10 ? [`${high}oh${ONES[low]}`, `${high}o${ONES[low]}`] : [high + cardinal(low)];
}

function fractionForms(top: number, bottom: number): string[] {
  const names = bottom === 2 ? [top === 1 ? "half" : "halves"] : [ordinal(cardinal(bottom)), ...(bottom === 4 ? ["quarter"] : [])].map((name) => (top === 1 ? name : `${name}s`));
  const [over, under] = [cardinal(top), cardinal(bottom)];
  const forms = [...names.map((name) => over + name), ...["", "over", "dividedby", "outof"].map((between) => over + between + under)];
  return top === 1 ? [...forms, ...names.map((name) => `a${name}`)] : forms;
}

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50 };

/** A number in Roman capitals, as after a chapter or a king. One letter alone is taken as a letter. */
function romanForms(token: string): string[] {
  if (!/^(?=[IVXL]{2})(XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(token)) return [];
  const values = [...token].map((letter) => ROMAN[letter]!);
  const n = values.reduce((sum, value, i) => sum + (value < (values[i + 1] ?? 0) ? -value : value), 0);
  return [cardinal(n), ordinal(cardinal(n)), `the${ordinal(cardinal(n))}`];
}

function timeForms(hour: number, minute: number): string[] {
  const [h, m] = [cardinal(hour) || "zero", cardinal(minute)];
  if (!minute) return [h, `${h}oclock`, `${h}hundred`];
  return minute < 10 ? [`${h}oh${m}`, `${h}o${m}`] : [h + m];
}

function numberForms(token: string): string[] {
  const [, hour, minute] = /^(\d+):(\d+)$/.exec(token) ?? [];
  if (hour) return timeForms(Number(hour), Number(minute));
  const [amount, scale] = token.split(/\s(?=[a-z])/) as [string, string?];
  const [, top, bottom] = /^(\d+)\/(\d+)$/.exec(token) ?? [];
  if (top) return fractionForms(Number(top), Number(bottom));
  const [, currency, digits, decimals, suffix = "", percent] = /^([$£€])?\s?([\d,]+)(?:\.(\d+))?('?s|st|nd|rd|th)?(%)?$/.exec(amount)!;
  const plain = digits!.replaceAll(",", "");
  const n = Number(plain);
  const spelled = digitByDigit(plain);
  let forms = plain.length > 15 || (plain.length > 1 && plain.startsWith("0")) ? [spelled] : [cardinal(n), ...year(n)];
  if (/^\d{3,}$/.test(digits!)) forms.push(spelled);
  forms.push(...forms.filter((form) => /^one(hundred|thousand|million)/.test(form)).map((form) => `a${form.slice(3)}`));
  const whole = forms[0]!;
  if (decimals !== undefined) forms = forms.map((form) => `${form}point${digitByDigit(decimals)}`);
  if (suffix.endsWith("s")) forms = forms.map((form) => (form.endsWith("y") ? `${form.slice(0, -1)}ies` : `${form}${form.endsWith("x") ? "es" : "s"}`));
  else if (suffix) forms = forms.map(ordinal);
  // "May 4" is said "May fourth".
  else if (n >= 1 && n <= 31 && !currency && !percent && decimals === undefined) forms.push(ordinal(cardinal(n)));
  if (currency) {
    const name = { $: "dollar", "£": "pound", "€": "euro" }[currency]!;
    const unit = `${name}${n === 1 && !scale && !decimals ? "" : "s"}`;
    forms = forms.map((form) => `${form}${scale ?? ""}${unit}`);
    if (decimals?.length === 2 && !scale) {
      const cents = cardinal(Number(decimals));
      const small = currency === "£" ? "pence" : "cents";
      forms.push(`${whole}${unit}${cents}${small}`, `${whole}${unit}and${cents}${small}`, `${whole}${unit}${cents}`, `${whole}${cents}`);
    }
  }
  if (percent) forms = forms.map((form) => `${form}percent`);
  return forms;
}
