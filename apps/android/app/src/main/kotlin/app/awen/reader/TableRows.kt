package app.awen.reader

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import app.awen.core.Block
import app.awen.core.Cell
import app.awen.core.Grid
import kotlin.math.ceil
import kotlinx.coroutines.launch

// A table, as rows of the page: a long one is laid out as it comes into sight, and all of it moves sideways together.

/** The columns of a table in a page of [room]: how wide each is, and where it starts. */
internal class Columns(val widths: IntArray, gap: Int, val room: Int) {
    val starts = widths.runningFold(0) { x, width -> x + width + gap }
    val total = widths.sum() + gap * (widths.size - 1)
}

/** What the rows of one table share: how far it was moved sideways, and how wide its columns are. */
internal class ShownTable(private val table: Block.Table) {
    val scroll = ScrollState(0)
    private var known: Pair<TextStyle, Columns>? = null

    /**
     * They are as wide as their longest cell up to 60% of it. When that is
     * wider than the page and narrower columns would fit, the wide ones share what the others leave.
     */
    fun columns(measurer: TextMeasurer, style: TextStyle, room: Int, gap: Int): Columns {
        known?.let { (itsStyle, columns) -> if (itsStyle == style && columns.room == room) return columns }
        val grid = table.grid
        val longest = Array(grid.columns) { mutableListOf<Cell>() }
        val words = Array(grid.columns) { mutableListOf<Pair<String, Boolean>>() }
        for (placed in grid.bands.flatMap { it.cells }) {
            if (placed.columns > 1 || placed.cell.text.isBlank()) continue
            longest[placed.column].keep(placed.cell) { it.text.length }
            placed.cell.text.split(' ', '\n').maxBy { it.length }.let { words[placed.column].keep(it to placed.cell.header) { word -> word.first.length } }
        }
        // Cells are many, and how wide they are follows from how long they are: only the longest are measured.
        fun measured(text: String, header: Boolean) = ceil(
            measurer.measure(text, if (header) style.copy(fontWeight = HEADING) else style, softWrap = false, maxLines = 1).multiParagraph.maxIntrinsicWidth,
        ).toInt() + 1
        val widest = (room * 0.6f).toInt()
        val needed = IntArray(grid.columns) { column -> words[column].maxOfOrNull { (word, header) -> measured(word, header) }?.coerceAtMost(room) ?: 0 }
        val natural = IntArray(grid.columns) { column ->
            val whole = longest[column].maxOfOrNull { measured(it.text, it.header) } ?: 0
            whole.coerceAtMost(widest).coerceAtLeast(needed[column])
        }
        return Columns(fitted(natural, needed, room - gap * (grid.columns - 1)), gap, room).also { known = style to it }
    }

    private fun <T> MutableList<T>.keep(item: T, length: (T) -> Int) {
        add(item)
        if (size > MEASURED) remove(minBy(length))
    }

    private companion object {
        const val MEASURED = 3
    }
}

/** The columns narrowed to [room] in all, none under what it [needed]. As they were when they fit already, or cannot. */
internal fun fitted(natural: IntArray, needed: IntArray, room: Int): IntArray {
    if (natural.sum() <= room || needed.sum() > room) return natural
    // The widest that lets all of them fit, which only the wider ones are cut to.
    var (low, high) = 0 to natural.max()
    fun cut(at: Int) = IntArray(natural.size) { minOf(natural[it], maxOf(needed[it], at)) }
    while (low < high) {
        val middle = (low + high + 1) / 2
        if (cut(middle).sum() <= room) low = middle else high = middle - 1
    }
    // Columns too narrow to read are worse than moving the table sideways.
    return if (low * 3 < room) natural else cut(low)
}

private val HEADING = FontWeight.SemiBold
private val BETWEEN_COLUMNS = 12.dp
private val OVER_CELL = 8.dp
private val LINE = 1.dp

