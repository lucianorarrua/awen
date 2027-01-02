---
name: awen
description: An audiobook reader for language learners, where the sentence being spoken turns over like the reverse of a woven blanket.
colors:
  heather-light-ground: "#e6c6d2"
  heather-light-ink: "#43163a"
  heather-light-quiet: "#8a5377"
  heather-light-rule: "#d0a5b7"
  heather-light-voice: "#17494a"
  heather-light-edge: "#17494a"
  heather-light-voice-ink: "#d9eadb"
  heather-light-voice-quiet: "#8fb8b0"
  heather-light-voice-aside: "#b9d6cb"
  heather-light-dock: "#17494a"
  heather-light-dock-ink: "#d9eadb"
  heather-light-unheard: "#2f6765"
  heather-light-heard: "#efc4d5"
  heather-light-lit: "#efc4d5"
  heather-light-press: "#e6c6d2"
  heather-light-press-ink: "#43163a"
  heather-dark-ground: "#0e2a2b"
  heather-dark-ink: "#b4cbbd"
  heather-dark-quiet: "#5f8583"
  heather-dark-rule: "#1f4343"
  heather-dark-voice: "#54264a"
  heather-dark-edge: "#65375a"
  heather-dark-voice-ink: "#f0cfdd"
  heather-dark-voice-quiet: "#b583a4"
  heather-dark-voice-aside: "#d9b0c5"
  heather-dark-dock: "#0a1f20"
  heather-dark-dock-ink: "#a9c2b4"
  heather-dark-unheard: "#234c4c"
  heather-dark-heard: "#87587a"
  heather-dark-lit: "#c78cab"
  heather-dark-press: "#54264a"
  heather-dark-press-ink: "#f0cfdd"
  oxblood-light-ground: "#c8ddd7"
  oxblood-light-ink: "#431a22"
  oxblood-light-quiet: "#80535a"
  oxblood-light-rule: "#a3bfb8"
  oxblood-light-voice: "#f2b9a4"
  oxblood-light-edge: "#d89e8e"
  oxblood-light-voice-ink: "#431a22"
  oxblood-light-voice-quiet: "#7d3f42"
  oxblood-light-voice-aside: "#5a2a30"
  oxblood-light-dock: "#5a1f2b"
  oxblood-light-dock-ink: "#d5e8e2"
  oxblood-light-unheard: "#8f5059"
  oxblood-light-heard: "#f2b9a4"
  oxblood-light-lit: "#f2b9a4"
  oxblood-light-press: "#f2b9a4"
  oxblood-light-press-ink: "#431a22"
  oxblood-dark-ground: "#27131a"
  oxblood-dark-ink: "#d3b7b0"
  oxblood-dark-quiet: "#92706f"
  oxblood-dark-rule: "#47272e"
  oxblood-dark-voice: "#3b1c25"
  oxblood-dark-edge: "#5c303c"
  oxblood-dark-voice-ink: "#a5d3c8"
  oxblood-dark-voice-quiet: "#7fa79e"
  oxblood-dark-voice-aside: "#d3b7b0"
  oxblood-dark-dock: "#1c0c12"
  oxblood-dark-dock-ink: "#c3a49e"
  oxblood-dark-unheard: "#5a3a40"
  oxblood-dark-heard: "#5b867d"
  oxblood-dark-lit: "#9ccabf"
  oxblood-dark-press: "#2c4a43"
  oxblood-dark-press-ink: "#b4d6cd"
typography:
  chapter-title:
    fontFamily: "Besley, serif"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: "34px"
    letterSpacing: "-0.015em"
  chapter-note:
    fontFamily: "Besley, serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  reading:
    fontFamily: "Besley, serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: "28px"
  translation:
    fontFamily: "Besley, serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: "26px"
    fontVariation: "italic"
  end-title:
    fontFamily: "Besley, serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: "28px"
  end-text:
    fontFamily: "Besley, serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "23px"
  notice:
    fontFamily: "Besley, serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "20px"
  choice:
    fontFamily: "Besley, serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: "20px"
  card-word:
    fontFamily: "Besley, serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: "28px"
  card-sound:
    fontFamily: "Noto Serif, serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "24px"
  card-meaning:
    fontFamily: "Besley, serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: "24px"
    fontVariation: "italic"
  control-value:
    fontFamily: "Besley, serif"
    fontSize: "18px"
    fontWeight: 500
    lineHeight: "28px"
    fontFeature: "tnum, lnum"
  control-label:
    fontFamily: "Besley, serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "18px"
  bar:
    fontFamily: "Besley, serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "18px"
    fontFeature: "tnum, lnum"
