// The Library and the chapters of a Book. Nothing is imported or deleted: the address chooses what is shown.
// library.html                the Library, ?last=candle names the Book read last and ?palette=… the one it wears
// library.html?book=willows   the chapters of a Book
// library.html?state=…        empty, importing, imported, added, twin, damaged, newer, nospace, interrupted, interrupted-empty;
//                             waiting, finished and chapter-gone, for the last Book or the one in ?book; delete, delete-chapter and delete-book, with ?book
// library.html?new=also       which Books there are: also Frankenstein, only it, or twin, with two of the same title. ?gone=… names those deleted
// library.html?playing        the voice goes on in the last Book
(() => {
  const query = new URLSearchParams(location.search);
  const root = document.documentElement;
  const $ = (selector) => document.querySelector(selector);

  // Public-domain books. Durations, progress and the covers are samples made for this prototype.
  // A chapter is [title, minutes, MB], or only its title when it is not on the phone. `at` is the chapter of the reading position,
  // `left` its minutes left, and `ended` says that it was heard to its end.
  const BOOKS = {
    willows: {
      title: "The Wind in the Willows", author: "Kenneth Grahame", palette: "heather", done: 56, at: 6, left: 12, cover: ["#2f4a3c", "#cdbf8e"],
      chapters: [["The River Bank", 34, 28], ["The Open Road", 31, 26], ["The Wild Wood", 29, 26], ["Mr. Badger", 33, 27], ["Dulce Domum", 36, 30], ["Mr. Toad", 32, 26], ["The Piper at the Gates of Dawn", 28, 23], ["Toad’s Adventures"], ["Wayfarers All"], ["The Further Adventures of Toad"], ["“Like Summer Tempests Came His Tears”"], ["The Return of Ulysses"]],
    },
    candle: {
      title: "The Chemical History of a Candle", author: "Michael Faraday", done: 7, at: 0, left: 31, cover: ["#5c2a26", "#e0b48c"],
      chapters: [["A Candle: the Flame", 44, 37], ["Brightness of the Flame"], ["Products: Water from the Combustion"], ["Hydrogen in the Candle"], ["Oxygen Present in the Air"], ["Carbon or Charcoal"]],
    },
    gulliver: {
      title: "Travels into Several Remote Nations of the World. In Four Parts. By Lemuel Gulliver, First a Surgeon, and Then a Captain of Several Ships",
      author: "Jonathan Swift", done: 10, at: 0, left: 21, cover: ["#2b3a55", "#c4c7b0"], printed: "Gulliver’s Travels",
      chapters: [["A Voyage to Lilliput", 38, 32], ["A Voyage to Brobdingnag", 41, 34], ["A Voyage to Laputa, Balnibarbi, Luggnagg, Glubbdubdrib, and Japan"], ["A Voyage to the Country of the Houyhnhnms"]],
    },
    // It has no cover, and its first chapter is not on the phone.
    glass: {
      title: "Through the Looking-Glass, and What Alice Found There", author: "Lewis Carroll", done: 0, at: null,
      chapters: [["Looking-Glass House"], ["The Garden of Live Flowers", 22, 18], ["Looking-Glass Insects", 21, 17], ["Tweedledum and Tweedledee", 27, 22], ["Wool and Water"], ["Humpty Dumpty"], ["The Lion and the Unicorn"], ["“It’s my own Invention”"], ["Queen Alice"], ["Shaking"], ["Waking"], ["Which Dreamed it?"]],
    },
    // The Book that an import brings. Its cover is white, the hardest case for the dark.
    frankenstein: {
      title: "Frankenstein", author: "Mary Shelley", done: 0, at: null, cover: ["#ffffff", "#8a2b2b"],
      chapters: Array.from({ length: 28 }, (_, i) => [i < 4 ? `Letter ${i + 1}` : `Chapter ${i - 3}`, ...(i < 24 ? [28 + (i * 5) % 9, Math.round((28 + (i * 5) % 9) * 640 / 765)] : [])]),
    },
    // Two Books with the same title and author, and different text.
    alice: {
      title: "Alice’s Adventures in Wonderland", author: "Lewis Carroll", done: 14, at: 1, left: 4, cover: ["#4a3a5e", "#d8c48a"], printed: "Alice in Wonderland",
      chapters: [["Down the Rabbit-Hole", 14, 12], ["The Pool of Tears", 13, 11], ["A Caucus-Race and a Long Tale", 12, 10], ["The Rabbit Sends in a Little Bill"], ["Advice from a Caterpillar"], ["Pig and Pepper"], ["A Mad Tea-Party"], ["The Queen’s Croquet-Ground"], ["The Mock Turtle’s Story"], ["The Lobster Quadrille"], ["Who Stole the Tarts?"], ["Alice’s Evidence"]],
    },
    alice2: {
      title: "Alice’s Adventures in Wonderland", author: "Lewis Carroll", done: 0, at: null, cover: ["#7a4a2c", "#ecd9b0"], printed: "Alice in Wonderland",
      chapters: [["Down the Rabbit-Hole", 14, 12], ["The Pool of Tears", 13, 11], ["A Caucus-Race and a Long Tale"], ["The Rabbit Sends in a Little Bill"], ["Advice from a Caterpillar"], ["Pig and Pepper"], ["A Mad Tea-Party"], ["The Queen’s Croquet-Ground"], ["The Mock Turtle’s Story"], ["The Lobster Quadrille"], ["Who Stole the Tarts?"], ["Alice’s Evidence"]],
    },
  };
  for (const book of Object.values(BOOKS)) book.chapters = book.chapters.map(([title, minutes = 31, mb = 26], i) => ({ title, minutes, mb, here: book.chapters[i].length > 1 }));
  // The one chapter of each Book whose text the reading screen has.
  const READABLE = { willows: 6, candle: 0 };
  const PLAY = '<svg class="icon" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path class="solid" d="M7 4.8v14.4a.6.6 0 0 0 .92.5l11.1-7.2a.6.6 0 0 0 0-1L7.92 4.3A.6.6 0 0 0 7 4.8Z"/></svg>';
  const BACK = '<svg class="icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>';

  // What the address says about the phone goes along to every other page.
  const phone = [...query].filter(([name]) => ["theme", "scale", "read", "bars", "binding", "palette", "last", "new", "gone", "playing"].includes(name));
  // ?state=waiting, finished and chapter-gone change one Book, so only the pages that show it as such get it: its own, and the list when it is the last one.
  let changed = null;
  const url = (page, more) => `${page}?${new URLSearchParams([...phone.filter(([name]) => !(name in more) && (page !== "reader.html" || !["binding", "palette", "last"].includes(name))), ...(page === "library.html" && changed && (more.book ?? last()) === changed ? [["state", state]] : []), ...Object.entries(more)])}`;

  function keep(name, value) {
    const known = phone.findIndex(([other]) => other === name);
    if (known >= 0) phone.splice(known, 1);
    if (value) phone.push([name, value]);
  }

  const here = (book) => book.chapters.filter((chapter) => chapter.here).length;
  const count = (book) => (here(book) === book.chapters.length ? `All ${here(book)} chapters here` : `${here(book)} of ${book.chapters.length} chapters here`);
  const progress = (book) => (book.done ? `<span class="heard-line" aria-hidden="true"><i style="width:${book.done}%"></i></span>` : `<span class="heard-line" aria-hidden="true"></span>`);
  const finished = (book) => book.ended && book.at === book.chapters.length - 1;
  const heard = (book, i) => book.at !== null && (i < book.at || (i === book.at && !!book.ended));
  const mb = (book) => book.chapters.reduce((sum, chapter) => sum + (chapter.here ? chapter.mb : 0), 0);
  const status = (book) => `${finished(book) ? "Finished" : book.done ? `${book.done}% heard` : "Not started"} · ${count(book)}`;

  // In the dark a cover keeps 65% of its brightness, and a light one less, down to 25%: DESIGN.md has the formula.
  // The app takes the mean of the whole image; here the color of the cloth stands in for it.
  function dim(cloth) {
    const mean = [1, 3, 5].map((i) => parseInt(cloth.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const grey = mean <= 0.0031308 ? mean * 12.92 : 1.055 * mean ** (1 / 2.4) - 0.055;
    return Math.min(0.65, 0.25 / grey).toFixed(3);
  }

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
    return `<span class="cover" style="--dim: ${dim(cloth)}" aria-hidden="true"><svg viewBox="0 0 96 144" font-family="Besley, serif" text-anchor="middle">
      <rect width="96" height="144" fill="${cloth}"/><path d="M7 7h82v130H7zM10 10h76v124H10z" fill="none" stroke="${ink}"/>
      <g fill="${ink}" font-weight="600" font-size="${Math.min(11, 120 / Math.max(...lines.map((line) => line.length)))}">${lines.map((line, i) => `<text x="48" y="${34 + i * 15}">${line}</text>`).join("")}</g>
      <path d="M48 106l9 9-9 9-9-9z" fill="${ink}"/></svg></span>`;
  }

  const state = query.get("state");
  let id = BOOKS[query.get("book")] ? query.get("book") : null;
  // The Books on the phone, in the order they were imported.
  const SHELF = ["willows", "candle", "gulliver", "glass"];
  const SETS = { all: SHELF, also: [...SHELF, "frankenstein"], only: ["frankenstein"], twin: ["willows", "alice", "alice2"], none: [] };
  const set = [query.get("new"), { empty: "none", "interrupted-empty": "none", imported: "also", twin: "twin" }[state], { frankenstein: "also", alice: "twin", alice2: "twin" }[id]].find((name) => SETS[name]) ?? "all";
  if (["also", "only", "twin"].includes(set)) keep("new", set);
  let books = SETS[set].filter((key) => !(query.get("gone") ?? "").split(",").includes(key));
  if (!books.includes(id)) id = null;
  // The last Book read goes first, and those never read after the ones that were, in the order they were imported.
  const last = () => [query.get("last"), "willows", ...books.filter((key) => BOOKS[key].at !== null), ...books].find((key) => books.includes(key));
  const order = () => [last(), ...books.filter((key) => key !== last() && BOOKS[key].at !== null), ...books.filter((key) => key !== last() && BOOKS[key].at === null)];
  // Books with the same title and author are told apart by a number, while there is more than one.
  function edition(key) {
    const same = books.filter((other) => BOOKS[other].title === BOOKS[key].title && BOOKS[other].author === BOOKS[key].author);
    return same.length > 1 ? `Edition ${same.indexOf(key) + 1}` : "";
  }
  const byline = (key) => `<p class="by">${BOOKS[key].author}</p>${edition(key) && `<p class="note edition">${edition(key)}</p>`}`;

  // ?state=waiting and finished: the Book was heard up to a missing chapter, or whole. chapter-gone: the one of its place was deleted.
  function advance(book) {
    if (state === "chapter-gone") {
      if (book.at !== null) book.chapters[book.at].here = false;
      return;
    }
    const minutes = (to) => book.chapters.slice(0, to).reduce((sum, chapter) => sum + chapter.minutes, 0);
    const all = book.at === null ? minutes() : (minutes(book.at + 1) - book.left) / (book.done / 100);
    if (state === "finished") for (const chapter of book.chapters) chapter.here = true;
    const missing = book.chapters.findIndex((chapter, i) => i > (book.at ?? 0) && !chapter.here);
    book.at = (missing < 0 ? book.chapters.length : missing) - 1;
    book.ended = true;
    book.done = finished(book) ? 100 : Math.round((100 * minutes(book.at + 1)) / all);
  }
  let voice = query.has("playing");
  let deleting = false; // The Book page is choosing what to delete.

  function dock(key) {
    const book = BOOKS[key];
    const first = book.chapters.findIndex((chapter) => chapter.here);
    // Where the author is not in sight, the edition goes with the title.
    const which = (words) => [words, edition(key)].filter(Boolean).join(" · ");
    if (deleting) {
      $(".foot").innerHTML = `<div class="all"><div><span>${which("All chapters")}</span><b>${book.title}</b><span>${mb(book)} MB</span></div><button class="play" data-delete="all">Delete</button></div>`;
      return;
    }
    // Where the voice goes from here.
    const next = book.at === null || finished(book) ? first : book.at + (book.ended ? 1 : 0);
    const chapter = book.chapters[next];
    // A missing chapter is never skipped: the dock offers to import it.
    if (!chapter.here) {
      const lost = book.ended ? "Next chapter" : "Your chapter"; // The one that holds the place is not the next one.
      const [over, main, under] = id ? [lost, chapter.title, "Not on this phone"] : [which(`${lost}${book.ended ? "" : " is"} not on this phone`), book.title, chapter.title];
      $(".foot").innerHTML = `<button data-import="${key}/${next}"><div><span>${over}</span><b>${main}</b><span>${under}</span></div><div class="play">Import</div></button>`;
      return;
    }
    const left = `${book.ended ? chapter.minutes : book.left} min left`;
    // The minutes go first, so that a long chapter title never cuts them off. In the list of a Book's chapters, its title is already on the page.
    const [over, main, under] = finished(book) ? (id ? ["Start again", chapter.title, ""] : [which("Finished"), book.title, "Start again"])
      : book.at === null ? (id ? ["Start", chapter.title, ""] : [which("Start"), book.title, chapter.title])
      : id ? ["Continue", chapter.title, left] : [which("Continue"), book.title, `${left} · ${chapter.title}`];
    const link = READABLE[key] === next ? `href="${url("reader.html", { book: key })}"` : 'href="#" data-untold';
    $(".foot").innerHTML = `<a ${link}><div><span>${over}</span><b>${main}</b><span>${under}</span></div><div class="play">${PLAY}</div></a>`;
  }

  function library() {
    $(".bar > div").innerHTML = `<h1>Library</h1><button class="action" data-import>Import</button>`;
    $(".shelf").innerHTML = `<ul class="books">${order().map((key) => {
      const book = BOOKS[key];
      return `<li><a href="${url("library.html", { book: key })}">${cover(book)}<div><h2 lang="en">${book.title}</h2>${byline(key)}${progress(book)}<p class="note">${status(book)}</p></div></a></li>`;
    }).join("")}</ul>`;
    dock(last());
  }

  function chapters() {
    const book = BOOKS[id];
    $(".bar > div").innerHTML = `<a class="back" href="${url("library.html", {})}">${BACK}Library</a>${deleting ? '<button class="action" data-done>Done</button>' : '<button class="action" data-import>Import</button>'}`;
    const rows = book.chapters.map(({ title, minutes, mb, here }, i) => {
      const row = (tag, note) => `<${tag}><b>${title}</b><span class="note">${note}</span></${tag.split(" ")[0]}>`;
      const current = i === book.at && !book.ended && here;
      if (!here) return `<li class="absent">${deleting ? row("div", "Not on this phone") : row(`button data-import="${id}/${i}"`, `${heard(book, i) ? "Heard · " : ""}Not on this phone<span class="offer"> · <u>Import</u></span>`)}</li>`;
      const link = READABLE[id] === i ? `href="${url("reader.html", { book: id, state: "paused" })}"` : 'href="#" data-untold';
      const note = current ? `You are here · ${book.left} of ${minutes} min left` : heard(book, i) ? `Heard · ${minutes} min` : `${minutes} min`;
      return `<li${current ? ' class="current" aria-current="true"' : ""}>${deleting ? row(`button data-delete="${i}"`, `${minutes} min · ${mb} MB · <u>Delete</u>`) : row(`a ${link}`, note)}</li>`;
    });
    $(".shelf").innerHTML = `<div class="about-book">${cover(book)}<div><h1 lang="en">${book.title}</h1>${byline(id)}${progress(book)}<p class="note">${status(book)}</p></div></div>
      <ul class="chapters">${rows.join("")}</ul>${deleting ? "" : '<button class="remove" data-choose><u>Delete from this phone</u></button>'}`;
    dock(id);
  }

  function empty() {
    $(".bar > div").innerHTML = "<h1>Library</h1>";
    $(".shelf").innerHTML = `<div class="empty"><h2>No books yet</h2><p>Books are prepared on your computer. Copy a .awen file to this phone and import it here.</p></div>`;
    $(".foot").innerHTML = '<div class="only"><button data-import>Import a book</button></div>';
  }

  // The panel on top of the dock: one thing at a time.
  // Its keys are what they say and what they do: "close", "import", "delete", or open the Book of that name.
  const FILE = "frankenstein.awen";
  const CLOSE = ["Close", "close"];
  const PANELS = {
    importing: { title: `Importing ${FILE}`, text: "", keys: [["Cancel", "close"]] },
    imported: { title: "Frankenstein is in your Library", text: "24 chapters added.", keys: [CLOSE, ["Open", "frankenstein"]] },
    damaged: { title: `${FILE} could not be imported`, text: "It is damaged, or it is not a Book Package. Your Library has not changed.", keys: [CLOSE, ["Choose another file", "import"]] },
    newer: { title: `${FILE} needs a newer awen`, text: "Update awen, then import it again. Your Library has not changed.", keys: [CLOSE] },
    nospace: { title: "Not enough space on this phone", text: "This package needs 640 MB and 210 MB are free. Your Library has not changed.", keys: [CLOSE, ["Try again", "import"]] },
    added: { title: "The Wind in the Willows was updated", text: "2 added and 1 replaced. You are still at your place.", keys: [CLOSE, ["Open", "willows"]] },
    twin: { title: "Another “Alice’s Adventures in Wonderland” is in your Library", text: "2 chapters added. Its text is different from the one you had, so it is a separate book. The other one has not changed.", keys: [CLOSE, ["Open", "alice2"]] },
    interrupted: { title: `${FILE} was not imported`, text: "awen was closed before it finished. Your Library has not changed.", keys: [CLOSE, ["Choose the file again", "import"]] },
    untold: { title: "Not in this prototype", text: "It has the text of one chapter of The Wind in the Willows and one of The Chemical History of a Candle.", keys: [CLOSE] },
  };
  PANELS["interrupted-empty"] = PANELS.interrupted;
  let timer = 0;
  let bringing = null; // The [Book, chapter] that the import playing brings, or null for Frankenstein.
  let asked = null; // What the open confirmation deletes: a chapter, or "all".
  let source = -1; // Which control started the import, to give the focus back to it.
  const controls = () => [...document.querySelectorAll(":is(.bar, .shelf, .foot) :is(a, button)")];
  function show(name, what = PANELS[name]) {
    clearInterval(timer);
    const panel = $(".panel");
    if (name !== "delete") asked = null;
    if (name === "importing" && bringing) what = { ...what, title: `Importing ${bringing[0]}.awen` };
    panel.setAttribute("aria-label", name === "delete" ? "Delete" : "Import");
    panel.hidden = !what;
    for (const button of document.querySelectorAll("button[data-import]")) button.disabled = name === "importing";
    // Nothing is deleted while something comes in.
    if ($(".remove")) $(".remove").disabled = name === "importing";
    // One "Delete" at a time: the one of the whole Book goes while a question is open.
    if ($(".all .play")) $(".all .play").disabled = name === "delete";
    if (!what) source = -1;
    if (!what) return;
    panel.innerHTML = `<div class="why" tabindex="-1"><p><strong>${what.title}</strong>${what.text}</p></div>${name === "importing" ? '<progress max="100" aria-label="Imported"></progress><p class="share note"></p>' : ""}<div class="keys">${what.keys.map(([label, does]) => `<button data-does="${does}">${label}</button>`).join("")}</div>`;
    for (const button of panel.querySelectorAll("button")) {
      const { does } = button.dataset;
      button.onclick = () => {
        if (does === "delete") remove();
        else if (does === "close") dismiss();
        else if (BOOKS[does] && does === id) dismiss();
        else if (BOOKS[does]) location.href = url("library.html", { book: does });
        else bring(null);
      };
    }
    $(".announce").textContent = `${what.title}. ${what.text}`;
    if (name !== "importing") return;
    let done = 40;
    const size = bringing ? BOOKS[bringing[0]].chapters[bringing[1]].mb : 640;
    const step = () => {
      $(".panel progress").value = done;
      $(".share").textContent = `${done}% of ${size} MB`;
    };
    step();
    // ?state=importing stays where it is, to be looked at. An import started here runs to its end.
    if (state !== "importing") timer = setInterval(() => (done >= 100 ? arrive() : ((done += 4), step())), 200);
  }

  // `what` is "willows/7" for a missing chapter; anything else brings Frankenstein.
  function bring(what) {
    bringing = what ? what.split("/") : null;
    const from = controls().indexOf(document.activeElement);
    if (from >= 0) source = from;
    show("importing");
    $(".panel button").focus();
  }
  // What was imported appears once it is all in.
  function arrive() {
    // The focus goes from "Cancel" to the result, and stays where it is if the reader moved on.
    const inside = $(".panel").contains(document.activeElement), at = controls().indexOf(document.activeElement);
    land();
    if (inside) $(".panel .why").focus();
    else if (at >= 0) controls()[at]?.focus({ preventScroll: true });
  }
  function land() {
    if (!bringing) {
      if (!books.includes("frankenstein")) books = [...books, "frankenstein"];
      if (set !== "twin") keep("new", ["none", "only"].includes(set) ? "only" : "also");
      draw();
      show("imported");
      return;
    }
    const [key, i] = bringing;
    BOOKS[key].chapters[i].here = true;
    if (key === changed) changed = null;
    draw();
    show("added", { title: `${BOOKS[key].title} was updated`, text: `1 chapter added.${BOOKS[key].at === null ? "" : " You are still at your place."}`, keys: [CLOSE, ["Open", key]] });
  }

  // Deleting is always confirmed, one chapter at a time or the whole Book. The last chapter on the phone is the whole Book.
  function ask(what) {
    const book = BOOKS[id];
    const whole = what === "all" || here(book) === 1;
    const chapter = book.chapters[what];
    const current = Number(what) === book.at;
    const kept = book.at === null ? "You can import it again." : "Your place is kept if you import it again.";
    const stops = voice && id === last() && (whole || current) ? " The voice will stop." : "";
    show("delete", {
      title: `Delete “${whole ? book.title : chapter.title}”${whole && edition(id) ? `, ${edition(id)}` : ""}?`,
      text: whole ? `It frees ${mb(book)} MB. ${kept}${stops}` : `It frees ${chapter.mb} MB. You can import it again.${current ? " Your place is kept." : ""}${stops}`,
      keys: [["Keep", "close"], ["Delete", "delete"]],
    });
    asked = what;
    $(".panel button").focus();
  }
  function remove() {
    const book = BOOKS[id], what = asked;
    let gone = [book.title, edition(id)].filter(Boolean).join(", "), near;
    if (id === last() && (what === "all" || here(book) === 1 || Number(what) === book.at)) voice = false;
    if (what === "all" || here(book) === 1) {
      const place = order().indexOf(id);
      if (id === last()) for (const name of ["last", "palette", "playing"]) keep(name, null);
      keep("gone", [...(query.get("gone") ?? "").split(",").filter(Boolean), id].join());
      books = books.filter((key) => key !== id);
      id = null;
      deleting = false;
      history.replaceState(null, "", url("library.html", {}));
      draw();
      dress();
      scrollTo(0, 0);
      near = document.querySelectorAll(".books a")[Math.min(place, books.length - 1)] ?? $(".only button");
    } else {
      gone = book.chapters[what].title;
      book.chapters[what].here = false;
      draw();
      const rest = [...document.querySelectorAll(".chapters [data-delete]")];
      near = rest.find((button) => Number(button.dataset.delete) > Number(what)) ?? rest.at(-1);
    }
    show(null);
    near.focus();
    $(".announce").textContent = `${gone} was deleted from this phone.`;
  }
  // Closing the panel goes back to what asked for it.
  function dismiss() {
    const from = asked, back = source;
    show(null);
    if (from !== null) $(`[data-delete="${from}"]`).focus();
    else controls()[back]?.focus({ preventScroll: true });
  }
  function choose(on) {
    deleting = on;
    show(null);
    chapters();
    $(on ? "[data-done]" : ".remove").focus({ preventScroll: true });
  }
  function draw() {
    if (id) chapters();
    else if (books.length) library();
    else empty();
  }
  // The Palette of the last Book read, so that coming back from it does not change the color.
  function dress() {
    const chosen = phone.find(([name]) => name === "palette");
    root.dataset.palette = chosen?.[1] || BOOKS[last()]?.palette || "oxblood";
  }

  root.dataset.binding = query.get("binding") || "ruled";
  dress();
  if (query.get("theme")) root.dataset.theme = query.get("theme");
  if (query.has("bars")) {
    const sideways = innerWidth > innerHeight;
    for (const [side, size] of Object.entries({ top: 28, bottom: 24, left: sideways ? 36 : 0 })) root.style.setProperty(`--inset-${side}`, `${size}px`);
  }
  if (["waiting", "finished", "chapter-gone"].includes(state) && books.length) {
    changed = id ?? last();
    advance(BOOKS[changed]);
  }
  deleting = !!id && ["delete", "delete-chapter", "delete-book"].includes(state);
  draw();
  addEventListener("click", (event) => {
    const touched = event.target.closest("[data-import], [data-untold], [data-choose], [data-done], [data-delete]");
    if (!touched) return;
    event.preventDefault();
    if ("import" in touched.dataset) bring(touched.dataset.import);
    else if ("untold" in touched.dataset) show("untold");
    else if ("delete" in touched.dataset) ask(touched.dataset.delete);
    else choose("choose" in touched.dataset);
  });
  // Escape does what Back does on the phone: it closes the panel, then ends the choice of what to delete, then goes from a Book to the list.
  addEventListener("keydown", ({ key }) => {
    if (key !== "Escape") return;
    if (!$(".panel").hidden && !$(".panel progress")) dismiss();
    else if (deleting) choose(false);
    else if (id) location.href = url("library.html", {});
  });
  const measure = new ResizeObserver(() => {
    for (const part of ["dock", "panel"]) root.style.setProperty(`--${part}-height`, `${$(`.${part}`).offsetHeight}px`);
  });
  measure.observe($(".dock"));
  measure.observe($(".panel"));
  if (PANELS[state]) show(state);
  if (deleting && state === "delete-book") ask("all");
  if (deleting && state === "delete-chapter") ask(String(BOOKS[id].chapters.findIndex((chapter, i) => chapter.here && i >= Math.min(2, here(BOOKS[id]) - 1))));
})();
