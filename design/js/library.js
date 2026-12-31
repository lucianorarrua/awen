// The Library and the chapters of a Book. Nothing is imported: the address chooses what is shown.
// library.html                the Library, ?last=candle names the Book read last and ?palette=… the one it wears
// library.html?book=willows   the chapters of a Book
// library.html?state=…        empty, importing, imported, added, damaged, newer, nospace
// library.html?new=also       Frankenstein was imported: next to the other Books, or to none with ?new=only
(() => {
  const query = new URLSearchParams(location.search);
  const root = document.documentElement;
  const $ = (selector) => document.querySelector(selector);

  // Public-domain books. Durations, progress and the covers are samples made for this prototype.
  // A chapter is [title, minutes], and minutes are null when it is not on the phone. `at` is the chapter being read.
  const BOOKS = {
    willows: {
      title: "The Wind in the Willows", author: "Kenneth Grahame", palette: "heather", done: 56, at: 6, left: 12, cover: ["#2f4a3c", "#cdbf8e"],
      chapters: [["The River Bank", 34], ["The Open Road", 31], ["The Wild Wood", 29], ["Mr. Badger", 33], ["Dulce Domum", 36], ["Mr. Toad", 32], ["The Piper at the Gates of Dawn", 28], ["Toad’s Adventures"], ["Wayfarers All"], ["The Further Adventures of Toad"], ["“Like Summer Tempests Came His Tears”"], ["The Return of Ulysses"]],
    },
    candle: {
      title: "The Chemical History of a Candle", author: "Michael Faraday", done: 7, at: 0, left: 31, cover: ["#5c2a26", "#e0b48c"],
      chapters: [["A Candle: the Flame", 44], ["Brightness of the Flame"], ["Products: Water from the Combustion"], ["Hydrogen in the Candle"], ["Oxygen Present in the Air"], ["Carbon or Charcoal"]],
    },
    gulliver: {
      title: "Travels into Several Remote Nations of the World. In Four Parts. By Lemuel Gulliver, First a Surgeon, and Then a Captain of Several Ships",
      author: "Jonathan Swift", done: 10, at: 0, left: 21, cover: ["#2b3a55", "#c4c7b0"], printed: "Gulliver’s Travels",
      chapters: [["A Voyage to Lilliput", 38], ["A Voyage to Brobdingnag", 41], ["A Voyage to Laputa, Balnibarbi, Luggnagg, Glubbdubdrib, and Japan"], ["A Voyage to the Country of the Houyhnhnms"]],
    },
    // The Book that an import brings. Its cover is white, the hardest case for the dark.
    frankenstein: {
      title: "Frankenstein", author: "Mary Shelley", done: 0, at: null, cover: ["#ffffff", "#8a2b2b"],
      chapters: Array.from({ length: 28 }, (_, i) => [i < 4 ? `Letter ${i + 1}` : `Chapter ${i - 3}`, ...(i < 24 ? [12 + (i * 5) % 9] : [])]),
    },
    // It has no cover, and its first chapter is not on the phone.
    glass: {
      title: "Through the Looking-Glass, and What Alice Found There", author: "Lewis Carroll", done: 0, at: null,
      chapters: [["Looking-Glass House"], ["The Garden of Live Flowers", 22], ["Looking-Glass Insects", 21], ["Tweedledum and Tweedledee", 27], ["Wool and Water"], ["Humpty Dumpty"], ["The Lion and the Unicorn"], ["“It’s my own Invention”"], ["Queen Alice"], ["Shaking"], ["Waking"], ["Which Dreamed it?"]],
    },
  };
  // The two Books whose text the reading screen has.
  const READABLE = ["willows", "candle"];
  const PLAY = '<svg class="icon" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path class="solid" d="M7 4.8v14.4a.6.6 0 0 0 .92.5l11.1-7.2a.6.6 0 0 0 0-1L7.92 4.3A.6.6 0 0 0 7 4.8Z"/></svg>';
  const BACK = '<svg class="icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>';

  // What the address says about the phone goes along to every other page.
  const phone = [...query].filter(([name]) => ["theme", "scale", "read", "bars", "binding", "palette", "last", "new"].includes(name));
  const url = (page, more) => `${page}?${new URLSearchParams([...phone.filter(([name]) => !(name in more) && (page !== "reader.html" || !["binding", "palette", "last"].includes(name))), ...Object.entries(more)])}`;

  const here = (book) => book.chapters.filter(([, minutes]) => minutes).length;
  const count = (book) => (here(book) === book.chapters.length ? `All ${here(book)} chapters here` : `${here(book)} of ${book.chapters.length} chapters here`);
  const progress = (book) => (book.done ? `<span class="heard-line" aria-hidden="true"><i style="width:${book.done}%"></i></span>` : `<span class="heard-line" aria-hidden="true"></span>`);
  const status = (book) => `${book.done ? `${book.done}% heard` : "Not started"} · ${count(book)}`;

  // Stands in for the image inside the package.
  function cover(book) {
    if (!book.cover) return `<span class="cover plain" aria-hidden="true">${book.title[0]}</span>`;
    const [cloth, ink] = book.cover;
    const lines = (book.printed ?? book.title).split(" ").reduce((all, word) => {
      const last = all.at(-1);
      if (last !== undefined && `${last} ${word}`.length <= 11) all[all.length - 1] = `${last} ${word}`;
      else all.push(word);
      return all;
    }, []);
    return `<span class="cover" aria-hidden="true"><svg viewBox="0 0 96 144" font-family="Besley, serif" text-anchor="middle">
      <rect width="96" height="144" fill="${cloth}"/><path d="M7 7h82v130H7zM10 10h76v124H10z" fill="none" stroke="${ink}"/>
      <g fill="${ink}" font-weight="600" font-size="${Math.min(11, 120 / Math.max(...lines.map((line) => line.length)))}">${lines.map((line, i) => `<text x="48" y="${34 + i * 15}">${line}</text>`).join("")}</g>
      <path d="M48 106l9 9-9 9-9-9z" fill="${ink}"/></svg></span>`;
  }

  const id = BOOKS[query.get("book")] ? query.get("book") : null;
  const state = query.get("state");
  // Whether the imported Book is in the Library: "also", next to the others, "only", or null.
  let fresh = query.get("new") ?? (state === "imported" || id === "frankenstein" ? "also" : null);
  // The last Book read goes first, and a new one after those that were read.
  const last = () => (fresh === "only" ? "frankenstein" : BOOKS[query.get("last")] ? query.get("last") : "willows");
  const order = () => (fresh === "only" ? ["frankenstein"] : [last(), ...Object.keys(BOOKS).filter((key) => key !== last() && (fresh || key !== "frankenstein"))]);

  function continueDock(key) {
    const book = BOOKS[key];
    const started = book.at !== null;
    const [chapter] = started ? book.chapters[book.at] : book.chapters.find(([, minutes]) => minutes);
    const verb = started ? "Continue" : "Start";
    // The minutes go first, so that a long chapter title never cuts them off.
    const where = started ? `${book.left} min left · ${chapter}` : chapter;
    // In the list of a Book's chapters, its title is already on the page.
    const [over, main, under] = id ? [verb, chapter, started ? `${book.left} min left` : ""] : [verb, book.title, where];
    const link = READABLE.includes(key) ? `href="${url("reader.html", { book: key })}"` : 'href="#" data-untold';
    $(".foot").innerHTML = `<a ${link}><div><span>${over}</span><b>${main}</b><span>${under}</span></div><div class="play">${PLAY}</div></a>`;
  }

  function library() {
    $(".bar > div").innerHTML = `<h1>Library</h1><button class="action" data-import>Import</button>`;
    $(".shelf").innerHTML = `<ul class="books">${order().map((key) => {
      const book = BOOKS[key];
      return `<li><a href="${url("library.html", { book: key })}">${cover(book)}<div><h2 lang="en">${book.title}</h2><p class="by">${book.author}</p>${progress(book)}<p class="note">${status(book)}</p></div></a></li>`;
    }).join("")}</ul>`;
    continueDock(last());
  }

  function chapters() {
    const book = BOOKS[id];
    $(".bar > div").innerHTML = `<a class="back" href="${url("library.html", {})}">${BACK}Library</a><button class="action" data-import>Import</button>`;
    $(".shelf").innerHTML = `<div class="about-book">${cover(book)}<div><h1 lang="en">${book.title}</h1><p>${book.author}</p>${progress(book)}<p class="note">${status(book)}</p></div></div>
      <ul class="chapters">${book.chapters.map(([title, minutes], i) => {
        const current = i === book.at;
        if (!minutes) return `<li class="absent"><button data-import><b>${title}</b><span class="note">Not on this phone<span class="offer"> · <u>Import</u></span></span></button></li>`;
        const note = current ? `You are here · ${book.left} of ${minutes} min left` : book.at !== null && i < book.at ? `Heard · ${minutes} min` : `${minutes} min`;
        const link = READABLE.includes(id) && i === book.at ? `href="${url("reader.html", { book: id, state: "paused" })}"` : 'href="#" data-untold';
        return `<li${current ? ' class="current" aria-current="true"' : ""}><a ${link}><b>${title}</b><span class="note">${note}</span></a></li>`;
      }).join("")}</ul>`;
    continueDock(id);
  }

  function empty() {
    $(".bar > div").innerHTML = "<h1>Library</h1>";
    $(".shelf").innerHTML = `<div class="empty"><h2>No books yet</h2><p>Books are prepared on your computer. Copy a .awen file to this phone and import it here.</p></div>`;
    $(".foot").innerHTML = '<div class="only"><button data-import>Import a book</button></div>';
  }

  // The panel on top of the dock: one thing at a time.
  // Its keys are what they say and what they do: "close", "import", or open the Book of that name.
  const FILE = "frankenstein.awen";
  const CLOSE = ["Close", "close"];
  const PANELS = {
    importing: { title: `Importing ${FILE}`, text: "", keys: [["Cancel", "close"]] },
    imported: { title: "Frankenstein is in your Library", text: "24 chapters added.", keys: [CLOSE, ["Open", "frankenstein"]] },
    damaged: { title: `${FILE} could not be imported`, text: "It is damaged, or it is not a Book Package. Your Library has not changed.", keys: [CLOSE, ["Choose another file", "import"]] },
    newer: { title: `${FILE} needs a newer awen`, text: "Update awen, then import it again. Your Library has not changed.", keys: [CLOSE] },
    nospace: { title: "Not enough space on this phone", text: "This package needs 640 MB and 210 MB are free. Your Library has not changed.", keys: [CLOSE, ["Try again", "import"]] },
    added: { title: "The Wind in the Willows was updated", text: "2 added and 1 replaced. You are still at your place.", keys: [CLOSE, ["Open", "willows"]] },
    untold: { title: "Not in this prototype", text: "It has the text of one chapter of The Wind in the Willows and one of The Chemical History of a Candle.", keys: [CLOSE] },
  };
  let timer = 0;
  function show(name) {
    clearInterval(timer);
    const panel = $(".panel"), what = PANELS[name];
    panel.hidden = !what;
    for (const button of document.querySelectorAll("button[data-import]")) button.disabled = name === "importing";
    if (!what) return;
    panel.innerHTML = `<div class="why"><p><strong>${what.title}</strong>${what.text}</p></div>${name === "importing" ? '<progress max="100" aria-label="Imported"></progress><p class="share note"></p>' : ""}<div class="keys">${what.keys.map(([label, does]) => `<button data-does="${does}">${label}</button>`).join("")}</div>`;
    for (const button of panel.querySelectorAll("button")) {
      const { does } = button.dataset;
      button.onclick = () => {
        if (BOOKS[does]) location.href = url("library.html", { book: does });
        else show(does === "import" ? "importing" : null);
      };
    }
    $(".announce").textContent = `${what.title}. ${what.text}`;
    if (name !== "importing") return;
    let done = 40;
    const step = () => {
      $(".panel progress").value = done;
      $(".share").textContent = `${done}% of 640 MB`;
    };
    step();
    // ?state=importing stays where it is, to be looked at. An import started here runs to its end.
    if (state !== "importing") timer = setInterval(() => (done >= 100 ? arrive() : ((done += 4), step())), 200);
  }

  // The Book appears in the list once it is all in.
  function arrive() {
    fresh = fresh === "only" || (state === "empty" && !id) ? "only" : "also";
    draw();
    show("imported");
  }
  function draw() {
    // The links of the page keep the Book that was imported.
    if (fresh && !phone.some(([name]) => name === "new")) phone.push(["new", fresh]);
    if (id) chapters();
    else if (state === "empty" && !fresh) empty();
    else library();
  }

  root.dataset.binding = query.get("binding") || "ruled";
  // The Palette of the last Book read, so that coming back from it does not change the color.
  root.dataset.palette = query.get("palette") || (state !== "empty" && BOOKS[last()].palette) || "oxblood";
  if (query.get("theme")) root.dataset.theme = query.get("theme");
  if (query.has("bars")) {
    const sideways = innerWidth > innerHeight;
    for (const [side, size] of Object.entries({ top: 28, bottom: 24, left: sideways ? 36 : 0 })) root.style.setProperty(`--inset-${side}`, `${size}px`);
  }
  draw();
  addEventListener("click", (event) => {
    const touched = event.target.closest("[data-import], [data-untold]");
    if (!touched) return;
    event.preventDefault();
    show(touched.hasAttribute("data-import") ? "importing" : "untold");
  });
  // Escape does what Back does on the phone: it closes the panel, then goes from a Book to the list.
  addEventListener("keydown", ({ key }) => {
    if (key !== "Escape") return;
    if (!$(".panel").hidden && !$(".panel progress")) show(null);
    else if (id) location.href = url("library.html", {});
  });
  const measure = new ResizeObserver(() => {
    for (const part of ["dock", "panel"]) root.style.setProperty(`--${part}-height`, `${$(`.${part}`).offsetHeight}px`);
  });
  measure.observe($(".dock"));
  measure.observe($(".panel"));
  if (PANELS[state]) show(state);
})();