/** Some rows that a cell holds together, which most often is one. */
@Composable
internal fun TableRow(row: PageRow.TableRows, shown: ShownTable, look: IllustrationLook, modifier: Modifier) {
    val palette = LocalPalette.current
    val density = LocalDensity.current
    val style = captionStyle(look, row.reading.language)
    val room = with(density) { look.width.roundToPx() }
    val gap = with(density) { BETWEEN_COLUMNS.roundToPx() }
    val over = with(density) { OVER_CELL.roundToPx() }
    val line = with(density) { LINE.toPx() }
    val columns = shown.columns(rememberTextMeasurer(), style, room, gap)
    val band = row.block.grid.bands[row.band]
    val says = remember(band, row.reading.language) { buildAnnotatedString { withStyle(inLanguage(row.reading.language)) { append(band.reads) } } }
    val source = remember { MutableInteractionSource() }
    val isFocused by source.collectIsFocusedAsState()
    val scope = rememberCoroutineScope()
    Box(
        // One element for each row, with what each cell is about.
        modifier.clearAndSetSemantics { text = says }
            .padding(start = look.start, end = look.end, top = if (row.opens && row.band == 0) AROUND else 0.dp)
            .onKeyEvent { event ->
                val way = when (event.key) {
                    Key.DirectionRight -> 1
                    Key.DirectionLeft -> -1
                    else -> return@onKeyEvent false
                }
                if (event.type == KeyEventType.KeyDown) scope.launch { shown.scroll.animateScrollBy(way * room / 2f) }
                true
            }
            // A table that does not fit moves with the keyboard from its first row.
            .focusable(row.band == 0 && columns.total > room, source)
            .drawBehind { if (row.band > 0) drawRect(palette.rule, size = Size(minOf(columns.total, room).toFloat(), line)) }
            .focusOutline(palette.ink, isFocused, inside = 0.dp)
            .horizontalScroll(shown.scroll, overscrollEffect = null),
    ) {
        Layout(
            content = {
                for (placed in band.cells) {
                    val cell = placed.cell
                    // The line over a row that another cell goes across stops at that cell.
                    val last = placed.column + placed.columns == columns.widths.size
                    val ruled = Modifier.drawBehind {
                        if (placed.row > 0) drawRect(palette.rule, Offset(0f, -over.toFloat()), Size(size.width + if (last) 0 else gap, line))
                    }
                    BasicText(
                        remember(cell) { scripted(cell.text, cell.scripts) },
                        ruled,
                        if (cell.header) style.copy(fontWeight = HEADING) else style,
                    )
                }
            },
        ) { measurables, _ ->
            val cells = measurables.mapIndexed { i, measurable ->
                val placed = band.cells[i]
                val end = placed.column + placed.columns - 1
                val width = columns.starts[end] + columns.widths[end] - columns.starts[placed.column]
                measurable.measure(Constraints(minWidth = width, maxWidth = width))
            }
            val heights = IntArray(band.rows)
            // Those of one row first. A cell of several makes the last of them taller if it needs more.
            for ((i, placed) in band.cells.withIndex().sortedBy { it.value.rows }) {
                val end = placed.row + placed.rows - 1
                val missing = cells[i].height + 2 * over - (placed.row..end).sumOf { heights[it] }
                if (missing > 0) heights[end] += missing
            }
            val tops = heights.runningFold(0) { y, height -> y + height }
            layout(maxOf(columns.total, room), tops.last()) {
                band.cells.forEachIndexed { i, placed -> cells[i].place(columns.starts[placed.column], tops[placed.row] + over) }
            }
        }
    }
}

/** Under a table: which part of it is in sight, when it is wider than the page, and its caption. */
@Composable
internal fun TableEnd(row: PageRow.TableEnd, shown: ShownTable, look: IllustrationLook, modifier: Modifier) {
    val palette = LocalPalette.current
    val density = LocalDensity.current
    val style = captionStyle(look, row.reading.language)
    val room = with(density) { look.width.roundToPx() }
    val gap = with(density) { BETWEEN_COLUMNS.roundToPx() }
    val columns = shown.columns(rememberTextMeasurer(), style, room, gap)
    Column(modifier.padding(start = look.start, end = look.end)) {
        if (columns.total > room) {
            Spacer(
                Modifier.padding(top = 4.dp).width(look.width).height(4.dp).drawBehind {
                    drawRect(palette.rule)
                    val seen = size.width * room / columns.total
                    drawRect(palette.quiet, Offset((size.width - seen) * shown.scroll.value / (columns.total - room), 0f), Size(seen, size.height))
                },
            )
        }
        val caption = row.block.caption
        Caption(caption, row.block.captionScripts, look, row.reading.language, row.closes, centered = false)
        if (caption == null && row.closes) Spacer(Modifier.fillMaxWidth().height(AROUND))
    }
}