rounded:
  none: "0px"
  box: "2px"
  press: "4px"
spacing:
  control-gap: "6px"
  sentence: "12px"
  text-start: "14px"
  text-end: "12px"
  large-margin: "16px"
  paragraph: "24px"
  chapter-text: "36px"
  side-column: "48px"
  target: "48px"
  top-bar: "56px"
  control: "64px"
  chapter-top: "72px"
  side-dock: "168px"
components:
  settings-panel:
    backgroundColor: "{colors.heather-dark-voice}"
    textColor: "{colors.heather-dark-voice-ink}"
    typography: "{typography.notice}"
    padding: "0 18px 12px"
  text-size:
    textColor: "{colors.heather-dark-voice-ink}"
    height: "48px"
  spoken-sentence:
    backgroundColor: "{colors.heather-dark-voice}"
    textColor: "{colors.heather-dark-voice-ink}"
    typography: "{typography.reading}"
    padding: "12px 12px 12px 14px"
  sentence:
    backgroundColor: "{colors.heather-dark-ground}"
    textColor: "{colors.heather-dark-ink}"
    typography: "{typography.reading}"
    padding: "12px 12px 12px 14px"
  play-button:
    backgroundColor: "{colors.heather-dark-press}"
    textColor: "{colors.heather-dark-press-ink}"
    rounded: "{rounded.press}"
    width: "88px"
    height: "64px"
  dock-control:
    backgroundColor: "{colors.heather-dark-dock}"
    textColor: "{colors.heather-dark-dock-ink}"
    typography: "{typography.control-value}"
    rounded: "{rounded.press}"
    height: "64px"
  dock-control-active:
    backgroundColor: "{colors.heather-dark-dock}"
    textColor: "{colors.heather-dark-lit}"
    typography: "{typography.control-value}"
    rounded: "{rounded.press}"
    height: "64px"
  choice:
    backgroundColor: "{colors.heather-dark-voice}"
    textColor: "{colors.heather-dark-voice-ink}"
    typography: "{typography.choice}"
    height: "48px"
  choice-chosen:
    backgroundColor: "{colors.heather-dark-ground}"
    textColor: "{colors.heather-dark-ink}"
    typography: "{typography.choice}"
    height: "48px"
  word-card:
    backgroundColor: "{colors.heather-dark-voice}"
    textColor: "{colors.heather-dark-voice-ink}"
    typography: "{typography.card-meaning}"
    padding: "12px 12px 12px 18px"
  word-looked-up:
    backgroundColor: "{colors.heather-dark-voice}"
    textColor: "{colors.heather-dark-voice-ink}"
    typography: "{typography.reading}"
  notice:
    backgroundColor: "{colors.heather-dark-voice}"
    textColor: "{colors.heather-dark-voice-ink}"
    typography: "{typography.notice}"
    height: "48px"
    padding: "6px 16px"
  top-bar:
    backgroundColor: "{colors.heather-dark-ground}"
    textColor: "{colors.heather-dark-ink}"
    typography: "{typography.bar}"
    height: "56px"
---

# Design System: awen

This is the visual reference for the Android app (`apps/android/`, Kotlin and Jetpack Compose). It was designed as mobile web: `design/library.html` and `design/reader.html` show it working, and the browser prototype itself is never shipped. 1px there is 1dp here, and 1rem is 16sp. The reading screen with its word card and its settings, and the Library, are designed so far. What each screen does is in `.impeccable/surfaces/`.

## Overview

**Creative North Star: "The Book That Turns Over"**

A blanket woven on both faces shows its reverse wherever it is folded back. Here the page is the cloth and the voice is the hand: the sentence being spoken is turned over, whole, to the other color, and turned back when the voice leaves it. Nothing around it moves. There is no marker sliding over grey text, no waveform, no album cover standing in for the book.

The reader is in bed, in the dark, with the phone in one hand. Colors are deep and close to each other at night, and even the light theme avoids white. The page stays still until it has to move, and then it glides. The words lead; the controls sit outside them, small and plain, and the few that matter wait at the bottom under the right thumb.

One layout serves every Book. Its look is made of three independent choices:

- **Binding**, the form: `woven` for novels, `ruled` for technical books. It decides shapes and no color.
- **Palette**, the colors: `heather` or `oxblood` today. It decides colors and no shape.
- **Theme**: light, dark, or the phone's.

The Book Package may suggest a Binding by name; what the reader chooses wins; unknown or missing means `ruled`. For now `woven` wears `heather` and `ruled` wears `oxblood`, but every Palette works with every Binding.

