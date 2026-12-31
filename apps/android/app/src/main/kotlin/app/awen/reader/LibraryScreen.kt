package app.awen.reader

import android.graphics.BitmapFactory
import android.text.format.Formatter
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.awen.core.Book
import app.awen.core.Chapter
import app.awen.core.ChapterState
import app.awen.core.ImportResult
import app.awen.core.Next
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** What can be done from the Library. */
class LibraryActions(
    val openBook: (Book) -> Unit,
    val openLibrary: () -> Unit,
    val openChapter: (Book, Chapter) -> Unit,
    val carryOn: (Book, Next) -> Unit,
    val pickPackage: () -> Unit,
    val cancelImport: () -> Unit,
    val closeImport: () -> Unit,
    val retryImport: () -> Unit,
    val openImported: (Book) -> Unit,
)

/** The list of Books, or with [book] its chapters. */
@Composable
fun LibraryScreen(books: List<Book>, book: Book?, importing: ImportState?, actions: LibraryActions) {
    // The Palette of the last Book read, so that coming back from it does not change the color.
    val palette = paletteFor(books.firstOrNull()?.takeIf { it.read }?.binding)
    CompositionLocalProvider(LocalPalette provides palette) {
        BoxWithConstraints(Modifier.fillMaxSize().background(palette.ground)) {
            val sideways = maxWidth > maxHeight && maxHeight <= 520.dp
            val busy = importing is ImportState.Running
            val page: @Composable ColumnScope.() -> Unit = {
                TopBar(book, canImport = !busy && books.isNotEmpty(), actions)
                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
                    val width = Modifier.widthIn(max = if (sideways) 576.dp else 480.dp).fillMaxSize()
                    when {
                        book != null -> Chapters(book, canImport = !busy, actions, width)
                        books.isEmpty() -> Empty(width)
                        else -> Books(books, actions, width)
                    }
                }
            }
            val dock: @Composable (Modifier) -> Unit = { modifier ->
                Dock(book ?: books.firstOrNull(), onBook = book != null, sideways, canImport = !busy, actions, modifier)
            }
            val sides = WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)
            if (sideways) {
                Row(Modifier.fillMaxSize()) {
                    Box(Modifier.weight(1f).fillMaxHeight()) {
                        Column(Modifier.fillMaxSize().windowInsetsPadding(sides.only(WindowInsetsSides.Left)), content = page)
                        // It opens to the left of the dock.
                        if (importing != null) {
                            ImportPanel(importing, actions, Modifier.align(Alignment.BottomEnd).widthIn(max = 360.dp))
                        }
                    }
                    dock(Modifier.fillMaxHeight())
                }
            } else {
                Column(Modifier.fillMaxSize()) {
                    Column(Modifier.weight(1f).windowInsetsPadding(sides), content = page)
                    if (importing != null) ImportPanel(importing, actions, Modifier.fillMaxWidth())
                    dock(Modifier.fillMaxWidth())
                }
            }
        }
    }
}

/** A press without Material's ripple: only keyboard focus draws an outline. */
@Composable
private fun Modifier.press(color: Color, enabled: Boolean = true, onClick: () -> Unit): Modifier {
    val source = remember { MutableInteractionSource() }
    val focused by source.collectIsFocusedAsState()
    return clickable(source, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
        .drawBehind {
            if (focused) {
                val inset = 4.dp.toPx()
                drawRect(color, Offset(inset, inset), Size(size.width - 2 * inset, size.height - 2 * inset), style = Stroke(2.dp.toPx()))
            }
        }
}

@Composable
private fun TopBar(book: Book?, canImport: Boolean, actions: LibraryActions) {
    val palette = LocalPalette.current
    Column(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top))) {
        Row(
            Modifier.align(Alignment.CenterHorizontally).widthIn(max = 480.dp).fillMaxWidth().height(56.dp).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            val strong = chrome(15f, 18f, 600)
            if (book == null) {
                Text(
                    stringResource(R.string.library),
                    Modifier.padding(start = 12.dp).semantics { heading() },
                    color = palette.ink,
                    style = chrome(20f, 24f, 600),
                )
            } else {
                Row(
                    Modifier.fillMaxHeight().press(palette.ink, onClick = actions.openLibrary).padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    BackArrow()
                    Text(stringResource(R.string.library), color = palette.ink, style = strong)
                }
            }
            if (canImport) {
                Box(
                    Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp).press(palette.ink, onClick = actions.pickPackage).padding(horizontal = 12.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(stringResource(R.string.import_action), color = palette.ink, style = strong)
                }
            }
        }
        Spacer(Modifier.fillMaxWidth().height(1.dp).background(palette.rule))
    }
}

