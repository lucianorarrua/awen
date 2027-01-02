// The reading screen, without audio: a clock plays the part of the voice.
(() => {
  const ICONS = {
    play: '<path class="solid" d="M7 4.8v14.4a.6.6 0 0 0 .92.5l11.1-7.2a.6.6 0 0 0 0-1L7.92 4.3A.6.6 0 0 0 7 4.8Z"/>',
    pause: '<path class="solid" d="M7 5h3v14H7zM14 5h3v14h-3z"/>',
    settings: '<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.6"/><circle cx="8" cy="16" r="2.6"/>',
    // The rest come from Lucide (ISC license).
    hear: '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path class="wave" d="M16 9a5 5 0 0 1 0 6"/><path class="wave" d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
    save: '<path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/>',
    translate: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
    repeat: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    up: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
    back: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  };
  const icon = (name, size) => `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  const $ = (selector, root = document) => root.querySelector(selector);
  const query = new URLSearchParams(location.search);
  const root = document.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const sideways = matchMedia("(orientation: landscape) and (max-height: 520px)");
  const id = query.get("book") === "candle" ? "candle" : "willows";
  // The way to the Library keeps what the address says about the phone.
  const library = (more) => `library.html?${new URLSearchParams([...[...query].filter(([name]) => ["theme", "scale", "read", "bars", "new", "gone"].includes(name)), ["last", id], ["palette", root.dataset.palette], ...Object.entries(more)])}`;

  const NORMAL = 1, SPEEDS = [0.5, 0.75, 1, 1.25, 1.5], TIMERS = [10, 20, 30, 45], CHAPTER = "chapter", LARGE = 26, NEAR = 20;
  // The looks the reader can choose among. A Binding starts with its own Palette.
  const BINDINGS = ["woven", "ruled"], PALETTES = ["heather", "oxblood"], OWN_PALETTE = { woven: "heather", ruled: "oxblood" };
  const SIZE = { least: 18, most: 36, step: 2 };
  const AGAIN_MS = 2000, OFFER_MS = 10000, FOLLOW_MS = 700, TURN_MS = 600, FOLD_MS = 250;
  const EASE = "cubic-bezier(0.65, 0, 0.35, 1)";
  // The page starts to move this long before the next sentence, in the silence between the two.
  // The glide is over when the block turns.
  const LEAD_S = 0.75;
  const HIDDEN_BEFORE = "inset(-12px 100% -12px 0)", SHOWN = "inset(-12px 0 -12px 0)", HIDDEN_AFTER = "inset(-12px 0 -12px 100%)";
  const book = window.BOOK;
  const chapters = [book];
  const sentences = [];
  const state = {
    at: 0, elapsed: 0, playing: false, ended: false, speed: NORMAL, resume: false,
    open: null, // the sentence whose translation is open
    card: null, // the word being looked up: { index, key }
    follow: true, // the page goes with the voice
    sleep: null, // what stops the voice: null, a number of minutes or CHAPTER
    timer: null, set: null, // seconds left, and the sentence where it was set
    choosing: null, // the control whose choices are open: "speed" or "sleep"
    image: null, // the image that is shown whole
    tuning: false, // the settings are open
    stopped: false, // the timer ended and nothing was played since
    offer: null, // the place before a jump, for ten seconds: { at, until }
    tapped: null, // the last Repeat: { at, until }
  };
  const page = $(".page"), dock = $(".dock"), line = $(".line"), bar = $(".bar"), notice = $(".notice"), choices = $(".choices"), card = $(".card"), status = $(".announce"), panel = $(".settings-panel"), enlarged = $(".enlarged");
  let turned = null, folding = 0, gliding = 0, landing = 0, byHand = false, ahead = false, marked = null, noticed = "";

  const plain = (text) => text.replace(/_/g, "");
  const html = (text) => text.replace(/_([^_]+)_/g, "<em>$1</em>");
  const saved = new Set();
  const current = () => sentences[state.at];
  const length = (sentence) => 0.55 + sentence.words * 0.36;
  const minutes = (seconds) => Math.ceil(seconds / 60);

  // Finds each word or expression of the list in its sentence, and wraps every word so that it can be touched.
  function words(raw, list) {
    const tokens = [...raw.matchAll(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)].map((match) => ({ text: match[0], from: match.index, to: match.index + match[0].length, key: null }));
    const entries = list.split("; ").filter(Boolean).map((line) => {
      const [text, sound, meaning] = line.split(" = ");
      return { text, sound, meaning };
    });
    entries.forEach((entry, e) => {
      let after = 0;
      for (const part of entry.text.split(" … ")) {
        const run = part.toLowerCase().split(" ");
        const at = tokens.findIndex((_, i) => i >= after && run.every((word, k) => tokens[i + k]?.key === null && tokens[i + k].text.toLowerCase() === word));
        if (at < 0) return console.error(`"${entry.text}" is not in: ${raw}`);
        run.forEach((_, k) => { tokens[at + k].key = `e${e}`; });
        after = at + run.length;
      }
    });
    let out = "", end = 0;
    for (let i = 0; i < tokens.length; i++) {
      const { key, from } = tokens[i];
      while (key && tokens[i + 1]?.key === key && raw.slice(tokens[i].to, tokens[i + 1].from).replace(/_/g, "") === " ") i++;
      // An emphasis that starts or ends at the edge of the word stays outside it.
      out += `${raw.slice(end, from)}<span class="w" data-k="${key ?? `t${i}`}">${raw.slice(from, tokens[i].to)}</span>`;
      end = tokens[i].to;
    }
    return { entries, marked: out + raw.slice(end) };
  }

  function build() {
    if (query.get("next") === "here" && book.next) chapters.push({ ...book, next: null, ...book.next });
    // ?sentences=500 repeats the chapter, to try a long one.
    const wanted = Number(query.get("sentences") || 0);
    let number = 0;
    for (const chapter of chapters) {
      page.insertAdjacentHTML("beforeend", `<div class="chapter"><h1>${chapter.title}</h1><p>${chapter.part} ${chapter.number} of ${chapter.book}</p></div><div class="text"></div>`);
      const text = page.lastElementChild;
      chapter.first = sentences.length;
      const firstNumber = number;
      do {
        number = firstNumber;
        for (const paragraph of chapter.paragraphs) {
          if (paragraph === "cut") {
            text.insertAdjacentHTML("beforeend", '<p class="cut">The middle of the chapter is left out of this prototype.</p>');
            continue;
          }
          if (!Array.isArray(paragraph)) {
            text.insertAdjacentHTML("beforeend", illustration(paragraph));
            continue;
          }
          const block = document.createElement("div");
          block.className = "paragraph";
          for (const [original, translation, image] of paragraph) block.append(sentence(original, translation, chapter, book.words[number++], image));
          text.append(block);
        }
      } while (sentences.length < wanted);
      sentences[chapter.first].heading = $("h1", text.previousElementSibling);
      chapter.count = sentences.length - chapter.first;
    }
    const { part, missing } = chapters.at(-1);
    page.insertAdjacentHTML("beforeend", `<div class="missing"><strong>The voice stops here</strong>${part} ${missing.number}, ${missing.title}, is not on this phone yet. Import it to go on. Play repeats the last sentence.<br><a href="${library({ book: id })}">Go to the Library</a></div>`);
  }

  // What is shown between two paragraphs. None of it is said, and the voice goes past it.
  function illustration({ picture, formula, table, caption = "", description }) {
    const under = caption && `<figcaption>${caption}</figcaption>`;
    if (picture) return `<figure><button class="picture${formula ? " formula" : ""}" aria-label="${description}">${book.pictures[picture]}</button>${under}</figure>`;
    const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${cell}</${tag}>`).join("")}</tr>`;
    return `<figure class="table"><div class="across" tabindex="0"><table>${row(table[0], "th")}${table.slice(1).map((cells) => row(cells, "td")).join("")}</table></div><div class="seen"><i></i></div>${under}</figure>`;
  }
  // The line under a table that is wider than the page shows which part of it is in sight.
  function across(table) {
    const seen = $(".seen", table.parentNode);
    seen.hidden = table.scrollWidth <= table.clientWidth;
    $("i", seen).style.cssText = `width: ${(table.clientWidth / table.scrollWidth) * 100}%; left: ${(table.scrollLeft / table.scrollWidth) * 100}%`;
  }
  // The other colors of a drawing, by the formula of DESIGN.md.
  function recolor() {
    const { color, backgroundColor } = getComputedStyle(document.body);
    const [ink, ground] = [color, backgroundColor].map((value) => value.match(/[\d.]+/g).slice(0, 3).map((c) => c / 255));
    for (const part of document.querySelectorAll("[data-drawn]")) {
      const own = [1, 3, 5].map((i) => parseInt(part.dataset.drawn.slice(i, i + 2), 16) / 255);
      const light = 0.2126 * own[0] + 0.7152 * own[1] + 0.0722 * own[2];
      const place = (light + 3 * Math.min(...own)) / 4;
      part.style.stroke = `rgb(${ink.map((from, i) => 255 * Math.min(1, Math.max(0, from + (ground[i] - from) * place + 0.4 * (own[i] - light)))).join(" ")})`;
    }
  }

  function sentence(original, translation, chapter, list, image) {
    const index = sentences.length;
    const inside = (text) => text.replace("◊", image ? `<span class="inside" role="img" aria-label="${image}">${book.pictures.root}</span>` : "◊");
    const name = plain(original).replace("◊", image).replace(/[“”"]/g, "").split(" ").slice(0, 5).join(" ");
    const { entries, marked } = words(original, list ?? "");
    const el = document.createElement("div");
    el.className = "sentence";
    el.innerHTML = `<button class="play"></button><p class="original" lang="en">${inside(html(marked))}</p>` + (translation === null ? "" :
      `<button class="translate" aria-expanded="false">${icon("translate", 18)}<span class="name">Translate: ${name}</span></button>
      <p class="translation" lang="es" hidden>${inside(html(translation))}</p>`);
    $(".play", el).onclick = () => (unseen(index) ? close() : jump(index));
    if (translation !== null) $(".translate", el).onclick = () => (unseen(index) ? close() : state.open === index ? shut(true) : open(index));
    sentences.push({ el, name, chapter, entries, translated: translation !== null, words: plain(original).split(/\s+/).length });
    mark(index, "play");
    return el;
  }
  // The button keeps its sign, and the block being spoken covers it with its own.
  function mark(index, glyph) {
    const { el, name } = sentences[index];
    $(".play", el).innerHTML = `${icon("play", 18)}<span class="name">${glyph === "play" ? "Play from" : "Repeat"}: ${name}</span>`;
    if (turned?.parentNode === el) $(".sign", turned).innerHTML = icon(glyph, 18);
  }

  function turn(animate) {
    const from = turned;
    const { el } = current();
    if (from?.parentNode === el) return;
    from?.parentNode.classList.remove("now");
    from?.parentNode.removeAttribute("aria-current");
    el.classList.add("now");
    el.setAttribute("aria-current", "true");
    turned = document.createElement("div");
    turned.className = "turned";
    turned.setAttribute("aria-hidden", "true");
    turned.innerHTML = `<span class="sign">${icon("play", 18)}</span>${$(".original", el).outerHTML}${$(".translate", el) ? `<span class="sign">${icon("translate", 18)}</span>` : ""}`;
    el.append(turned);
    if (!animate || reduced.matches) return from?.remove();
    const options = { duration: TURN_MS, easing: EASE, fill: "both" };
    turned.animate({ clipPath: [HIDDEN_BEFORE, SHOWN] }, { ...options, fill: "backwards" });
    if (from) from.animate({ clipPath: [SHOWN, HIDDEN_AFTER] }, options).finished.then(() => from.remove(), () => from.remove());
  }

  function go(index, playing) {
    state.at = index;
    state.elapsed = 0;
    state.ended = state.stopped = ahead = false;
    state.playing = playing;
    turn(true);
    // Scrolling away is respected. Following starts again by itself only when it would not move the page.
    if (comfortable(place())) state.follow = true;
    settle();
    paint();
  }
  // Every order from the reader brings the page back to the voice.
  function lead(index) {
    drop();
    shut(false, sentences[index].el);
    state.follow = true;
    state.choosing = null;
    go(index, true);
  }
  // A tap on a sentence can be a slip, so it leaves the way back open for a while.
  function jump(index) {
    const until = performance.now() + OFFER_MS;
    if (state.offer) state.offer.until = until;
    else if (Math.abs(index - state.at) > 1) state.offer = { at: state.at, until };
    lead(index);
  }

  function finish() {
    state.playing = false;
    state.ended = true;
    state.elapsed = length(current());
    settle();
    paint();
    announce($(".missing").innerText);
  }

  function step(seconds) {
    if (!state.playing) return;
    if (state.timer !== null) {
      const before = minutes(state.timer);
      state.timer -= seconds;
      if (state.timer <= 0) return sleep();
      if (minutes(state.timer) !== before) paint();
    }
    state.elapsed += seconds * state.speed;
    const left = (length(current()) - state.elapsed) / state.speed;
    const { chapter } = current();
    const stops = state.sleep === CHAPTER && state.at === chapter.first + chapter.count - 1;
    if (left <= 0) {
      if (stops) sleep();
      if (state.at === sentences.length - 1) return finish();
      return stops ? undefined : go(state.at + 1, true);
    }
    // Without the glide there is nothing to start early: the page jumps when the sentence changes.
    if (left < LEAD_S && !ahead && !stops && !reduced.matches) {
      ahead = true;
      settle(place(state.at + 1));
    } else if (!ahead && !gliding) {
      const spot = place();
      if (spot.tall) settle(spot);
    }
    progress();
  }

  function toggle() {
    if (state.playing) { state.playing = false; return paint(); }
    if (state.ended) return lead(state.at);
    drop();
    shut(false);
    state.playing = state.follow = true;
    state.stopped = ahead = false;
    settle();
    paint();
  }

  // The second tap counts from the sentence that was repeated, even if the voice has already left it.
  function repeat() {
    const now = performance.now();
    const at = state.tapped && now < state.tapped.until ? Math.max(0, state.tapped.at - 1) : state.at;
    state.tapped = { at, until: now + AGAIN_MS };
    lead(at);
  }

  function sleep() {
    state.sleep = state.timer = null;
    state.playing = false;
    state.stopped = true;
    paint();
  }

  // Speed and Sleep open their choices on top of the dock. The voice goes on meanwhile.
  function choose(what) {
    close();
    state.choosing = state.choosing === what ? null : what;
    paint();
    if (!state.choosing) return;
    $('[aria-pressed="true"]', choices).focus({ preventScroll: true });
    if (!inSight()) settle();
  }
  function setSpeed(value) {
    state.speed = value;
    choose(null);
  }
  function setSleep(value) {
    state.sleep = value;
    state.timer = typeof value === "number" ? value * 60 : null;
    state.set = value === null ? null : state.at;
    state.stopped = false;
    choose(null);
  }
  function offerChoices() {
    const { choosing } = state;
    $(".speed").setAttribute("aria-expanded", choosing === "speed");
    $(".timer").setAttribute("aria-expanded", choosing === "sleep");
    choices.hidden = !choosing;
    card.hidden = !state.card;
    if ((choices.dataset.of ?? "") === (choosing ?? "")) return;
    choices.dataset.of = choosing ?? "";
    choices.setAttribute("aria-label", choosing === "speed" ? "Speed" : "Sleep");
    const [options, chosen, set] = choosing === "speed"
      ? [SPEEDS.map((value) => [value, `${value}x`]), state.speed, setSpeed]
      : [[...TIMERS.map((value) => [value, `${value} min`]), [null, "Off"], [CHAPTER, "End of chapter"]], state.sleep, setSleep];
    choices.replaceChildren(...(choosing ? options : []).map(([value, label]) => {
      const button = document.createElement("button");
      button.textContent = label;
      button.setAttribute("aria-pressed", value === chosen);
      button.onclick = () => { set(value); $(choosing === "speed" ? ".speed" : ".timer").focus({ preventScroll: true }); };
      return button;
    }));
    if (choosing === "sleep") choices.insertAdjacentHTML("afterbegin", "<p>Stops the voice by itself</p>");
  }

  // Looking something up stops the voice. It goes on when the last thing looked up is closed, if it was speaking.
  function hush() {
    // What was touched has to stay where it is.
    stopGlide();
    if (state.open === null && !state.card && !state.image) state.resume = state.playing;
    state.playing = false;
  }
  function goOn() {
    if (!state.resume || state.open !== null || state.card || state.image) return;
    state.playing = true;
    state.stopped = false;
    settle();
  }

  // The card of a word sits on top of the dock, so it never covers the word: if it would, the page moves up a little.
  function look(index, key) {
    const { el, entries, name, translated } = sentences[index];
    const entry = key[0] === "e" ? entries[key.slice(1)] : null;
    const audible = !query.has("silent"); // ?silent: a chapter without the times of its words
    if (!entry && !audible && !translated) return;
    hush();
    drop();
    state.card = { index, key };
    state.choosing = null;
    const parts = el.querySelectorAll(`.w[data-k="${key}"]`);
    parts.forEach((part) => part.classList.add("looked"));
    const text = entry ? entry.text : parts[0].textContent;
    const id = `${index} ${key}`;
    const button = (kind, glyph, label, says) => `<button class="${kind}">${icon(glyph, 24)}<span aria-hidden="true">${label}</span><span class="name">${says}</span></button>`;
    card.innerHTML = `<div class="about"><p class="word" lang="en"><b>${text}</b>${entry ? ` <span class="sound" lang="en-fonipa">/${entry.sound}/</span>` : ""}</p>
      <p class="meaning" lang="${entry ? "es" : "en"}">${entry ? entry.meaning : "No meaning of its own here"}</p></div>
      <div class="keys">${audible ? button("hear", "hear", "Hear", `Hear: ${text}`) : ""}${entry ? button("save", "save", "Save", `Save: ${text}`) : translated ? button("whole", "translate", "Sentence", `Translate the sentence: ${name}`) : ""}</div>`;
    const hear = $(".hear", card), save = $(".save", card);
    if (hear) hear.onclick = () => {
      hear.classList.remove("on");
      void hear.offsetWidth;
      hear.classList.add("on");
    };
    if (hear) hear.onanimationend = ({ target }) => { if (target === hear) hear.classList.remove("on"); };
    if (save) {
      const show = () => { save.setAttribute("aria-pressed", saved.has(id)); $("span", save).textContent = saved.has(id) ? "Saved" : "Save"; };
      save.onclick = () => { if (!saved.delete(id)) saved.add(id); show(); };
      show();
    }
    if ($(".whole", card)) $(".whole", card).onclick = () => { const { resume } = state; drop(); open(index); state.resume = resume; };
    paint();
    announce(entry ? `${text}: ${entry.meaning}` : `${text}. No meaning of its own here`);
    const boxes = [...parts].map((part) => part.getBoundingClientRect()).filter((box) => box.height);
    const above = Math.min(...boxes.map((box) => box.top)) - (bar.classList.contains("shown") ? barHeight() : 0) - 16;
    const below = Math.max(...boxes.map((box) => box.bottom)) + 32 - Math.min(card.getBoundingClientRect().top, floor());
    if (below > 0) glide(scrollY + below); else if (above < 0) glide(scrollY + above);
  }
  // Takes the card away and nothing else; close() also lets the voice go on.
  function drop() {
    if (!state.card) return;
    sentences[state.card.index].el.querySelectorAll(".looked").forEach((part) => part.classList.remove("looked"));
    state.card = null;
  }
  function close() {
    if (!state.card) return;
    drop();
    goOn();
    paint();
  }
  // With a card open, a margin whose control is out of sight only closes it, like the rest of the page.
  function unseen(index) {
    return state.card !== null && index !== state.at && index !== state.open && root.dataset.controls !== "always" && page.classList.contains("leading");
  }
  // A tap that falls beside a word counts for the nearest one, unless there is a card to close.
  function touch(event) {
    const picture = event.target.closest(".picture");
    // With something open on the dock a touch on an image only closes it.
    if (picture) return state.card ? close() : state.choosing ? choose(null) : enlarge(picture, $("figcaption", picture.parentNode)?.textContent);
    if (event.target.closest("button, a") || !getSelection().isCollapsed) return;
    const text = event.target.closest(".original");
    let word = event.target.closest(".w, .inside");
    if (text && !word && !state.card) {
      let best = NEAR;
      for (const candidate of text.querySelectorAll(".w, .inside")) for (const box of candidate.getClientRects()) {
        const far = Math.hypot(Math.max(box.left - event.clientX, 0, event.clientX - box.right), Math.max(box.top - event.clientY, 0, event.clientY - box.bottom));
        if (far < best) [best, word] = [far, candidate];
      }
    }
    if (!word) return close();
    if (word.matches(".inside")) return state.card ? close() : enlarge(word);
    const index = sentences.findIndex(({ el }) => el.contains(word));
    const { k: key } = word.dataset;
    if (state.card?.index === index && state.card.key === key) close(); else look(index, key);
  }

  // An image over the whole screen. Two fingers zoom it, one moves it, and a double tap goes in and out.
  const zoom = { scale: 1, x: 0, y: 0, fingers: new Map(), from: null };
  function enlarge(image, caption = "") {
    hush();
    state.choosing = null;
    state.image = image;
    $(".whole-image", enlarged).innerHTML = $("svg", image).outerHTML;
    $("p", enlarged).textContent = caption;
    enlarged.hidden = false;
    dock.inert = bar.inert = page.inert = true;
    show(1, 0, 0);
    paint();
    $(".whole-image", enlarged).focus({ preventScroll: true });
  }
  function reduce() {
    const { image } = state;
    state.image = null;
    enlarged.hidden = true;
    dock.inert = bar.inert = page.inert = false;
    goOn();
    paint();
    image.focus({ preventScroll: true });
  }
  // It never leaves an empty edge that it could fill.
  function show(scale, x, y) {
    const box = $(".whole-image", enlarged), svg = $("svg", box);
    zoom.scale = Math.min(8, Math.max(1, scale));
    const within = (to, size, room) => { const most = Math.max(0, (size * zoom.scale - room) / 2); return Math.min(most, Math.max(-most, to)); };
    zoom.x = within(x, svg.clientWidth, box.clientWidth);
    zoom.y = within(y, svg.clientHeight, box.clientHeight);
    svg.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
    enlarged.classList.toggle("zoomed", zoom.scale > 1);
  }
  function zoomAt(scale, point) {
    const box = $(".whole-image", enlarged).getBoundingClientRect();
    const [x, y] = [point.x - box.left - box.width / 2, point.y - box.top - box.height / 2];
    const times = Math.min(8, Math.max(1, scale)) / zoom.scale;
    show(scale, x + (zoom.x - x) * times, y + (zoom.y - y) * times);
  }
  function buildEnlarged() {
    const box = $(".whole-image", enlarged);
    $("button", enlarged).onclick = reduce;
    box.ondblclick = (event) => zoomAt(zoom.scale > 1 ? 1 : 3, event);
    const { fingers } = zoom;
    const middle = () => { const all = [...fingers.values()]; return { x: all.reduce((sum, { x }) => sum + x, 0) / all.length, y: all.reduce((sum, { y }) => sum + y, 0) / all.length }; };
    const apart = () => { const [a, b] = fingers.values(); return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
    box.onpointerdown = (event) => { box.setPointerCapture(event.pointerId); fingers.set(event.pointerId, { x: event.clientX, y: event.clientY }); };
    box.onpointermove = (event) => {
      if (!fingers.has(event.pointerId)) return;
      const [from, wide] = [middle(), apart()];
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const to = middle();
      if (wide) zoomAt(zoom.scale * (apart() / wide), to);
      show(zoom.scale, zoom.x + to.x - from.x, zoom.y + to.y - from.y);
    };
    box.onpointerup = box.onpointercancel = (event) => fingers.delete(event.pointerId);
    addEventListener("resize", () => { if (state.image) show(zoom.scale, zoom.x, zoom.y); });
  }

  function open(index) {
    const { el } = sentences[index];
    hush();
    drop();
    if (state.open !== null) fold(state.open, false, el);
    state.open = index;
    fold(index, true, el, () => {
      // It comes into view, but never past its own first line.
      const below = el.getBoundingClientRect().bottom + 24 - floor();
      if (below > 0) glide(scrollY + Math.min(below, Math.max(0, $(".translation", el).getBoundingClientRect().top - barHeight() - 16)));
    });
    paint();
  }
  function shut(resume, still = null) {
    if (state.open === null) return;
    fold(state.open, false, still ?? sentences[state.open].el);
    state.open = null;
    if (resume) goOn();
    paint();
  }
  // A translation opens and closes by its height, and the sentence the reader touched stays where it is.
  function fold(index, shown, still, after) {
    const { el } = sentences[index];
    const text = $(".translation", el);
    const top = still.getBoundingClientRect().top;
    const hold = () => { if (!byHand) scrollBy(0, still.getBoundingClientRect().top - top); };
    el.classList.toggle("opened", shown);
    $(".translate", el).setAttribute("aria-expanded", shown);
    byHand = false;
    if (reduced.matches) {
      text.hidden = !shown;
      hold();
      return after ? after() : state.playing && settle();
    }
    sentences[index].movement?.cancel();
    text.hidden = false;
    text.classList.add("folding");
    const { paddingTop, paddingBottom } = getComputedStyle(text);
    const opened = { height: `${text.offsetHeight}px`, paddingTop, paddingBottom, opacity: 1 };
    const closed = { height: 0, paddingTop: 0, paddingBottom: 0, opacity: 0 };
    const movement = text.animate(shown ? [closed, opened] : [opened, closed], { duration: FOLD_MS, easing: EASE, fill: "forwards" });
    sentences[index].movement = movement;
    folding++;
    requestAnimationFrame(function follow() {
      if (movement.playState !== "running") return;
      hold();
      requestAnimationFrame(follow);
    });
    movement.finished.then(() => {
      text.hidden = !shown;
      text.classList.remove("folding");
      movement.cancel();
      hold();
    }, () => {}).then(() => {
      folding--;
      if (sentences[index].movement !== movement) return;
      if (after) after(); else if (state.playing) settle();
    });
  }

  // Where the dock or the settings start, or the end of the screen when they stand at the side.
  function floor() {
    if (sideways.matches) return innerHeight;
    // The panel by its height: while it rises, its box is still on the way.
    return state.tuning ? innerHeight - panel.offsetHeight : dock.getBoundingClientRect().top;
  }
  const barHeight = () => bar.offsetHeight;
  const statusBar = () => parseFloat(getComputedStyle(root).getPropertyValue("--inset-top")) || 0;
  // Where a sentence rests. The settings leave little of the page and take the bar away, so there it uses nearly all of it.
  const ceiling = () => state.tuning ? statusBar() + 16 : Math.max(innerHeight * 0.12, barHeight() + 24);
  const footing = () => floor() - (state.tuning ? 16 : innerHeight * 0.1);
  const room = () => footing() - ceiling();

  // The part of the page that has to be in view: a sentence, the notice at the end, or, in a sentence
  // that does not fit, the line being spoken. The app takes that line from the time of each word.
  function place(index = state.ended ? sentences.length : state.at) {
    if (index >= sentences.length) return $(".missing").getBoundingClientRect();
    const { el, heading } = sentences[index];
    const box = el.getBoundingClientRect();
    if (box.height > room()) {
      const words = $(".original", el).getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle($(".original", el)).lineHeight);
      const share = index === state.at ? state.elapsed / length(current()) : 0;
      const top = box.top + Math.floor((share * words.height) / lineHeight) * lineHeight;
      return { top, bottom: top + lineHeight * 2.5, tall: true };
    }
    // A new chapter comes in with its title.
    const title = index > 0 && heading ? heading.getBoundingClientRect().top : box.top;
    return { top: box.bottom - title > room() ? box.top : title, bottom: box.bottom };
  }

  // The text rests while what is spoken sits comfortably on screen, and glides only when it does not.
  function comfortable({ top, bottom }) {
    return top >= ceiling() - 1 && bottom <= footing() + 1;
  }
  function inSight() {
    const { top, bottom } = place();
    return top >= (state.tuning ? statusBar() : barHeight()) && bottom <= floor();
  }
  function settle(spot = place(), jump = false) {
    // While the page is still gliding, what counts is where it will stop.
    const rest = gliding ? landing - scrollY : 0;
    if (folding || !state.follow || (!jump && comfortable({ top: spot.top - rest, bottom: spot.bottom - rest }))) return;
    const high = state.tuning || spot.tall || spot.bottom - spot.top > room() * 0.6;
    glide(scrollY + spot.top - (high ? ceiling() : Math.max(ceiling(), innerHeight * 0.24)), jump);
  }
  function glide(to, jump) {
    stopGlide();
    byHand = false;
    const from = scrollY, distance = Math.min(Math.max(0, to), root.scrollHeight - innerHeight) - from;
    if (Math.abs(distance) < 1) return;
    if (jump || reduced.matches) {
      scrollTo(0, from + distance);
      if (!jump) page.animate({ opacity: [0, 1] }, 200);
      return;
    }
    const start = performance.now();
    landing = from + distance;
    gliding = requestAnimationFrame(function move(now) {
      const t = Math.min(Math.max(now - start, 0) / FOLLOW_MS, 1);
      scrollTo(0, from + distance * (1 - Math.cos(Math.PI * t)) / 2);
      gliding = t < 1 ? requestAnimationFrame(move) : 0;
    });
  }
  function stopGlide() {
    cancelAnimationFrame(gliding);
    gliding = 0;
  }
  function hand() {
    stopGlide();
    byHand = true;
    if (state.choosing) choose(null);
  }

  function progress() {
    const { chapter } = current();
    const heard = state.at - chapter.first + Math.min(state.elapsed / length(current()), 1);
    const share = heard / chapter.count;
    const drawn = $("i", line).offsetWidth;
    const gap = root.dataset.binding === "woven" ? 0 : 3;
    const unit = gap ? (drawn + gap) / getComputedStyle(line).getPropertyValue("--marks") : 16;
    line.style.setProperty("--unit", `${unit}px`);
    line.style.setProperty("--done", share === 1 ? "100%" : `${Math.max(0, Math.floor((share * drawn) / unit) * unit - gap)}px`);
    line.setAttribute("aria-label", `${Math.round(share * 100)}% of the chapter heard`);
    const left = `${minutes(chapterLeft())} min`;
    const text = state.ended ? "Heard to the end" : `${Math.round(share * 100)}% heard, ${left} left`;
    if (state.sleep === CHAPTER && $(".timer .value").textContent !== left) $(".timer .value").textContent = left;
    if ($(".bar .left").textContent !== text) $(".bar .left").textContent = text;
  }

  function chapterLeft() {
    const { chapter } = current();
    let left = -state.elapsed;
    for (let i = state.at; i < chapter.first + chapter.count; i++) left += length(sentences[i]);
    return Math.max(0, left / state.speed);
  }

  function paint() {
    if (marked !== null && marked !== state.at) mark(marked, "play");
    marked = state.at;
    mark(marked, state.playing ? "repeat" : "play");
    $(".bar .title").textContent = current().chapter.title;
    $(".toggle").innerHTML = icon(state.playing ? "pause" : "play", 28) + `<span class="name">${state.playing ? "Pause" : "Play"}</span>`;
    $(".repeat").innerHTML = `${icon("repeat", 24)}<span>${state.tapped ? "Previous" : "Repeat"}</span>`;
    $(".speed .value").textContent = `${state.speed}x`;
    $(".speed").classList.toggle("on", state.speed !== NORMAL);
    $(".timer .value").textContent = state.sleep === null ? "Off" : `${minutes(state.timer ?? chapterLeft())} min`;
    $(".timer").classList.toggle("on", state.sleep !== null);
    offerChoices();
    scrolled();
    progress();
  }
  function scrolled() {
    if (byHand) state.follow = state.tuning ? inSight() : comfortable(place());
    // Looking something up brings neither the bar, which could fall on what was touched, nor the controls of the sentences.
    const looking = state.resume && (state.card !== null || state.open !== null || state.image !== null);
    const leading = state.follow && (state.playing || looking);
    // The settings take the bar away, to leave more of the page in sight.
    bar.classList.toggle("shown", !leading && !state.tuning);
    page.classList.toggle("leading", leading);
    advise();
  }

  // One notice at a time, the one the reader can least afford to miss.
  function advise() {
    const arrow = (index) => icon(sentences[index].el.getBoundingClientRect().top < barHeight() ? "up" : "down", 20);
    let text = "", label = "", glyph = "", action = null;
    if (state.stopped) {
      text = "The timer ended";
      if (state.set !== null && state.set !== state.at) [label, action] = ["Back to where you set it", () => lead(state.set)];
    } else if (state.offer) {
      const { at } = state.offer;
      [label, glyph, action] = ["Back to where you were", arrow(at), () => { state.offer = null; lead(at); }];
    } else if (!state.follow && !gliding && !inSight()) { // a glide may still be bringing it
      [label, glyph, action] = ["Back to the voice", arrow(state.at), () => { state.follow = true; settle(); paint(); }];
    }
    const button = $("button", notice);
    button.onclick = action;
    notice.hidden = !(text + label) || state.choosing !== null || state.card !== null;
    if (noticed === text + label + glyph) return;
    if (text && !noticed.startsWith(text)) announce(text);
    noticed = text + label + glyph;
    $("span", notice).textContent = text;
    button.hidden = !action;
    button.innerHTML = `${glyph}<b>${label}</b>`;
  }
  function announce(text) { status.textContent = text; }

  function expire(now, passed) {
    // The choices, the card and the settings cover the way back, so its time does not run meanwhile.
    if (state.offer && (state.choosing || state.card || state.tuning || state.image)) state.offer.until += passed;
    const over = (thing) => thing && now > thing.until;
    if (!over(state.offer) && !over(state.tapped)) return;
    if (over(state.offer)) state.offer = null;
    if (over(state.tapped)) state.tapped = null;
    paint();
  }

  // An unknown suggestion, or none, is ruled.
  const suggested = BINDINGS.includes(book.binding) ? book.binding : "ruled";

  // What each setting is while the reader has not chosen it.
  const unchosen = () => ({ read: String(SIZE.least), theme: "", binding: suggested, palette: OWN_PALETTE[root.dataset.binding] });
  const chosenSize = () => Number(query.get("read")) || SIZE.least;

  // What the address says is what the reader chose. A Binding or a Palette that is not there is what the Book suggests.
  function dress() {
    const binding = BINDINGS.includes(query.get("binding")) ? query.get("binding") : suggested;
    root.dataset.binding = binding;
    root.dataset.palette = PALETTES.includes(query.get("palette")) ? query.get("palette") : OWN_PALETTE[binding];
    if (query.get("theme")) root.dataset.theme = query.get("theme");
    else delete root.dataset.theme;
    if (query.get("read")) root.style.setProperty("--read", `min(${query.get("read") / 16}rem, 48px)`);
    else root.style.removeProperty("--read");
  }
  const markLargeText = () => root.classList.toggle("large", parseFloat(getComputedStyle($(".original")).fontSize) >= LARGE);

  // Changes what the page looks like, and one sentence stays where it is: the spoken one if any of it can be seen, or else
  // the first in sight. A glide on its way was going to where the old page had it: it stops, and the answer says so.
  function keepPlace(change) {
    const seen = ({ el }) => { const box = el.getBoundingClientRect(); return box.bottom > 0 && box.top < floor(); };
    const { el } = seen(current()) ? current() : sentences.find(seen) ?? current();
    const top = el.getBoundingClientRect().top;
    const interrupted = gliding !== 0;
    stopGlide();
    byHand = false;
    change();
    markLargeText();
    recolor();
    for (const table of document.querySelectorAll(".across")) across(table);
    scrollBy(0, el.getBoundingClientRect().top - top);
    progress();
    return interrupted;
  }

  // Choices change the page at once, and stay in the address: { palette: "heather" }.
  function pick(choices) {
    const interrupted = keepPlace(() => {
      for (const [name, value] of Object.entries(choices)) query.set(name, value);
      dress();
      // Choosing what would be there anyway is choosing nothing, so that a later suggestion can still arrive. A new Binding
      // can make that true of the Palette chosen before it.
      for (const [name, value] of Object.entries(unchosen())) if (query.get(name) === value) query.delete(name);
      showSettings();
    });
    if (interrupted || state.follow) reveal();
    history.replaceState(null, "", `?${query}`);
    $(".bar .library").href = library({});
    $(".missing a").href = library({ book: id });
  }
  const pickSize = (value) => pick({ read: String(Math.min(SIZE.most, Math.max(SIZE.least, value))) });

  function showSettings() {
    const size = chosenSize();
    const slider = $("input", panel);
    slider.value = size;
    slider.style.setProperty("--at", `${((size - SIZE.least) / (SIZE.most - SIZE.least)) * 100}%`);
    $(".size-value", panel).textContent = size;
    // Not `disabled`, which would drop the focus out of the panel.
    $(".smaller", panel).setAttribute("aria-disabled", size === SIZE.least);
    $(".larger", panel).setAttribute("aria-disabled", size === SIZE.most);
    // The words never pass 48px, so with a large font the last steps change nothing.
    $(".capped", panel).hidden = parseFloat(getComputedStyle($(".original")).fontSize) < 48;
    const chosen = { theme: query.get("theme") || "", binding: root.dataset.binding, palette: root.dataset.palette };
    for (const button of panel.querySelectorAll(".options button")) button.setAttribute("aria-pressed", button.value === chosen[button.parentNode.dataset.of]);
    $(".suggested", panel).hidden = chosen.binding === suggested && chosen.palette === OWN_PALETTE[suggested];
  }

  function buildSettings() {
    const name = (value) => value[0].toUpperCase() + value.slice(1);
    const lists = {
      theme: [["", "Phone"], ["light", "Light"], ["dark", "Dark"]],
      binding: BINDINGS.map((value) => [value, name(value)]),
      palette: PALETTES.map((value) => [value, name(value)]),
    };
    for (const [of, options] of Object.entries(lists)) {
      $(`.options[data-of="${of}"]`, panel).replaceChildren(...options.map(([value, label]) => {
        const button = document.createElement("button");
        button.value = value;
        button.innerHTML = (of === "palette" ? `<span class="swatch" data-palette="${value}" aria-hidden="true"><i></i><i></i></span>` : "") + label;
        button.onclick = () => pick({ [of]: value });
        return button;
      }));
    }
    $(".own h3 span", panel).textContent = book.book;
    Object.assign($("input", panel), { min: SIZE.least, max: SIZE.most, step: SIZE.step, oninput: ({ target }) => pickSize(Number(target.value)) });
    $(".smaller", panel).onclick = () => pickSize(chosenSize() - SIZE.step);
    $(".larger", panel).onclick = () => pickSize(chosenSize() + SIZE.step);
    $(".suggested", panel).onclick = () => { pick({ binding: suggested, palette: OWN_PALETTE[suggested] }); panel.focus({ preventScroll: true }); };
    $(".done", panel).onclick = () => closeSettings();
    $(".bar .settings").onclick = openSettings;
    // Turning the phone moves the panel, and with it what is in sight. A reader who had scrolled away is not brought back.
    addEventListener("resize", () => {
      if (!state.tuning) return;
      byHand = false;
      showSettings();
      if (state.follow) reveal();
    });
    // A touch on the page above closes the settings and does nothing else. Scrolling it does not.
    document.addEventListener("click", (event) => {
      if (!state.tuning || panel.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      closeSettings();
    }, true);
  }

  // The voice goes on while the settings are open, and the page follows it above them if what is spoken was in sight. While
  // the voice speaks the control only shows after a scroll, which had stopped the following: this starts it again.
  function openSettings() {
    const sighted = inSight();
    const lookedUp = state.card !== null;
    drop();
    state.choosing = null;
    state.tuning = true;
    keepPlace(() => root.classList.add("tuning"));
    panel.hidden = false;
    dock.inert = bar.inert = true;
    $(".bar .settings").setAttribute("aria-expanded", "true");
    showSettings();
    if (sighted) state.follow = true;
    // Opening them closes the card of a word, so the voice goes on as when it is closed by hand.
    if (lookedUp) goOn();
    paint();
    panel.focus({ preventScroll: true });
    if (sighted) reveal();
  }
  // What is being read comes to the part of the page that stays in sight: the whole sentence when it fits there, and else
  // the line being spoken.
  function reveal() {
    const spot = place();
    if (!comfortable(spot)) glide(scrollY + spot.top - ceiling());
  }
  function closeSettings() {
    const sighted = inSight() || gliding !== 0;
    state.tuning = false;
    panel.hidden = true;
    dock.inert = bar.inert = false;
    $(".bar .settings").setAttribute("aria-expanded", "false");
    keepPlace(() => root.classList.remove("tuning"));
    // A voice that waits for a translation to be closed had been scrolled away from, or the bar would not have been there.
    if (!state.playing && state.open !== null) state.follow = false;
    // In a pause the bar comes back, and what was above the settings has to come down clear of it.
    if (state.playing) settle(); else if (sighted) reveal();
    paint();
    // While the voice leads, the bar does not come back.
    $(bar.classList.contains("shown") ? ".bar .settings" : ".toggle").focus({ preventScroll: true });
  }
  // The page behind stays alive, since a touch on it closes the settings, so Tab has to be kept from going there.
  function turnTab(event) {
    const stops = [...panel.querySelectorAll("button, input")].filter((stop) => stop.offsetParent);
    const [first, last] = [stops[0], stops.at(-1)];
    const { activeElement } = document;
    const inside = stops.includes(activeElement);
    if (inside && activeElement !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }

  // ?bars draws what the system puts over the app, to see it in captures.
  function drawSystemBars() {
    const landscape = innerWidth > innerHeight;
    for (const [side, size] of Object.entries({ top: 28, bottom: 24, left: landscape ? 36 : 0 })) root.style.setProperty(`--inset-${side}`, `${size}px`);
    bar.insertAdjacentHTML("afterend", '<div class="system" aria-hidden="true"><span>23:40</span><span>62%</span></div>');
  }

  function start() {
    dress();
    if (query.get("controls")) root.dataset.controls = query.get("controls");
    if (query.get("scale")) root.style.fontSize = `${query.get("scale") * 100}%`; // the phone's font scale, 1 to 2
    if (query.has("bars")) drawSystemBars();
    build();
    markLargeText();
    recolor();
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", recolor);
    for (const table of document.querySelectorAll(".across")) {
      table.onscroll = () => across(table);
      new ResizeObserver(() => across(table)).observe(table);
    }
    buildSettings();
    buildEnlarged();
    $(".bar .library").innerHTML = icon("back", 24) + '<span class="name">Library</span>';
    $(".bar .library").href = library({});
    $(".bar .settings").innerHTML = icon("settings", 24) + '<span class="name">Settings</span>';
    $(".toggle").onclick = toggle;
    $(".repeat").onclick = repeat;
    $(".speed").onclick = () => choose("speed");
    $(".timer").onclick = () => choose("sleep");
    page.addEventListener("click", touch);
    page.addEventListener("touchmove", hand, { passive: true });
    addEventListener("wheel", (event) => { if (!panel.contains(event.target)) hand(); }, { passive: true });
    addEventListener("keydown", (event) => {
      const { key } = event;
      // Escape does what Back does on the phone: it closes the settings, the choices, then the card, then the translation, and
      // then leaves the Book.
      // One press closes one thing, however long the key is held.
      if (key === "Escape" && event.repeat) return;
      if (key === "Escape" && state.image) return reduce();
      if (state.image) return;
      if (key === "Escape" && state.tuning) return closeSettings();
      if (key === "Tab" && state.tuning) return turnTab(event);
      if (panel.contains(document.activeElement)) return;
      if (key === "Escape" && state.choosing) {
        $(state.choosing === "speed" ? ".speed" : ".timer").focus();
        choose(null);
      } else if (key === "Escape" && state.card) close();
      else if (key === "Escape" && state.open !== null) shut(true);
      else if (key === "Escape") location.href = library({});
      if (dock.contains(document.activeElement)) return;
      if (["Tab", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(key)) hand();
    });
    addEventListener("scroll", scrolled, { passive: true });
    new ResizeObserver(() => { root.style.setProperty("--dock-height", `${dock.offsetHeight}px`); progress(); }).observe(dock);

    const show = query.get("state");
    state.at = show === "missing" ? sentences.length - 1 : Math.min(Number(query.get("at") || 0), sentences.length - 1);
    state.elapsed = length(current()) * Number(query.get("progress") || 0);
    if (query.has("timer")) [state.sleep, state.timer, state.set] = [20, 17 * 60 + 20, Math.max(0, state.at - 6)];
    if (query.has("slow")) state.speed = 0.75;
    turn(false);
    settle(place(), true);
    if (show === "missing") finish();
    else if (show === "translation") { state.playing = true; open(state.at); }
    else if (show === "word") {
      const wanted = query.get("word").toLowerCase();
      state.playing = true;
      look(state.at, [...current().el.querySelectorAll(".w")].find((part) => part.textContent.toLowerCase() === wanted).dataset.k);
    }
    else if (show === "image") { state.playing = true; enlarge($(".picture"), $(".picture + figcaption").textContent); }
    else if (show === "settings") openSettings();
    else if (show === "away") { state.follow = false; state.playing = true; scrollTo(0, 0); }
    else state.playing = show !== "paused";
    if (show === "speed" || show === "sleep") choose(show);
    paint();
    let last = performance.now();
    requestAnimationFrame(function tick(now) {
      expire(now, Math.max(now - last, 0));
      step(Math.min(Math.max(now - last, 0) / 1000, 0.25));
      last = now;
      requestAnimationFrame(tick);
    });
  }

  window.Reader = { state, sentences, length, saved };
  document.fonts.load('18px "Besley"').then(start, start);
})();