**Key Characteristics:**
- The spoken sentence is a solid block of another color, never an underline or a tint.
- Pattern is drawn, flat and functional: it marks the voice, the chapter heard, the chosen option and the word being looked up.
- One typeface, Besley, for the text and for the controls. Only the pronunciation uses another.
- Square corners, thin rules, no shadows.
- Deep, low-glare colors in both themes.

## Colors

Two deep colors that belong together, one for the page and one for the voice, and a dock darker than both.

### Primary
The voice. It appears only where the voice is, or where the reader stops to decide or to ask about it.
- **voice** / **voice-ink**: the block being spoken and its words.
- **voice-quiet**: icons on the block, and the thread along a woven edge.
- **voice-aside**: the translation on the block.
- **edge**: the teeth of a woven edge. The same as `voice`, or a little lighter where `voice` and `ground` are too close to tell apart.
- **press** / **press-ink**: the one filled button of a dock: play and pause, or in the Library a word: "Import", "Delete" or "Import a book".

### Neutral
- **ground** / **ink**: the page and its words.
- **quiet**: play and translate of the other sentences, and the share of a Book that was heard in the Library.
- **rule**: the lines between the words and their controls.
- **dock** / **dock-ink**: the bottom zone, its values and labels.
- **unheard**, **heard**, **lit**: the chapter line. `lit` is only its last mark, the active values and the double barlines of the dock.

### Values

| Role | Heather light | Heather dark | Oxblood light | Oxblood dark |
|---|---|---|---|---|
| `ground` | `#e6c6d2` | `#0e2a2b` | `#c8ddd7` | `#27131a` |
| `ink` | `#43163a` | `#b4cbbd` | `#431a22` | `#d3b7b0` |
| `quiet` | `#8a5377` | `#5f8583` | `#80535a` | `#92706f` |
| `rule` | `#d0a5b7` | `#1f4343` | `#a3bfb8` | `#47272e` |
| `voice` | `#17494a` | `#54264a` | `#f2b9a4` | `#3b1c25` |
| `edge` | `#17494a` | `#65375a` | `#d89e8e` | `#5c303c` |
| `voice-ink` | `#d9eadb` | `#f0cfdd` | `#431a22` | `#a5d3c8` |
| `voice-quiet` | `#8fb8b0` | `#b583a4` | `#7d3f42` | `#7fa79e` |
| `voice-aside` | `#b9d6cb` | `#d9b0c5` | `#5a2a30` | `#d3b7b0` |
| `dock` | `#17494a` | `#0a1f20` | `#5a1f2b` | `#1c0c12` |
| `dock-ink` | `#d9eadb` | `#a9c2b4` | `#d5e8e2` | `#c3a49e` |
| `unheard` | `#2f6765` | `#234c4c` | `#8f5059` | `#5a3a40` |
| `heard` | `#efc4d5` | `#87587a` | `#f2b9a4` | `#5b867d` |
| `lit` | `#efc4d5` | `#c78cab` | `#f2b9a4` | `#9ccabf` |
| `press` | `#e6c6d2` | `#54264a` | `#f2b9a4` | `#2c4a43` |
| `press-ink` | `#43163a` | `#f0cfdd` | `#431a22` | `#b4d6cd` |

### Named Rules
**The Voice Owns the Color Rule.** The second color means the voice. Do not use it for decoration, headings or links.

**The Dim Progress Rule.** In the dark, what was heard is drawn dim and only its last mark is bright. The screen must not get brighter as the reader gets sleepier.

**The Sixteen Roles Rule.** A Palette is these sixteen roles, each with a light and a dark value. To add one, write its block in `design/css/palettes.css` and here, add its name to `PALETTES` in `design/js/reader.js` and to the form in `design/index.html`, and run `node design/checks/contrast.mjs`. It requires 4.5:1 for text, 3:1 for icons and for the outline of the spoken block, and 1.5:1 for a woven edge, and that this file repeats the same values.

In Compose, a Palette is an immutable class with these sixteen colors, provided through a `CompositionLocal`. Do not map them onto Material's color scheme: roles such as `voice-aside` or `unheard` have no equivalent there. Do not use dynamic color.

## Typography

**Font:** Besley (SIL Open Font License), a Clarendon: sturdy strokes that hold on a dark page, and round, open letters. It is variable from 400 to 900, with a true italic. The prototype carries only its Latin subset; the app needs the full files, which cover Spanish, Polish, Czech and Turkish.

**Phonetic font:** Noto Serif 400 (SIL Open Font License), only for the pronunciation in the word card, because Besley has no `ə`, `ʃ` or `ˈ`. The prototype carries a 14 KB subset with the phonetic letters. Whoever changes the subset checks that every sign used by the Books is in it.