@Composable
private fun Books(books: List<Book>, actions: LibraryActions, modifier: Modifier) {
    val palette = LocalPalette.current
    LazyColumn(modifier) {
        itemsIndexed(books, key = { _, it -> it.fingerprint }) { index, book ->
            Column(Modifier.press(palette.ink) { actions.openBook(book) }.padding(horizontal = 16.dp)) {
                Row(Modifier.fillMaxWidth().padding(vertical = 16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Cover(book, width = 64.dp)
                    Column(Modifier.weight(1f)) {
                        Ink(book.title, words(17f, 22f, 600, book.language), maxLines = 3)
                        if (book.authors.isNotEmpty()) Ink(book.authors.joinToString(), words(14f, 20f), maxLines = 2)
                        Progress(book.percentHeard)
                        Ink(status(book), words(14f, 20f), Modifier.padding(top = 6.dp))
                    }
                }
                if (index < books.lastIndex) Rule()
            }
        }
    }
}

@Composable
private fun Chapters(book: Book, canImport: Boolean, actions: LibraryActions, modifier: Modifier) {
    LazyColumn(modifier) {
        item {
            AboutBook(book)
            Rule()
        }
        itemsIndexed(book.chapters, key = { _, it -> it.start }) { index, chapter ->
            val current = chapter.state == ChapterState.CURRENT
            val previousIsCurrent = book.chapters.getOrNull(index - 1)?.state == ChapterState.CURRENT
            if (index > 0 && !current && !previousIsCurrent) Rule()
            ChapterRow(book, chapter, canImport, actions)
        }
        item { Spacer(Modifier.height(16.dp)) }
    }
}

@Composable
private fun AboutBook(book: Book) {
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 20.dp)) {
        // With no room for some 20 characters of 16sp beside the cover, the title goes under it.
        // Scaled from 16sp: Android barely scales a size as large as the whole line.
        val under = maxWidth - 112.dp < with(LocalDensity.current) { 16.sp.toDp() * 11.25f }
        val about: @Composable () -> Unit = {
            Column {
                Ink(book.title, words(22f, 28f, 600, book.language), Modifier.semantics { heading() })
                if (book.authors.isNotEmpty()) Ink(book.authors.joinToString(), words(14f, 20f), Modifier.padding(top = 6.dp))
                Progress(book.percentHeard)
                Ink(status(book), words(14f, 20f), Modifier.padding(top = 6.dp))
            }
        }
        if (under) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Cover(book, width = 96.dp)
                about()
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Cover(book, width = 96.dp)
                about()
            }
        }
    }
}

