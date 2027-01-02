import type { Range } from "./ports.ts";

/** The words of an English text, with the ways in which each may be said and spelled. */

/** A word, a number or a symbol. */
export type SpokenWord = {
  /** Every way of saying it, each as letters with no spaces. */
  forms: string[];
  /** The same, with one spelling for what sounds the same. */
  sounds: Set<string>;
  /** The spellings of a name. Empty when it is not one. */
  name: Name[];
  /** A number or a symbol, which may take many words to say. */
  long: boolean;
  /** It may also be left unsaid. */
  optional: boolean;
  /** It is part of the reading of a formula. */
  reading?: true;
  /** A hyphen joins it to the word before. */
  joined?: true;
  /** What it is instead when a transcriber wrote a formula with it, and that is what was read. A sign is then never silent. */
  formula?: Pick<SpokenWord, "forms" | "sounds">;
  /** A sign that touches only what follows it, such as the one of "-x". */
  leads?: true;
  from: number;
  to: number;
};
type Name = { stem: string; /** What a possessive or a contraction adds, which has to be heard. */ ending: string };

type Token = { text: string; lower: string; capital: boolean; /** First in the sentence or in a quotation. */ opens: boolean; from: number; to: number };

const TOKEN =
  /(?<!\d)(?:\d[\d,]{0,11}[ -])?\d{1,6}\/\d{1,6}(?!\d)|\d{1,2}:\d\d|(?<![\p{L}\p{N}])-(?=[$£€]?\.?\d)|(?<=\d(?:%|'?s|st|nd|rd|th)?)[-‐‒–](?=[$£€]?\d)|°[CF]\b|[$£€]\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s(?:thousand|million|billion|trillion)\b)?|(?:\d+(?:,\d{3})*(?:\.\d+)?|(?<![\p{L}\p{N}.])\.\d+)(?:'?s\b|st\b|nd\b|rd\b|th\b)?%?|\p{L}+(?:'\p{L}+)*|&c\b|[=+×÷−%&°<>≤≥√#]/gu;

/** The same, with the signs that a formula is written with. A small power is one word, and so is a minus between two terms, one of them a single letter or a number when nothing separates them. One before a number alone is a sign in any text. After another sign, a bracket or a comma, or at the start, it belongs to what follows. */
const TERMS = String.raw`(?:(?<=[\p{N})\]]|(?<!\p{L})\p{L})[-‐‒–](?=\s?[\p{L}\p{N}(])|(?<=\p{L})[-‐‒–](?=[\p{N}(]|\p{L}(?!\p{L}))|(?<=[\p{L}\p{N})\]])\s[-‐‒–](?=\s[\p{L}\p{N}(]|[\p{L}(])|(?<=\^\(?)[-‐‒–](?=\p{L})|(?<=^\s*|[=+×÷−<>≤≥±≈≠/*·⋅∗(\[{,;:]\s?)[-‐‒–](?=\s?[\p{L}\p{N}(]))`;
const FORMULA_TOKEN = new RegExp(String.raw`\^[23](?![\d\p{L}])|[/^∞±≈≠*·⋅∗]|${TERMS}|${TOKEN.source}`, "gu");
/** Raised digits, letters and signs, which become a "^" and what they are. */
const RAISED = /[²³¹⁰ⁱ⁴-⁹⁺⁻ⁿᵃ-ᵏᵐᵒᵖᵗᵘᵛʰʲʳˡˢʷˣʸᶻ]+/gu;

/** Words that start with a capital for other reasons than being a name. */
const COMMON = new Set("the a an and but or nor so yet if then than that this these those there here when where what which who whom whose why how he she it they we you i his her its their our your my him them us me is are was were be been am do does did have has had not no yes all some any each every one two for from with without into onto upon over under after before while since because though although of to in on at by as".split(" "));
/** Words that a title may have without a capital. */
const MINOR = new Set("a an the and but or nor for from with into onto upon over under of to in on at by as".split(" "));
/** They have a capital anywhere, so they do not tell a title from a sentence with names. */
const HONORIFICS = new Set("mr mrs ms dr prof st jr sr capt col gen rev mister missus miss doctor professor saint captain colonel general reverend sir lady lord".split(" "));

/** What is looked up with words of a text goes in a map: an object also has "constructor" and other names of its own. */
function tableOf<Value>(entries: Record<string, Value>): ReadonlyMap<string, Value> {
  return new Map(Object.entries(entries));
}

/** Letters that are not another one with an accent. The first list keeps the length of a text. */
const LETTERS: Record<string, string> = { ø: "o", Ø: "O", ł: "l", Ł: "L", đ: "d", Đ: "D" };
const JOINED_LETTERS: Record<string, string> = { œ: "oe", æ: "ae", ß: "ss" };

/**
 * The pieces of a text that are said. It is prose when a word that a title would write with a capital has none, and a
 * title when it is not and has more than two words, so that a name alone is not one.
 */
function tokensOf(text: string, formulas = false): { plain: string; clean: string; tokens: Token[]; prose: boolean; title: boolean } {
  const plain = composed(formulas ? text.replace(RAISED, (raised) => `^${raised}`) : text);
  // Without accents and with one kind of apostrophe, fraction bar and minus sign, at the same positions.
  const clean = plain
    .replace(/[’‘ʼ]/g, "'")
    .replaceAll("⁄", "/")
    .replace(/(?<![\p{L}\p{N}])−(?=[$£€]?\.?\d)/gu, "-")
    .replace(/\p{L}/gu, (letter) => LETTERS[letter] ?? (letter.length === 1 ? letter.normalize("NFD")[0]! : letter))
    .replace(/\b([ei])\.\s?([ge])\./gi, (all, first: string, second: string) => (first + second).padEnd(all.length, " "));
  const tokens = Array.from(clean.matchAll(formulas ? FORMULA_TOKEN : TOKEN), ({ 0: token, index }, i): Token => {
    const lower = token.toLowerCase().replace(/[œæß]/g, (letter) => JOINED_LETTERS[letter]!);
    return { text: token, lower, capital: /^\p{Lu}/u.test(token), opens: i === 0 || opensQuotation(clean, index), from: index, to: index + token.length };
  });
  const prose = tokens.some(({ text, capital, lower }) => /^\p{L}/u.test(text) && !capital && !MINOR.has(lower));
  return { plain, clean, tokens, prose, title: !prose && tokens.filter(({ lower }) => !HONORIFICS.has(lower)).length > 2 };
}

/** One way of encoding every character. "1½" would become "11/2". */
const composed = (text: string): string => text.replace(/(?<=\d)(?=[¼-¾⅐-⅞])/gu, " ").normalize("NFKC");

/** Whether a word is written with a capital only when it is a name, or in a place that asks for one. */
const isUncommon = ({ text, lower }: Token): boolean => /^\p{L}/u.test(text) && !COMMON.has(lower.split("'")[0]!);

function opensQuotation(text: string, at: number): boolean {
  let before = at - 1;
  while (/\s/.test(text[before] ?? "")) before--;
  return /["“:]/.test(text[before] ?? "") || (text[before] === "'" && /^\s?$/.test(text[before - 1] ?? ""));
}

const withoutPossessive = (word: string): string => word.replace(/'s$/, "");

/**
 * The words that a Book uses as names: with a capital in the middle of a sentence, and never without it there. Titles
 * and text in capitals say nothing. With them, a name can be told from any other word that opens a sentence.
 */
export function namesIn(sentences: Iterable<string>): Set<string> {
  const [names, others] = [new Set<string>(), new Set<string>()];
  for (const sentence of sentences) {
    const { tokens, prose } = tokensOf(sentence);
    for (const { text, lower, capital } of tokens.filter((token) => !token.opens && isUncommon(token))) {
      if (!capital) others.add(withoutPossessive(lower));
      else if (prose && lower.length > 2 && !/^\p{Lu}+$/u.test(text)) names.add(withoutPossessive(lower));
    }
  }
  return names.difference(others);
}

/** Words that come before a number in Roman capitals. */
const NUMBERED = new Set("war part chapter book act scene volume vol section phase type appendix figure table level stage unit lesson".split(" "));
const MONTH = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)$/;
const BEFORE_ONE = new Set("a an the this that each every another some my his your their our its two three four five".split(" "));
const SCALES = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"], [100, "hundred"]] as const;
const SCALE_NAMES = new Set<string>(SCALES.map(([, name]) => name));

/**
 * @param names what `namesIn` found in the Book
 * @param transcribed a transcriber wrote it, which leaves out what it takes for granted
 * @param readings where it has the reading of a formula, in characters (code points)
 * @param formulas whether a transcriber may have written what it heard as a formula
 */
export function wordsOf(
  text: string,
  { names, transcribed = false, readings = [], formulas = false }: { names?: ReadonlySet<string> | undefined; transcribed?: boolean; readings?: Range[]; formulas?: boolean },
): { words: SpokenWord[]; shown(from: number, to: number): string } {
  const { plain, clean, tokens, title } = tokensOf(text, formulas);
  const isRead = readings.length ? readingsIn(text, readings) : () => false;
  const found = tokens.map((token, i): SpokenWord => {
    const { text, lower, capital, opens, from, to } = token;
    /** The word before or after, when only a space or a hyphen is between. */
    const beside = (other: Token | undefined, gap: string) => (other && /^[ -]?$/.test(gap) ? other : undefined);
    const previous = beside(tokens[i - 1], clean.slice(Math.max(tokens[i - 1]?.to ?? 0, from - 2), from));
    const next = beside(tokens[i + 1], clean.slice(to, Math.min(tokens[i + 1]?.from ?? to, to + 2)));
    const isMonth = (other: Token | undefined, gap = "") => !!other?.capital && MONTH.test(other.lower) && /^\.? ?$/.test(gap);
    const range = /^[-‐‒–]$/.test(text) && /[\d%a-z]/i.test(clean[from - 1] ?? "");
    const number = /\d/.test(text);
    const reading = isRead(from);
    const sign = formulas ? formulaForms(lower, clean[from - 1] === "^") : undefined;
    let formula: string[] | undefined;

    let forms: string[];
    // Outside a reading, a sign of a formula is like punctuation.
    if (sign && !range && !number && !SYMBOLS.has(lower) && !/\p{L}/u.test(text)) forms = [];
    else if (range) forms = ["to", ""];
    else if (SYMBOLS.has(lower)) forms = SYMBOLS.get(lower)!;
    else if (number) {
      const afterMonth = isMonth(tokens[i - 1], clean.slice(Math.max(tokens[i - 1]?.to ?? 0, from - 3), from));
      const around: Around = {
        day: afterMonth ? "after" : isMonth(next) ? "before" : undefined,
        describes: !!next && isUncommon(next) && (i === 0 || (!!previous && BEFORE_ONE.has(previous.lower))),
        transcribed,
      };
      forms = numberForms(lower.replace("^", ""), around);
      // A fraction has a sign too.
      if (formulas && lower.includes("/")) formula = numberForms(lower, { ...around, inFormula: true });
    } else {
      const beforeNumber = /^\.?\s?\d/.test(clean.slice(to, to + 3));
      forms = [...wordForms(lower), ...romanForms(text)];
      if (beforeNumber) forms.push(...(BEFORE_NUMBER.get(lower) ?? []));
      if (text === "O") forms.push("oh");
      if (capital && (clean[to] === "." || next?.capital)) forms.push(...(RANKS.get(lower) ?? []));
      if (clean[from - 1] === "'") forms.push(...(SHORTENED.get(lower) ?? []));
      // "Lookin'", but not the end of a quotation such as "'thin'".
      if (clean[to] === "'" && /[aeiouy].*in$/.test(lower)) forms.push(`${lower}g`);
      if (/^[IVX]$/.test(text) && previous?.capital && !COMMON.has(previous.lower)) {
        const said = cardinal(ROMAN[text]!);
        forms.push(`the${ordinal(said)}`, ...(NUMBERED.has(previous.lower) ? [said] : []));
      }
      if (reading) forms.push(...(LETTER_NAMES.get(lower) ?? []));
    }
    if (sign) formula = [...forms, ...sign].filter(Boolean);
    const leads = !!sign && !/\s/.test(clean[to] ?? " ") && (/^\s/.test(text) || /[\s([{]/.test(clean[from - 1] ?? " "));
    const isName = capital && isUncommon(token) && lower.length > 2 && ((!title && !opens) || !!names?.has(withoutPossessive(lower)));
    return { forms, sounds: new Set(forms.map(soundsOf)), name: isName ? nameOf(lower) : [], long: number || SYMBOLS.has(lower), optional: range || !forms.length, ...(reading && { reading }), ...(reading && /[-‐‒–]/.test(clean[from - 1] ?? "") && { joined: true }), ...(formula && { formula: { forms: formula, sounds: new Set(formula.map(soundsOf)) } }), ...(leads && { leads }), from: from + text.search(/\S/), to };
  });
  // "One hundred and five" and "one hundred five" are the same number.
  const words = found.filter((word, i) => !(word.forms[0] === "and" && SCALE_NAMES.has(found[i - 1]?.forms[0] ?? "") && isNumberWord(found[i + 1])));
  return { words, shown: (from, to) => (to > from ? plain.slice(words[from]!.from, words[to - 1]!.to) : "") };
}

/** Tells whether a place in the composed text is in one of some stretches of the text, asked in order. */
function readingsIn(text: string, readings: Range[]): (place: number) => boolean {
  const characters = [...text];
  let [done, length, next] = [0, 0, 0];
  // A reading has spaces or punctuation around it, so composing what is before it on its own changes nothing.
  const placeOf = (end: number) => {
    length += composed(characters.slice(done, end).join("")).length;
    done = end;
    return length;
  };
  const places = readings.map(({ from, to }) => ({ from: placeOf(from), to: placeOf(to) }));
  return (place) => {
    while (next < places.length && places[next]!.to <= place) next++;
    return next < places.length && places[next]!.from <= place;
  };
}

const GREEK = tableOf<string>(
  Object.fromEntries("α alpha|β beta|γ gamma|δ delta|ε epsilon|ϵ epsilon|ζ zeta|η eta|θ theta|ι iota|κ kappa|λ lambda|μ mu|ν nu|ξ xi|ο omicron|π pi|ρ rho|σ sigma|ς sigma|τ tau|υ upsilon|φ phi|χ chi|ψ psi|ω omega".split("|").map((one) => one.split(" "))),
);
/** What the signs of a formula are read as. */
const FORMULA_SIGNS = tableOf<string[]>({
  "/": ["over", "dividedby"],
  "^": ["tothe", "tothepowerof", "tothepower", "raisedto", "raisedtothe"],
  "^2": ["squared", "tothesecond", "tothetwo", "tothepoweroftwo"],
  "^3": ["cubed", "tothethird", "tothethree", "tothepowerofthree"],
  ...Object.fromEntries(Array.from("*·⋅∗", (sign) => [sign, ["times", "multipliedby", "dot"]])),
  "∞": ["infinity"],
  "±": ["plusorminus", "plusminus"],
  "≈": ["approximately", "isapproximately", "approximatelyequals", "isapproximatelyequalto"],
  "≠": ["notequalto", "isnotequalto", "doesnotequal"],
});
/** Words that sound like the name of a letter. */
const LETTER_NAMES = tableOf<string[]>(
  Object.fromEntries("b be|c see|g gee|j jay|k kay|l el ell|m em|n en|o oh|p pea pee|q queue cue|r are|s ess|t tea tee|u you|x ex|y why".split("|").map((one) => [one.split(" ")[0]!, one.split(" ").slice(1)])),
);

/** How a piece of a formula that a transcriber wrote may have been read. Undefined when it is like any other word. */
function formulaForms(token: string, isPower: boolean): string[] | undefined {
  if (FORMULA_SIGNS.has(token)) return FORMULA_SIGNS.get(token);
  if (/^\s?[-‐‒–]$/.test(token)) return ["minus"];
  if (/\p{Script=Greek}/u.test(token)) return [Array.from(token, (letter) => GREEK.get(letter) ?? letter).join("")];
  // "To the fifth".
  if (isPower && /^\d{1,2}$/.test(token)) return [ordinal(cardinal(Number(token)))];
  return undefined;
}

const SYMBOLS = tableOf<string[]>({
  "=": ["equals", "equal", "isequalto"],
  "+": ["plus"],
  "×": ["times", "multipliedby"],
  "÷": ["dividedby"],
  "−": ["minus"],
  "%": ["percent"],
  "&": ["and"],
  "&c": ["etcetera", "etc"],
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
});

const ABBREVIATIONS = tableOf<string[]>({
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
  dunno: ["dontknow", "donotknow"],
  km: ["kilometers", "kilometres", "kilometer"],
  cm: ["centimeters", "centimetres", "centimeter"],
  mm: ["millimeters", "millimetres", "millimeter"],
  kg: ["kilograms", "kilogram", "kilos"],
  lb: ["pounds", "pound"],
  lbs: ["pounds"],
  ft: ["feet", "foot"],
  mph: ["milesperhour"],
  ok: ["okay"],
});
/** Only with a capital and before a dot or a name, since they are also words. */
const RANKS = tableOf<string[]>({ capt: ["captain"], col: ["colonel"], gen: ["general"], rev: ["reverend"] });
const BEFORE_NUMBER = tableOf<string[]>({ no: ["number"], p: ["page"], pp: ["pages"] });
/** After an apostrophe that stands for what is not said. */
const SHORTENED = tableOf<string[]>({ em: ["them"], n: ["and"], tis: ["itis"], twas: ["itwas"] });

/** What comes before "n't", when it is not the whole word. */
const NEGATED = tableOf<string>({ ca: "can", wo: "will", sha: "shall" });

function wordForms(word: string): string[] {
  const plain = word.replaceAll("'", "");
  const more = (ABBREVIATIONS.get(word) ?? []).slice();
  const [, stem, ending] = /^(.*?)(n't|'[a-z]+)$/.exec(word) ?? [];
  if (stem !== undefined) {
    if (ending === "n't") more.push(`${NEGATED.get(stem) ?? stem}not`);
    const endings: Record<string, string[]> = { "'m": ["am"], "'re": ["are"], "'ve": ["have"], "'ll": ["will", "shall"], "'d": ["would", "had", "did"], "'s": ["is", "has"] };
    // "Shouldn't've" has two. No word has more.
    const stems = stem.split("'").length === 2 ? wordForms(stem) : [stem];
    for (const full of endings[ending!] ?? []) more.push(...stems.map((one) => one + full));
    if (word === "let's") more.push("letus");
    const sameName = NAMES.get(stem);
    if (sameName && ending === "'s") more.push(`${sameName}s`);
  }
  return [plain, ...more];
}

/** Each word of some groups with the first of its own. */
const firstOf = (groups: string) => new Map(groups.split("|").flatMap((group) => group.split(" ").map((word) => [word, group.split(" ")[0]!] as const)));

/** Names that sound the same and are spelled apart in more than a letter in four. */
const NAMES = firstOf(
  "ann anne|sean shawn shaun|zoe zoey|jeffrey geoffrey jeffery|siobhan shivon shivaun|john jon|steven stephen|philip phillip|catherine katherine kathryn catharine|sara sarah|neil neal|graham graeme|alan allan allen|brian bryan|claire clare|marc mark|eric erik|carl karl|teresa theresa",
);

/** Words that sound the same and are spelled apart, which only the context tells. */
const HOMOPHONES = firstOf(
  "red read|bred bread|led lead|to too two|for four fore|their there theyre|your youre|hear here|know no|knew new|one won|see sea|by buy bye|right write rite|would wood|whose whos|passed past|principal principle|weather whether|which witch|wear where ware|peace piece|plain plane|brake break|die dye|aloud allowed|threw through|some sum|cell sell|sight site cite|flour flower|mail male|pair pear pare|fair fare|role roll|sole soul|steal steel|tail tale|wait weight|weak week|ate eight|be bee|meet meat|son sun|whole hole|blue blew|not knot|our hour|i eye|foul fowl|hello hallo hullo",
);

const SPELLINGS = tableOf<string>({
  ...{ programme: "program", programmes: "programs", towards: "toward", allright: "alright", jewellery: "jewelry", woollen: "woolen", ageing: "aging", axe: "ax" },
  ...{ storey: "story", storeys: "stories", whisky: "whiskey", whiskies: "whiskeys", practise: "practice", practises: "practices", practised: "practiced", practising: "practicing" },
  ...{ learnt: "learned", burnt: "burned", dreamt: "dreamed", leapt: "leaped", leant: "leaned", spelt: "spelled", spilt: "spilled", spoilt: "spoiled", smelt: "smelled" },
});
/** The start of a word, whatever follows. */
const STEMS: [RegExp, string][] = [
  [/^cheque/, "check"],
  [/^kerb/, "curb"],
  [/^tyre(?=s?$)/, "tire"],
  [/^plough/, "plow"],
  [/^pyjama/, "pajama"],
  [/^grey/, "gray"],
  [/^sceptic/, "skeptic"],
  [/^manoeuvr(?:e(?=s?$)|(?=ed$|ing$|able$))/, "maneuver"],
  [/^mould/, "mold"],
  [/^smoulder/, "smolder"],
  [/^moustache/, "mustache"],
  [/^cos(?=y$|ier$|iest$|ily$|iness$)/, "coz"],
  [/^skilful/, "skillful"],
  [/^wilful/, "willful"],
  [/^fulfil(?!l)/, "fulfill"],
  [/^enrol(?!l)/, "enroll"],
  [/^instalment/, "installment"],
  [/^enquir/, "inquir"],
  [/^draught/, "draft"],
  [/^gaol/, "jail"],
  [/^aeroplane/, "airplane"],
  [/^connexion/, "connection"],
  [/^waggon/, "wagon"],
  [/^shew(?=s?$|ed$|ing$|n$)/, "show"],
  [/^hm+$/, "hm"],
];

/** Longer than any word or few of them, so that a text without spaces takes no time. */
const LONGEST_WORD = 60;

/** One spelling for what sounds the same, and for what British and American English write apart. */
export function soundsOf(word: string): string {
  if (word.length > LONGEST_WORD) return word;
  const one = NAMES.get(word) ?? HOMOPHONES.get(word) ?? word;
  const same = STEMS.reduce((all, [start, american]) => all.replace(start, american), SPELLINGS.get(one) ?? one);
  if (same.length < 5) return same;
  return same
    // "Honourable", but not "scoured", which without its "u" is another word.
    .replace(/(?<=[aeiou].*)our(?=s?$|ed$|ings?$|ful|less|hood|ite|abl[ey]$|ly$|y$|ies$|ers?$)/, "or")
    .replace(/(?<=[bt])re(?=s?$)/, "er")
    .replace(/(?<=[bt])r(?=ed$)|(?<=cent)r(?=ing$)/, "er")
    .replace(/dgement/, "dgment")
    .replace(/is(?=e[sd]?$|ing$|ation)/, "iz")
    .replace(/yse/, "yze")
    // "Catalogue" and "dialogue".
    .replace(/(?<=[aio]log)u(?:e(?=s?$)|(?=ed$|ing$))/, "")
    // "Travelled" and "traveled", but not "filled" and "filed".
    .replace(/(?<=..[aeo])ll(?=ed$|ing$|ers?$|ous(ly)?$)/, "l")
    .replace(/ence(?=s?$)/, "ense");
}

function nameOf(word: string): Name[] {
  const stem = withoutPossessive(word);
  return stem === word ? [{ stem: word.replaceAll("'", ""), ending: "" }] : ["s", "is", "has"].map((ending) => ({ stem: stem.replaceAll("'", ""), ending }));
}

/** Longer than any name, so that comparing two takes no time. */
const LONGEST_NAME = 40;

/** Roughly how a name sounds, however it is spelled. */
export const soundKey = (word: string): string =>
  word
    .replace(/ph/g, "f")
    .replace(/ck|q|c(?![eiyh])/g, "k")
    .replace(/w(?=r)|(?<=[aeiou])h|(?<=^k)(?=n)/g, "")
    .replace(/y/g, "i")
    .replace(/z/g, "s")
    .replace(/(.)\1/g, "$1");

/** Whether one is another word made from the other, such as "Germans", "American", "Russians", "Canadian" or "Roberta". */
const isDerived = (longer: string, name: string): boolean => ["s", "n", "ns", "a"].some((ending) => longer === name + ending) || (/ians?$/.test(longer) && longer.replace(/ians?$/, "a") === name);

/**
 * Whether what was heard is close enough to be the same name: a letter in four apart, and none when it is short.
 * @param keyOf `soundKey`, which the caller may remember
 */
export function resembles({ stem, ending }: Name, heard: string, keyOf: (word: string) => string): boolean {
  if (!heard.endsWith(ending) || Math.max(stem.length, heard.length) > LONGEST_NAME) return false;
  const other = heard.slice(0, heard.length - ending.length);
  if (other.length < 3 || Math.abs(stem.length - other.length) > stem.length / 2 + 1) return false;
  const [a, b] = [keyOf(stem), keyOf(other)];
  if (a === b) return true;
  if (a.length < 5 || isDerived(a, b) || isDerived(b, a)) return false;
  const most = Math.floor(a.length / 4);
  if (Math.abs(a.length - b.length) > most) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]! <= most;
}

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "  twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const ORDINALS: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
const NUMBER_WORDS = new Set([...ONES, ...TENS.filter(Boolean)]);
const isNumberWord = (word: SpokenWord | undefined): boolean => !!word && NUMBER_WORDS.has(word.forms[0]!);

/** One digit after another, with the ways of saying a zero. */
function digitByDigit(digits: string): string[] {
  const said = (zero: string) => Array.from(digits, (digit) => (digit === "0" ? zero : ONES[Number(digit)]!)).join("");
  return digits.includes("0") ? ["zero", "oh", "o"].map(said) : [said("zero")];
}

function cardinal(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? ONES[n % 10]! : "");
  for (const [size, name] of SCALES) {
    if (n >= size) return cardinal(Math.floor(n / size)) + name + (n % size ? cardinal(n % size) : "");
  }
  return "";
}

const ordinal = (words: string): string => {
  const last = Object.keys(ORDINALS).find((one) => words.endsWith(one));
  if (last) return words.slice(0, -last.length) + ORDINALS[last];
  return words.endsWith("y") ? `${words.slice(0, -1)}ieth` : `${words}th`;
};

/** The last two digits of a number that is said in two parts, as in "nineteen oh five". */
const lastTwo = (n: number): string[] => (n < 10 ? [`oh${ONES[n]}`, `o${ONES[n]}`] : [cardinal(n)]);

/** In two parts, as in "eighteen sixty-five", "seven forty-seven" or "twenty-five hundred". */
function inTwoParts(n: number): string[] {
  if (n < 100 || n > 9999) return [];
  const [high, low] = [Math.floor(n / 100), n % 100];
  const forms: string[] = [];
  if (low && (n < 1000 || (n < 2100 && n % 1000 >= 10))) forms.push(...lastTwo(low).map((rest) => cardinal(high) + rest));
  if (n >= 1100 && high % 10) forms.push(`${cardinal(high)}hundred${low ? cardinal(low) : ""}`);
  return forms;
}

function fractionForms(top: number, bottom: number, inFormula: boolean): string[] {
  const names = bottom === 2 ? [top === 1 ? "half" : "halves"] : [ordinal(cardinal(bottom)), ...(bottom === 4 ? ["quarter"] : [])].map((name) => (top === 1 ? name : `${name}s`));
  const [over, under] = [cardinal(top), cardinal(bottom)];
  const forms = [...names.map((name) => over + name), ...[...(inFormula ? [] : [""]), "over", "dividedby", "outof"].map((between) => over + between + under)];
  return top === 1 ? [...forms, ...names.map((name) => `a${name}`)] : forms;
}

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50 };

/** A number in Roman capitals, of two letters or more: one alone is only a number after some words. */
function romanForms(token: string): string[] {
  if (!/^(?=[IVXL]{2})(XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(token)) return [];
  const values = [...token].map((letter) => ROMAN[letter]!);
  const n = values.reduce((sum, value, i) => sum + (value < (values[i + 1] ?? 0) ? -value : value), 0);
  return [cardinal(n), ordinal(cardinal(n)), `the${ordinal(cardinal(n))}`];
}

function timeForms(hour: number, minute: number): string[] {
  const h = cardinal(hour);
  if (!minute) return [h, `${h}oclock`, `${h}hundred`];
  const forms = lastTwo(minute).map((rest) => h + rest);
  const onClock = (hours: number) => cardinal(((hours + 11) % 12) + 1);
  if (minute === 15) forms.push(...["quarterpast", "aquarterpast"].map((start) => start + onClock(hour)));
  if (minute === 30) forms.push(`halfpast${onClock(hour)}`);
  if (minute === 45) forms.push(...["quarterto", "aquarterto"].map((start) => start + onClock(hour + 1)));
  return forms;
}

type Around = {
  /** Which side of a month it is on. */
  day: "before" | "after" | undefined;
  /** It says what something is like, as in "a $20 bill". */
  describes: boolean;
  transcribed: boolean;
  /** Its signs are those of a formula, so none is silent, and a hyphen is a minus. */
  inFormula?: boolean;
};

function numberForms(token: string, { day, describes, transcribed, inFormula = false }: Around): string[] {
  const [, hour, minute] = /^(\d+):(\d+)$/.exec(token) ?? [];
  if (hour) return timeForms(Number(hour), Number(minute));
  const [, before, gap, top, bottom] = /^(?:([\d,]+)([ -]))?(\d+)\/(\d+)$/.exec(token) ?? [];
  if (top) {
    const part = fractionForms(Number(top), Number(bottom), inFormula);
    return before ? wholeForms(before).flatMap((whole) => (inFormula && gap === "-" ? ["minus"] : ["and", ""]).flatMap((between) => part.map((name) => whole + between + name))) : part;
  }
  const [amount, scale] = token.split(/\s(?=[a-z])/) as [string, string?];
  const [, currency, digits, decimals, suffix = "", percent] = /^([$£€])?\s?([\d,]*)(?:\.(\d+))?('?s|st|nd|rd|th)?(%)?$/.exec(amount)!;
  const n = Number(digits!.replaceAll(",", ""));
  let forms = wholeForms(digits || "0");
  const whole = forms[0]!;
  if (decimals !== undefined) {
    const point = digitByDigit(decimals).map((said) => `point${said}`);
    const half = decimals === "5" ? (n ? forms.map((form) => `${form}andahalf`) : ["ahalf", "onehalf"]) : [];
    forms = [...(n ? forms : [...forms, ""]).flatMap((form) => point.map((rest) => form + rest)), ...half];
  }
  if (suffix.endsWith("s")) forms = forms.map((form) => (form.endsWith("y") ? `${form.slice(0, -1)}ies` : `${form}${form.endsWith("x") ? "es" : "s"}`));
  else if (suffix) forms = forms.map(ordinal);
  // "May 4" is said "May fourth", and "4 May" is said "the fourth of May".
  const plain = !currency && !percent && !scale && decimals === undefined;
  if (day && plain && n >= 1 && n <= 31 && !suffix.endsWith("s")) {
    const said = ordinal(cardinal(n));
    forms.push(said, ...(day === "after" ? [`the${said}`] : [`${said}of`, `the${said}of`]));
  }
  // A transcriber writes "eleven o'clock" as "11", but nobody reads "11" with a word that is not there.
  if (transcribed && plain && !suffix && n >= 1 && n <= 12) forms.push(`${cardinal(n)}oclock`);
  if (currency) {
    const name = { $: "dollar", "£": "pound", "€": "euro" }[currency]!;
    const unit = `${name}${n === 1 && !scale && !decimals ? "" : "s"}`;
    forms = forms.flatMap((form) => [unit, ...(describes ? [name] : [])].map((said) => `${form}${scale ?? ""}${said}`));
    if (decimals?.length === 2 && !scale) {
      const cents = cardinal(Number(decimals));
      const small = currency === "£" ? (decimals === "01" ? "penny" : "pence") : decimals === "01" ? "cent" : "cents";
      const units = `${name}${n === 1 ? "" : "s"}`;
      forms.push(`${whole}${units}${cents}${small}`, `${whole}${units}and${cents}${small}`, `${whole}${units}${cents}`, `${whole}${cents}`);
      if (!n) forms.push(cents + small);
    }
  }
  if (percent) forms = forms.map((form) => `${form}percent`);
  return forms;
}

/** A number with no decimals, first in the usual way. */
function wholeForms(digits: string): string[] {
  const plain = digits.replaceAll(",", "");
  if (plain.length > 15 || (plain.length > 1 && plain.startsWith("0"))) return digitByDigit(plain);
  const n = Number(plain);
  const forms = [cardinal(n), ...inTwoParts(n)];
  if (/^\d{3,}$/.test(digits)) forms.push(...digitByDigit(plain));
  return [...forms, ...forms.filter((form) => /^one(hundred|thousand|million|billion|trillion)/.test(form)).map((form) => `a${form.slice(3)}`)];
}