### Hierarchy
- **Reading text** (400, 18/28sp): the original. The reader's setting goes from 18sp to 36sp and the line height stays at 1.5556.
- **Translation** (italic 400, 17/26sp): always 0.9444 of the reading text. The slant tells the two languages apart without color.
- **Chapter title** (600, 30/34sp, -0.015em) and **chapter note** (400, 14/20sp).
- **End of the voice** (600, 18sp) and its text (400, 15/23sp).
- **Notice** (400, 15/20sp; its action in 600).
- **Choice** (500, 15sp; the chosen one in 700).
- **Word card:** the word (600) at 1.1765 of the card's text, its pronunciation (phonetic, 400) at 0.8824, and its meaning (italic 400, the slant of every translation). The card's text is 0.7 of the reading text, from 17sp to 26dp, with a line height of 1.4.
- **Control value** (500, 18/28sp, tabular lining figures) and **control label** (400, 13sp).
- **Caption** and **table** (400, 0.7778 of the reading text, line height 1.43): the type of the chapter's note, growing with the text. Upright, because the slant means a translation. Headings of a table in 600.
- **Raised and lowered characters:** 0.7 of the text around them, raised by 0.3 of their ascent or lowered by 0.09, which is as far as the first and the last line of a sentence let them go without growing.
- **Top bar** (400, 13/18sp).
- **Library:** the title of a Book in the list and of a chapter (600, 17/22sp), its title on its own page (600, 22/28sp), and authors, notes and progress (400, 14/20sp). These are content and follow the phone's font scale up to 200%. The empty Library's heading is that of a Book's page, and its text 16/24sp. The screen's name (600, 20sp, up to 24dp), the rest of the top bar, the dock and the import panel stop where those of the reading screen stop.

### Named Rules
**The Words Come First Rule.** The reading text and the translation follow the phone's font scale up to 48dp. The type of the dock and the bars stops earlier, so that it never collides: values at 21dp, notices and choices at 18dp, labels at 16dp.

**The Big Text Rule.** From 26dp of reading text up, the side columns go away, the words take the whole width with a 16dp margin, and play and translate move to a row under their sentence. Hyphenation is on from there, in the language of the text.

## Layout

One column of text between two columns of controls: 48dp, the words, 48dp, with a 1dp `rule` on each side of the words. The words sit 14dp from the left rule and 12dp from the right one. On a wide screen in portrait the page stops at 480dp and centers.

- **Sentence:** 12dp above and below. Sentences of a paragraph touch; paragraphs are 24dp apart, and there the rules break.
- **Chapter:** 72dp above the title, 14dp to its note, 36dp to the text. A chapter that follows another starts 48dp below it.
- **Translation:** 14dp of padding below.
- **Images, tables and text formulas:** the width of the page without 16dp at each side, since no controls stand beside them, and 24dp from what is above and below. A caption goes 8dp under its image.
- **Dock:** the chapter line, 10dp, and four controls 64dp tall in columns of 1, 1, 76dp and 88dp with 6dp between them and 12dp at the sides: Speed, Sleep, Repeat, and play or pause under the thumb. 12dp below, or the navigation bar if it is taller.
- **On top of the dock:** one thing at a time: a notice of at least 48dp, the choices of Speed or Sleep, or the word card.
- **Word card:** 12dp of padding, 18dp on the left. The words on the left; Hear and Save on the right, each 68 by 64dp with 6dp between them. From 26dp of reading text up they go under the words, on the right. The words take up to 34% of the screen and scroll inside beyond that.
- **Top bar:** 56dp under the status bar.
- **Settings:** a panel from the bottom, at most 62% of the screen, with 18dp at its sides. The page above it stays in sight. On its side it stands on the right, 320dp wide over the dock, and the page takes the width that is left.
- **On its side** (landscape, up to 520dp tall): the dock stands on the right, 168dp wide, and the text takes the rest without a maximum width. The choices and the word card open to its left. While a notice says what happened and offers something too, Repeat stands beside play, and on a phone less than 400dp wide the chapter line gives its room.

The spoken sentence is comfortable between 12% of the screen from the top, or 24dp under the top bar if that is lower, and 10% above the dock. When it is not, the page brings its top to 24% of the screen, or to the upper limit if the sentence is long. While the settings are open the zone is what they leave, from 16dp under the status bar to 16dp above the panel, and the page brings the sentence to its upper limit.

Every target is at least 48 by 48dp, and those of the sentences fill their margin. Draw edge to edge, and keep the page, the top bar and the dock clear of the camera and the system bars.