@Composable
private fun ChapterRow(book: Book, chapter: Chapter, canImport: Boolean, actions: LibraryActions) {
    val palette = LocalPalette.current
    val current = chapter.state == ChapterState.CURRENT
    val missing = chapter.state == ChapterState.MISSING
    val ink = if (current) palette.voiceInk else palette.ink
    val turned = if (!current) {
        Modifier
    } else {
        // Turned over, as the spoken sentence is: a bar of music with a double barline after it.
        Modifier.padding(vertical = 10.dp).drawBehind {
            val side = 16.dp.toPx()
            drawRect(palette.voice, Offset(side, 0f), Size(size.width - 2 * side, size.height))
            drawRect(palette.voiceInk, Offset(side, 0f), Size(2.dp.toPx(), size.height))
            val right = size.width - side
            drawRect(palette.voiceInk, Offset(right - 5.dp.toPx(), 0f), Size(1.5.dp.toPx(), size.height))
            drawRect(palette.voiceInk, Offset(right - 1.5.dp.toPx(), 0f), Size(1.5.dp.toPx(), size.height))
        }
    }
    Column(
        turned
            .fillMaxWidth()
            .press(ink, enabled = !missing || canImport) {
                if (missing) actions.pickPackage() else actions.openChapter(book, chapter)
            }
            .heightIn(min = 64.dp)
            .padding(horizontal = 28.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Ink(chapter.title, words(17f, 22f, if (missing) 400 else 600, book.language), color = ink)
        val minutes = minutes(chapter.durationMs ?: 0)
        val note = when (chapter.state) {
            ChapterState.MISSING -> null
            ChapterState.UNHEARD -> stringResource(R.string.minutes, minutes)
            ChapterState.HEARD -> stringResource(R.string.heard_minutes, minutes)
            ChapterState.CURRENT ->
                stringResource(R.string.here_minutes, minutes((chapter.durationMs ?: 0) - chapter.positionMs), minutes)
        }
        if (note != null) {
            Ink(note, words(14f, 20f), Modifier.padding(top = 2.dp), color = ink)
        } else {
            // One sentence, so that with large text "Import" moves to the next line whole.
            val absent = stringResource(R.string.not_on_phone)
            val action = stringResource(R.string.import_action)
            Text(
                buildAnnotatedString {
                    append(absent)
                    withStyle(SpanStyle(fontWeight = FontWeight(600), textDecoration = TextDecoration.Underline)) { append(action) }
                },
                Modifier.padding(top = 2.dp),
                color = palette.ink,
                style = words(14f, 20f),
            )
        }
    }
}

@Composable
private fun Empty(modifier: Modifier) {
    Column(modifier.verticalScroll(rememberScrollState()).padding(horizontal = 32.dp, vertical = 48.dp)) {
        Ink(stringResource(R.string.no_books), words(22f, 28f, 600), Modifier.semantics { heading() })
        Ink(stringResource(R.string.no_books_hint), words(16f, 24f), Modifier.padding(top = 12.dp))
    }
}

/** The dock: go on with [book], under the right thumb. With no Book, import one. */
@Composable
private fun Dock(
    book: Book?,
    onBook: Boolean,
    sideways: Boolean,
    canImport: Boolean,
    actions: LibraryActions,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val next = book?.next()
    val insets = WindowInsets.safeDrawing.only(
        if (sideways) WindowInsetsSides.Right + WindowInsetsSides.Vertical else WindowInsetsSides.Horizontal,
    )
    val below = if (sideways) 8.dp else maxOf(12.dp, WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding())
    Box(modifier.background(palette.dock).windowInsetsPadding(insets), contentAlignment = Alignment.BottomCenter) {
        val width = if (sideways) Modifier.width(168.dp) else Modifier.widthIn(max = 480.dp).fillMaxWidth()
        if (book == null || next == null) {
            Box(width.padding(start = if (sideways) 8.dp else 12.dp, end = if (sideways) 8.dp else 12.dp, top = 12.dp, bottom = below)) {
                if (canImport) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 64.dp)
                            .background(palette.press, RoundedCornerShape(4.dp))
                            .press(palette.pressInk, onClick = actions.pickPackage)
                            .padding(8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(stringResource(R.string.import_book), color = palette.pressInk, style = chrome(18f, 21f, 600))
                    }
                }
            }
            return@Box
        }
        val started = book.read
        val verb = stringResource(if (started) R.string.carry_on else R.string.start)
        val left = stringResource(R.string.minutes_left, minutes((next.chapter.durationMs ?: 0) - next.positionMs))
        // The minutes go first, so that a long chapter title never cuts them off.
        val where = if (started) "$left · ${next.chapter.title}" else next.chapter.title
        val main = if (onBook) next.chapter.title else book.title
        val under = if (onBook) left.takeIf { started }.orEmpty() else where
        val label: @Composable (Modifier) -> Unit = { labelModifier ->
            val lines = if (sideways) 3 else 2
            Column(labelModifier) {
                DockText(verb, chrome(13f, 16f), 2)
                DockText(main, chrome(18f, 21f, 600), lines)
                if (under.isNotEmpty()) DockText(under, chrome(13f, 16f), 2)
            }
        }
        val play: @Composable (Modifier) -> Unit = { playModifier ->
            Box(playModifier.height(64.dp).background(palette.press, RoundedCornerShape(4.dp)), contentAlignment = Alignment.Center) {
                PlayIcon()
            }
        }
        val whole = width.press(palette.dockInk) { actions.carryOn(book, next) }
        if (sideways) {
            Column(whole.padding(start = 8.dp, end = 8.dp, bottom = below), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                label(Modifier)
                play(Modifier.fillMaxWidth())
            }
        } else {
            Row(
                whole.padding(start = 16.dp, end = 12.dp, top = 12.dp, bottom = below),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                label(Modifier.weight(1f))
                play(Modifier.width(88.dp))
            }
        }
    }
}