### Library
The Library belongs to no Book, so its form is that of a Book that suggests nothing, `ruled`. Its Palette is the one of the last Book read, so that coming back does not change the color, and `oxblood` while none was read. The theme is the reader's, as everywhere.

- **Row:** a cover 64dp wide at 2:3, 16dp, and the words; 16dp of margin and padding, with a 1dp `rule` between rows.
- **A Book's page:** a cover 96dp wide beside the title, then its chapters, rows of at least 64dp with 28dp at the sides. When the page is 320sp wide or narrower, without the dock when it is on its side, the title goes under the cover.
- **Dock:** 16dp on the left and 12dp on the right, the words and a play button 88 by 64dp. On its side they stack, in 168dp.
- **Room at the end:** the last row can always be scrolled clear of what is open, with 16dp to spare: the dock and the import panel in portrait, the panel alone on its side.

## Elevation & Depth

Flat. There are no shadows, no blur and no transparency. Depth is color: the dock is darker than the page, and the spoken block is opaque and painted over the text. From back to front: page, spoken block, translation, top bar, dock, settings panel, enlarged image.

In Compose, set tonal and shadow elevation to 0 and do not use the ripple in the text; a plain change of color is enough.

## Shapes

Corners are square. Only what is pressed is rounded, slightly: 4dp for the play button and the controls, 2dp for the box of an open translation.

### Woven
The edge is a row of half diamonds, stepped like threads and never smoothed. The tile is 16 by 6 threads. This is the lower edge; the upper one is its mirror:

```text
################
.######..######.
..####....####..
...###.##.###...
....##.##.##....
.....#....#.....
```

- **Block:** the full width of the page, with a 1.5dp line of `voice-quiet` along its top and bottom. Outside it, 1dp away, the edge in 1.5dp threads (tile of 24 by 9dp), centered.
- **Chapter line:** 24dp tall, both edges back to back in 2dp threads (tile of 32 by 12dp). It advances by half tiles, 16dp.
- **Choices:** one more band, with its upper edge over a 14dp strip of `ground`, so that no line of text is cut by the pattern. The chosen one is a patch of `ground` between two 1.5dp threads.
- **Word card:** the same band and edge as the choices. The word being looked up is a patch between two 1.5dp threads of `voice-quiet`, 2dp wider than the word on each side.

### Ruled
The block is a bar of music: only the text column, a 2dp barline on the left and a double one on the right (5dp in all, with its gap). It covers the page's own rules.

- **Chapter line:** 20dp tall between the same barlines. It has 32 marks, 6dp tall with 3dp between them, and every fourth one is 14dp. On its side, 16 marks.
- **Choices:** bars separated by 1dp of `unheard`. The chosen one is filled with `voice` and closed by the double barline in `lit`.
- **Word card:** on `dock`, a bar of `voice` between barlines of `lit` holds the words, and the controls stay outside it. The word being looked up is a short bar: 2dp wider than the word on each side, between two 1.5dp barlines of `voice-ink`.

In Compose, draw the tile once with rectangles and no antialiasing, and repeat it with a shader. Choose its size in whole pixels, so that all threads are equally thick.

## Components

### Spoken sentence
The signature. An opaque layer over its sentence with the block, a copy of the words and a copy of both icons in the block's colors, all under one clip. The real text and buttons stay beneath, so nothing reflows and no color changes ahead of the block. The copy is invisible to TalkBack.

### Sentence controls
Play on the left and translate on the right, 18dp icons in `quiet`, aligned with the first line. The spoken sentence shows the repeat sign instead of play. An open translation boxes its icon in `ink`, or in `voice-ink` on the block. Without a translation there is no icon.

**The Whole Margin Rule.** The target is not the icon but the whole margin beside the sentence: its full height, out to the edge of the screen, and halfway to the next paragraph. The left one plays from there and the right one translates. With large text, the target is each half of the row under the sentence.

While the voice leads, only the spoken sentence shows its icons. The others fade out in 300ms and keep answering; a touch shows the icon at once, and it fades again. They all come back when the voice pauses or the page is scrolled away from it, but not for a word card or an open translation, which only shows its own boxed icon. In Compose, hide an icon by not drawing it, instead of giving each one a transparent layer: a chapter has about a thousand.

For TalkBack each sentence is one element that reads its text, with "Play from here" and "Translate" as custom actions, so that a long chapter does not have a thousand stops.

### Images
No frame, no panel and no icon: an image is ink on the page. None is taller than half of the screen.