/** What an import is doing or why it did not happen, on top of the dock. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ImportPanel(state: ImportState, actions: LibraryActions, modifier: Modifier) {
    val palette = LocalPalette.current
    val context = LocalContext.current
    val size = { bytes: Long -> Formatter.formatShortFileSize(context, bytes) }
    val result = (state as? ImportState.Finished)?.result
    val title: String
    var text = ""
    val keys = mutableListOf<Pair<Int, () -> Unit>>()
    if (result == null) {
        title = stringResource(R.string.importing, state.name)
        keys += R.string.cancel to actions.cancelImport
    } else {
        keys += R.string.close to actions.closeImport
        when (result) {
            is ImportResult.Imported -> {
                val book = result.book
                val added = if (result.added > 0) pluralStringResource(R.plurals.chapters_added, result.added, result.added) else ""
                if (result.newBook) {
                    title = stringResource(R.string.book_added, book.title)
                    text = added
                } else {
                    title = stringResource(if (result.added > 0) R.string.book_grew else R.string.book_updated, book.title)
                    val replaced = if (result.replaced > 0) pluralStringResource(R.plurals.replaced, result.replaced, result.replaced) else ""
                    val counts = listOf(
                        if (result.added > 0) pluralStringResource(R.plurals.added, result.added, result.added) else "",
                        replaced,
                    ).filter { it.isNotEmpty() }.joinToString(stringResource(R.string.and))
                    text = stringResource(R.string.still_at_your_place, counts)
                }
                keys += R.string.open to { actions.openImported(book) }
            }
            ImportResult.Damaged -> {
                title = stringResource(R.string.not_imported, state.name)
                text = stringResource(R.string.damaged)
                keys += R.string.choose_another to actions.pickPackage
            }
            ImportResult.Newer -> {
                title = stringResource(R.string.needs_newer, state.name)
                text = stringResource(R.string.newer)
            }
            is ImportResult.NoSpace -> {
                title = stringResource(R.string.no_space)
                val needed = result.needed
                text = if (needed != null) {
                    stringResource(R.string.no_space_sizes, size(needed), size(result.free))
                } else {
                    stringResource(R.string.no_space_free, size(result.free))
                }
                keys += R.string.try_again to actions.retryImport
            }
            // A cancelled import has nothing to tell.
            ImportResult.Cancelled -> return
        }
    }
    // It appears as the notices do, unless the phone has animations removed.
    val appeared = remember { Animatable(0f) }
    LaunchedEffect(Unit) { appeared.animateTo(1f, tween(APPEAR_MS)) }
    Column(modifier.graphicsLayer { alpha = appeared.value }.background(palette.voice)) {
        Spacer(Modifier.fillMaxWidth().height(1.dp).background(palette.voiceQuiet))
        Column(
            Modifier.align(Alignment.CenterHorizontally).widthIn(max = 480.dp).fillMaxWidth()
                .padding(start = 8.dp, end = 8.dp, top = 12.dp, bottom = 4.dp),
        ) {
            val body = chrome(15f, 18f)
            Column(
                Modifier.heightIn(max = 180.dp).verticalScroll(rememberScrollState()).padding(horizontal = 8.dp)
                    .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
            ) {
                Text(title, color = palette.voiceInk, style = chrome(15f, 18f, 700))
                if (text.isNotEmpty()) Text(text, color = palette.voiceInk, style = body)
            }
            if (state is ImportState.Running) ImportProgress(state, size)
            FlowRow(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.End) {
                for ((label, onClick) in keys) {
                    Box(
                        Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp).press(palette.voiceInk, onClick = onClick).padding(horizontal = 12.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(stringResource(label), color = palette.voiceInk, style = chrome(15f, 18f, 600))
                    }
                }
            }
        }
    }
}

@Composable
private fun ImportProgress(state: ImportState.Running, size: (Long) -> String) {
    val palette = LocalPalette.current
    val total = state.size?.takeIf { it > 0 }
    val share = total?.let { (state.read.toFloat() / it).coerceIn(0f, 1f) }
    Box(
        Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 10.dp).height(6.dp)
            .border(1.dp, palette.voiceQuiet)
            .drawBehind {
                if (share != null) drawRect(palette.voiceInk, size = Size(this.size.width * share, this.size.height))
            },
    )
    val label = if (total != null) {
        stringResource(R.string.share_of, (share!! * 100).toInt(), size(total))
    } else {
        size(state.read)
    }
    Text(label, Modifier.padding(horizontal = 8.dp), color = palette.voiceInk, style = chrome(13f, 16f))
}

@Composable
private fun Ink(
    text: String,
    style: TextStyle,
    modifier: Modifier = Modifier,
    maxLines: Int = Int.MAX_VALUE,
    color: Color = LocalPalette.current.ink,
) = Text(text, modifier, color = color, style = style, maxLines = maxLines, overflow = TextOverflow.Ellipsis)

@Composable
private fun DockText(text: String, style: TextStyle, maxLines: Int) =
    Text(text, color = LocalPalette.current.dockInk, style = style, maxLines = maxLines, overflow = TextOverflow.Ellipsis)

@Composable
private fun Rule() = Spacer(Modifier.fillMaxWidth().height(1.dp).background(LocalPalette.current.rule))

/** How much of the Book was heard: dim, and only its last mark is bright. */
@Composable
private fun Progress(percent: Int) {
    val palette = LocalPalette.current
    Canvas(Modifier.padding(top = 10.dp).fillMaxWidth().height(4.dp)) {
        drawRect(palette.rule)
        if (percent > 0) {
            val heard = size.width * percent / 100
            val mark = minOf(3.dp.toPx(), heard)
            drawRect(palette.quiet, size = Size(heard, size.height))
            drawRect(palette.ink, Offset(heard - mark, 0f), Size(mark, size.height))
        }
    }
}