- **Figure:** as wide as the page lets it, but never larger than one of its pixels for each dp.
- **Formula between paragraphs:** centered, at the size its em says, so that it grows with the text. It shrinks only to fit.
- **Inside a sentence:** at the size its em says, and at most 1.5em tall; 1.2em when nothing says it. Its middle is at the middle of the small letters, 0.26em over the baseline. A drawing is painted in `ink`, in `voice-ink` on the spoken block, and with the word patch it turns over as the letters do. Any other image keeps the colors of a photograph, on the spoken block too. In Compose the text only leaves it room, and it is drawn after the words.

A size that is missing, or with a side under 1 or over 20,000 pixels, counts as 4 by 3. Until an image is open its room is empty. One that cannot be opened says "This image cannot be shown" in its room, in the type of a caption; inside a sentence it is a box of 1dp.

**The Ink Of The Page Rule.** A drawing takes the colors of the page in both themes: as the Book has it, black ink cannot be read in the dark, and a light blue line is lost on a colored page in the light. For each pixel, in sRGB from 0 to 1:

1. **light** = 0.2126 R + 0.7152 G + 0.0722 B, and **place** = (light + 3 × the smallest of R, G and B) / 4.
2. Each channel = ink + (ground − ink) × place + 0.4 × (channel − light), kept between 0 and 1. The transparency stays as it is.

Black ends as `ink`, white as `ground`, and a strong color keeps a hint of itself at 3:1 or more, which `contrast.mjs` checks. A pale color stays pale. Inside a sentence a drawing has no room for colors: only how dark each pixel is counts.

One exception, for a drawing that brings its own dark ground, such as the picture of a terminal: it stays dark in both themes, or at night the page would shine where the Book does not. It is one that is opaque (98% of its alpha or more) with its largest channel under 0.4 on average, so that the blue or the red of a sign is not one: it follows the rule. Black ends as the darker of `ink` and `ground`, and white as the lighter. In step 1 the largest channel counts instead of the smallest, so that its colors stand out at 3:1 from that dark.

An image that is not a drawing is as it is in the light: a photograph, but also a chart with filled areas or a shaded diagram. In the dark it is dimmed by the factor of the [covers](#cover), over all of it and counting each pixel by how opaque it is, but never under 0.46 on the page, and by 0.65 when it is enlarged. A cover is recognized and a chart is read: with 0.46, black on its white is still 4.56:1, and with 0.65 it is 8.6:1. A white figure ends as light as `#757575`, the only area of the page that is lighter than a cover at night.

### Tables
Rows with a 1dp `rule` between them and no other line, 8dp above and below each cell and 12dp between columns. A column is as wide as its longest cell up to 60% of the page, and wraps beyond that; the widest columns get narrower when that alone makes the table fit, but not under a third of the page. A table wider than the page moves sideways as one, and 4dp under it a line 4dp tall shows the part in sight, `quiet` over `rule`. No edge fades.

### Enlarged image
The whole screen in `ground`, over everything, with the image in the colors of the page. It starts whole, 16dp from the edges and at most 2dp for each of its pixels, and zooms up to 8 times. "Close" is in `voice` and `voice-ink`, as "Back to the voice" is, since `press` is for the dock and in Heather's light is the color of the page. It is 88 by 64dp, where play was under the thumb; on its side, in a column as wide as the dock. The caption is at its left, or over it on its side, and goes out of sight while the image is zoomed.

### Dock controls
A value over its label for Speed and Sleep, an icon over its label for Repeat. Off is `dock-ink`; anything other than 1x or a running timer turns to `lit`. Play and pause is the only filled button, in `press`; in the Library a word can take the place of its icon. For 2 seconds after a tap, Repeat says "Previous".

### Choices
They open on top of the dock and close when one is taken. The chosen one differs by fill, weight and lines, not only by color. Sleep starts with a line that says what it does.

### Word card
Opens on top of the dock when a word is touched, or up to 20dp beside it, so it never covers the word; if it would, the page glides up just enough. The word turns over in its place: a patch of `voice`, or of `ground` on the spoken block, drawn behind the letters so that none of them moves. All the parts of an expression turn over together.

It shows the word or the whole expression, its pronunciation between slashes and its meaning there. **Hear** plays it in the Narrator's voice, and the two waves of its icon light up in turn meanwhile. **Save** keeps it as a Saved Word: the bookmark fills and the label becomes "Saved"; another tap takes it back. When that cannot be done, one line across the card, under the words and the controls, says so in the color of the controls. With large text it goes beside the controls instead, and the card does not grow. A word with no meaning of its own says so and offers to translate its sentence instead of Save. In a sentence whose words were not translated, the card says that the word is not translated, and offers the sentence in the same way, if it has a translation. Without word times there is no Hear.

Saved words are not marked in the text. For TalkBack each sentence has a "Look up a word" action, and the card has actions for the next and the previous word.

### Notice
One at a time, in `voice` and `voice-ink`, across the top of the dock. What happened goes on the left and what can be done on the right; if there is only an action, it is centered. The end of the timer comes before the way back to a place, and that before the way back to the voice. While the voice plays, the way back to it comes before the end of the timer, which is told again once the page is back.

### Top bar
Library on the left; the chapter, the share heard and the minutes left in the center; settings on the right. On `ground`, with a line of `rule` below. It is there only while the voice is not leading.

### Settings panel
It rises over the reading page from the control on the right of the top bar, and takes the dock and the top bar away. "Settings" and "Done" stay at its head; the rest scrolls when it does not fit. In two parts with a 1dp rule between them: **All books** (text size and theme), and **This book only** with the Book's title (Binding and Palette), so that what follows the reader to another Book is told apart from what stays.

It is drawn by the Binding as the choices of the dock are, and so changes with it. Woven: the band and edge of the choices, the chosen option a patch of `ground`. Ruled: on `dock`, the options as bars, the chosen one filled with `voice` and closed by the double barline. Section headings are 600, 15sp; the name of each setting 400, 13sp.

- **Text size:** a slider from 18 to 36 in steps of 2, with the number. The track is 4dp and the thumb a square bar of 8 by 28dp. A small and a large "A" at its ends, 48 by 48dp, take one step each. At the end of the range its "A" is crossed out by a 2dp diagonal, 30dp long, and both are in `voice-quiet` (woven) or `heard` (ruled). The slider, woven: `voice-ink` over `voice-quiet`; ruled: `heard` over `unheard`, with the thumb in `lit`. When the phone's font scale already makes the words 48dp, a line says so.
- **Theme:** Phone, Light and Dark, in one row.
- **Binding:** one option each.
- **Palette:** its `ground` and `voice` side by side, two patches of 12 by 22dp outlined in the color of the text, and its name. Options fill as many to a row as fit at 132dp, two on a 360dp phone, so that more Palettes only add rows.
- **Book's own look:** beside "This book only", while the Binding or the Palette differs from what the Book suggests.

### Book row
Cover, title (up to 3 lines, whole on the Book's page), author (up to 2; several are joined with commas, and none leaves no line), progress line and a note: "56% heard · 7 of 12 chapters here", "Not started · …" or "Finished · All 12 chapters here". A finished Book has its line full, and nothing else marks it. While two Books share title and authors, each has one more line under the author, in the type of a note: "Edition 1", "Edition 2", in the order they were imported. Where only the title shows, the edition goes with it: "Continue · Edition 1" in the first line of the dock of the list, whatever that line says, "All chapters · Edition 2" when choosing what to delete, and after the title in the question before deleting. The whole row opens the Book.

### Progress line
4dp, `rule` for the whole Book and `quiet` for what was heard, closed by 3dp of `ink`: the Dim Progress Rule. The note says it in words.

### Cover
The image of the Book Package, never cropped to another shape than 2:3 without keeping its center. A Book without one gets a double frame of `ink`, 4dp in all, around the first letter of its title, and is not dimmed.

In the dark a cover keeps 65% of its brightness, and a light one less, so that none is a bright area:

1. Turn each pixel, from 0 to 1, from sRGB to linear light, and take its luminance: 0.2126 R + 0.7152 G + 0.0722 B. **mean** is the average over all the pixels of the cover as it is drawn.
2. **grey** is that mean turned back to sRGB: the grey that gives off as much light as the cover.
3. **factor** = min(0.65, 0.25 / grey). It is never below 0.25, which is that of a white cover.
4. Multiply R, G and B of every pixel, in sRGB and not in linear light, by the factor.

The conversions are those of the sRGB standard. A plain cover lighter than a grey of 0.385 (`#626262`) ends as light as `#404040`, which gives off no more light for its size than the play button with its icon, in either Palette; one with lights and darks ends a little under it. A new Palette with a darker play button needs the 0.25 measured again. The app works the factor out once for each cover, when it is imported. In the prototype the covers are drawings, and the color of their background stands in for the mean.

### Chapter row
Title and a note: its minutes, "Heard" before them once it was, or "You are here" and the minutes left. The chapter the voice is in is turned over like the spoken sentence, with the edges of the Binding. A chapter that is not on the phone has its title in regular weight and says "Not on this phone · Import"; touching it imports. During an import it says only "Not on this phone" and does not answer; the words keep their room, so that no row moves. One that counts as heard, deleted or never there, says "Heard · Not on this phone · Import". No row is turned over once its chapter was heard to the end, or while it is not on the phone.

### Deleting
The last row of a Book's page, at least 64dp, says "Delete from this phone" in the type of a note, 600 and underlined; it is not there during an import, and its room stays empty. It changes the page in its place: "Done" instead of "Import" in the top bar, "34 min · 28 MB · Delete" in each chapter on the phone, a plain "Not on this phone" in the others, which do not answer, and in the dock "All chapters", the Book and its size, with "Delete" in the button. Only that button answers, not the whole dock. The import panel asks before anything is deleted, with "Keep" and "Delete"; meanwhile the button of the dock goes and its words stay where they are, so that there is one "Delete" to press. "Delete" has no color of its own: the question says what is lost.

### Continue
The dock of the Library: "Continue" (or "Start"), the Book and its chapter with the minutes left, and play. The minutes go before the chapter title; the Book and the chapter take up to 2 lines each, 3 for the Book and for the line above it on its side. The whole dock answers. When the next chapter is not on the phone, the button says "Import" (600, 15sp up to 18dp) in the same 88 by 64dp, and the words are "Next chapter not on this phone", the Book and the chapter; on a Book's page, "Next chapter", the chapter and "Not on this phone". When the missing one is the chapter that holds the place, deleted before its end, they start with "Your chapter is not on this phone" and "Your chapter" instead. During an import that button goes and the words stay where they are. A finished Book says "Finished", the Book and "Start again", and on its page "Start again" and the chapter, with play. On a Book's page it is about that Book, and names the chapter. A Book not started, or finished, starts at its first chapter on the phone. With an empty Library it is one button, "Import a book", in `press`, which is not there during an import.

### Import panel
On top of the dock, in `voice`: what is happening or what happened, in bold, then why, and its actions at the lower right. While importing it has a 6dp bar, outlined in `voice-quiet` and filled with `voice-ink`, the share done and "Cancel". A 1dp line of `voice-quiet` closes it above and below, because `voice` and `dock` can be the same color; on its side it opens to the left of the dock, and the line is above and along the dock. Nothing else offers to import while one runs. Its words scroll inside beyond 34% of the screen, 60% on its side. It also asks before deleting, and says there when that could not be done, with "Close" and "Try again". It is the Library's notice, with room for a sentence.

### Focus
A 2dp outline in the color of the content, 4dp inside the edge.

## Motion

- **Turn:** 600ms, cubic-bezier(0.65, 0, 0.35, 1). The new block is uncovered from left to right while the previous one is covered in the same direction, at the same time.
- **Glide:** 700ms, sine in and out (`EaseInOutSine`). It starts 750ms before the next sentence and is over when the block turns.
- **Fold:** 250ms with the curve of the turn. A translation opens and closes by its height and opacity, and the sentence that was touched stays where it is.
- **Hear:** the waves of the icon go from 20% to full, 450ms twice, the second one 120ms later. In the app they last as long as the word.
- **Settings:** 250ms with the curve of the turn. The panel comes in whole from the bottom, or from the right on its side, and leaves at once.
- **Zoom:** 250ms with the curve of the turn, for a double tap and for the steps of who cannot pinch.
- **Appear:** 150ms for an enlarged image, choices, the word card, notices and the import panel, 200ms for the top bar.
- **With animations removed on the phone:** no turn, fold, fades or entrance of the settings, and the page jumps with a 200ms fade, when the next sentence starts and not before.

**The Still Page Rule.** Text moves only when the spoken words would leave the comfortable zone, or because the reader asked for something. Never two movements of the page at once.

## Do's and Don'ts

### Do:
- **Do** keep every Palette usable with every Binding, and let the check prove it.
- **Do** mark every state with a shape, a line, a weight or a word, as well as with color.
- **Do** say what happened and offer the way back when a slip can cost the reader their place.
- **Do** keep what is used most in the dock, in reach of the right thumb.
- **Do** make a control that can be out of sight answer in an area that needs no aim.
- **Do** look at each screen at 36sp, at 200% font scale, on a 360dp phone and on its side.

### Don't:
- **Don't** use pure white or pure black, or a bright area larger than the play button at night.
- **Don't** use Material's default shapes, elevation, ripples, switches or dynamic color.
- **Don't** add streaks, points, reminders, confetti or anything that makes reading a task.
- **Don't** put shadows, gradients, glass, paper or cloth textures on anything. The pattern is drawn, not imitated.
- **Don't** round, blur or tilt the woven edge, and don't use either pattern where it says nothing.
- **Don't** move the text to make room for a control.
- **Don't** turn the Library into a catalog: no search, shelves, ratings or recommendations.