@Composable
private fun status(book: Book): String {
    val heard = if (book.read) stringResource(R.string.percent_heard, book.percentHeard) else stringResource(R.string.not_started)
    val total = book.chapters.size
    val here = if (book.chaptersHere == total) {
        pluralStringResource(R.plurals.all_chapters_here, total, total)
    } else {
        pluralStringResource(R.plurals.some_chapters_here, total, book.chaptersHere, total)
    }
    return "$heard · $here"
}

private fun minutes(ms: Long): Int = ((ms + 59_999) / 60_000).toInt().coerceAtLeast(1)

@Composable
private fun Cover(book: Book, width: Dp) {
    val palette = LocalPalette.current
    val image by produceState<ImageBitmap?>(null, book.cover) {
        value = book.cover?.let { withContext(Dispatchers.IO) { decode(it) } }
    }
    val shape = Modifier.size(width, width * 1.5f).clearAndSetSemantics {}
    val bitmap = image
    if (bitmap != null) {
        // At night it is drawn darker, so that it never glares.
        val dim = Color(0xFFA6A6A6)
        Image(
            bitmap,
            contentDescription = null,
            modifier = shape,
            contentScale = ContentScale.Crop,
            colorFilter = if (isSystemInDarkTheme()) ColorFilter.tint(dim, BlendMode.Modulate) else null,
        )
    } else {
        // A plain title page: a double frame and the first letter.
        Box(shape.border(1.5.dp, palette.ink).padding(2.5.dp).border(1.5.dp, palette.ink), contentAlignment = Alignment.Center) {
            Text(
                String(Character.toChars(book.title.codePointAt(0))),
                color = palette.ink,
                style = chrome(if (width > 64.dp) 40f else 28f, if (width > 64.dp) 56f else 40f, 600),
            )
        }
    }
}

/** Decoded no larger than the screen needs, whatever the size of the image in the package. */
private fun decode(file: File): ImageBitmap? {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    options.inSampleSize = Integer.highestOneBit((options.outWidth / COVER_PIXELS).coerceAtLeast(1))
    options.inJustDecodeBounds = false
    return BitmapFactory.decodeFile(file.path, options)?.asImageBitmap()
}

private const val COVER_PIXELS = 300
private const val APPEAR_MS = 150

@Composable
private fun PlayIcon() {
    val color = LocalPalette.current.pressInk
    Canvas(Modifier.size(28.dp)) {
        val unit = size.width / 24
        scale(unit, pivot = Offset.Zero) {
            val triangle = Path().apply {
                moveTo(7f, 4.3f)
                lineTo(19.3f, 12f)
                lineTo(7f, 19.7f)
                close()
            }
            drawPath(triangle, color)
        }
    }
}

@Composable
private fun BackArrow() {
    val color = LocalPalette.current.ink
    Canvas(Modifier.size(24.dp)) {
        val unit = size.width / 24
        scale(unit, pivot = Offset.Zero) {
            val arrow = Path().apply {
                moveTo(19f, 12f)
                lineTo(5f, 12f)
                moveTo(12f, 19f)
                lineTo(5f, 12f)
                lineTo(12f, 5f)
            }
            drawPath(arrow, color, style = Stroke(2f))
        }
    }
}
