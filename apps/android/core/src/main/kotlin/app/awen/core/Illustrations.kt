package app.awen.core

import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonContentPolymorphicSerializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File

// What a chapter shows and does not say, as docs/spec/book-package.md describes it, and where it goes among the words.

/** An image file of a chapter. Its path is that in the package. */
interface Image {
    val image: String

    /** In pixels. Null when the package does not say. */
    val width: Int?
    val height: Int?

    /** For who cannot see it. It is never drawn. */
    val description: String?
    val formula: Boolean

    /** Whether it is ink on a plain ground, so that it can take the colors of the page. */
    val drawing: Boolean

    /** How many of its pixels are as tall as the text. */
    val pixelsPerEm: Float?
}

/** [offset] counts the code points of the sentence. */
@Serializable
data class SentenceImage(
    val offset: Int,
    override val image: String,
    override val width: Int? = null,
    override val height: Int? = null,
    override val description: String? = null,
    override val formula: Boolean = false,
    override val drawing: Boolean = false,
    override val pixelsPerEm: Float? = null,
) : Image

/** A formula written as a line of text. */
@Serializable
data class SentenceFormula(val offset: Int, val text: String, val scripts: List<Script> = emptyList())

/** A piece of a text, in code points, that is raised (`sup`) or lowered (`sub`). Any other [type] is ignored. */
@Serializable
data class Script(val from: Int, val to: Int, val type: String)

@Serializable
data class Cell(
    val text: String,
    val scripts: List<Script> = emptyList(),
    val header: Boolean = false,
    /** How many it takes. */
    val columns: Int = 1,
    val rows: Int = 1,
)

@Serializable
data class Row(val cells: List<Cell>)

/** A piece of a chapter, one under the other. */
@Serializable(with = BlockSerializer::class)
sealed interface Block {
    @Serializable
    data class Text(val sentences: List<Sentence>) : Block

    @Serializable
    data class Picture(
        override val image: String,
        override val width: Int? = null,
        override val height: Int? = null,
        override val description: String? = null,
        override val formula: Boolean = false,
        override val drawing: Boolean = false,
        override val pixelsPerEm: Float? = null,
        val caption: String? = null,
        val captionScripts: List<Script> = emptyList(),
    ) : Block, Image

    @Serializable
    data class Table(val rows: List<Row>, val caption: String? = null, val captionScripts: List<Script> = emptyList()) : Block {
        /** Worked out when it is first needed. */
        val grid by lazy { Grid(this) }
    }

    @Serializable
    data class Formula(
        val text: String,
        val scripts: List<Script> = emptyList(),
        val caption: String? = null,
        val captionScripts: List<Script> = emptyList(),
    ) : Block

    /** Of a type that this reader does not know. */
    @Serializable
    data object Unknown : Block
}

internal object BlockSerializer : JsonContentPolymorphicSerializer<Block>(Block::class) {
    override fun selectDeserializer(element: JsonElement): DeserializationStrategy<Block> =
        when (requireNotNull(element.jsonObject["type"]).jsonPrimitive.contentOrNull) {
            "text" -> Block.Text.serializer()
            "image" -> Block.Picture.serializer()
            "table" -> Block.Table.serializer()
            "formula" -> Block.Formula.serializer()
            else -> Block.Unknown.serializer()
        }
}

/** What a chapter has on the page. The paths of its images start in [folder]. */
class ChapterPage(val blocks: List<Block>, val folder: File)

/** The sentences of each block of text. */
fun List<Block>.paragraphs(): List<List<Sentence>> = filterIsInstance<Block.Text>().map { it.sentences }

/** An image, and the offset of its character in [Shown.text]. */
data class ShownImage(val at: Int, val image: SentenceImage)

/** A piece of a text from one offset to another, [raised] or lowered. */
data class ShownScript(val from: Int, val to: Int, val raised: Boolean)

/**
 * A sentence as it is laid out: its text, with its images and formulas in their place. An image takes one character, and
 * there is a thin gap where one of them touches a letter, a digit or a sign of mathematics. Offsets are in UTF-16 units of [text], and code
 * points are those of the sentence, which the package counts in.
 */
class Shown(sentence: Sentence) {
    val text: String
    val images: List<ShownImage>
    val scripts: List<ShownScript>

    /** The offsets of the thin gaps, each of one character. */
    val gaps: Set<Int>

    private val starts: IntArray
    private val ends: IntArray

    init {
        val said = sentence.text
        val length = said.codePointCount(0, said.length)
        starts = IntArray(length + 1)
        ends = IntArray(length + 1)
        val its = mutableListOf<ShownImage>()
        val raised = mutableListOf<ShownScript>()
        val between = mutableSetOf<Int>()
        // What the package has in the same place has no order, and a reader puts the images first.
        val inside = (sentence.images.map { it.offset to it } + sentence.formulas.map { it.offset to it })
            .groupBy({ it.first.coerceIn(0, length) }, { it.second })
        text = buildString {
            fun gap() {
                between += this.length
                append(GAP)
            }
            var at = 0
            for (point in 0..length) {
                ends[point] = this.length
                val here = inside[point].orEmpty()
                for (thing in here) {
                    val touched = isNotEmpty() && codePointBefore(this.length).runsTogether()
                    when (thing) {
                        is SentenceImage -> {
                            if (touched) gap()
                            its += ShownImage(this.length, thing)
                            append(IMAGE)
                        }
                        is SentenceFormula -> {
                            val follows = thing !== here.first() && thing.text.runsTogether()
                            if (touched || follows) gap()
                            val from = this.length
                            append(thing.text)
                            raised += thing.scripts.shownIn(thing.text) { from + it }
                        }
                    }
                }
                if (here.isNotEmpty() && point < length && said.codePointAt(at).runsTogether()) gap()
                starts[point] = this.length
                if (point < length) {
                    val next = said.codePointAt(at)
                    appendCodePoint(next)
                    at += Character.charCount(next)
                }
            }
        }
        raised += sentence.scripts.mapNotNull { it.shown(length, ::start, ::end) }
        images = its
        scripts = raised
        gaps = between
    }

    /** Where the character after this many code points is, past what goes before it. */
    fun start(codePoint: Int): Int = starts[codePoint.coerceIn(starts.indices)]

    /** Where a piece ends that has this many code points of the sentence before its end, without what follows it. */
    fun end(codePoint: Int): Int = ends[codePoint.coerceIn(ends.indices)]

    companion object {
        /** What stands for an image: the object replacement character. */
        const val IMAGE = '\uFFFC'

        /** A thin space. */
        const val GAP = '\u2009'
    }
}

private fun String.runsTogether() = isNotEmpty() && codePointAt(0).runsTogether()

/** Whether this character would run together with an image beside it: a letter, a digit or a sign such as "=". */
private fun Int.runsTogether() = Character.isLetterOrDigit(this) || Character.getType(this) == Character.MATH_SYMBOL.toInt()

private fun Script.shown(length: Int, start: (Int) -> Int, end: (Int) -> Int): ShownScript? {
    val from = from.coerceIn(0, length)
    val to = to.coerceIn(0, length)
    if (from >= to || (type != "sup" && type != "sub")) return null
    return ShownScript(start(from), end(to), raised = type == "sup")
}

/** The pieces of a [text] that are raised or lowered, by their offsets in it, each moved by [to]. */
fun List<Script>.shownIn(text: String, to: (Int) -> Int = { it }): List<ShownScript> {
    if (isEmpty()) return emptyList()
    val length = text.codePointCount(0, text.length)
    val offsets = IntArray(length + 1)
    for (point in 1..length) offsets[point] = text.offsetByCodePoints(offsets[point - 1], 1)
    fun offset(point: Int) = to(offsets[point])
    return mapNotNull { it.shown(length, ::offset, ::offset) }
}

/** What a screen reader says of a sentence, with [nameOf] each image in its place. */
fun Sentence.read(nameOf: (Image) -> String): String {
    if (images.isEmpty() && formulas.isEmpty()) return readOf(text, scripts)
    val shown = Shown(this)
    val names = shown.images.associate { it.at to nameOf(it.image) }
    val pieces = shown.scripts.mapNotNull { piece ->
        voiced(shown.text, piece)?.let { piece.from to (piece.to to it) }
    }.toMap()
    return buildString {
        var at = 0
        while (at < shown.text.length) {
            val piece = pieces[at]
            when {
                piece != null -> append(piece.second)
                at in names -> {
                    // A name is words, which touch what is beside them as no image does.
                    if (isNotEmpty() && !last().isWhitespace() && last() !in OPENING) append(' ')
                    append(names[at])
                    val next = shown.text.getOrNull(at + 1)
                    if (next != null && (next == Shown.IMAGE || next.isLetterOrDigit())) append(' ')
                }
                at in shown.gaps -> if (isNotEmpty() && !last().isWhitespace()) append(' ')
                else -> append(shown.text[at])
            }
            at = piece?.first ?: (at + 1)
        }
    }
}

/** What a screen reader says of a text with raised and lowered pieces: with the characters that exist for them. */
fun readOf(text: String, scripts: List<Script>): String {
    if (scripts.isEmpty()) return text
    return buildString {
        var at = 0
        for (piece in scripts.shownIn(text).sortedBy { it.from }) {
            // No text is raised twice.
            if (piece.from < at) continue
            append(text, at, piece.from)
            append(voiced(text, piece) ?: text.substring(piece.from, piece.to))
            at = piece.to
        }
        append(text, at, text.length)
    }
}

/** Null when there is not one for each: some raised and the rest not would say something else. */
private fun voiced(text: String, piece: ShownScript): String? {
    val plain = if (piece.raised) RAISED else LOWERED
    val small = if (piece.raised) RAISED_SIGNS else LOWERED_SIGNS
    return buildString {
        for (i in piece.from until piece.to) {
            append(small.getOrNull(plain.indexOf(if (text[i] == '−') '-' else text[i])) ?: return null)
        }
    }
}

// Only digits, signs and the letters that mathematics uses. The other raised letters are phonetic signs, which voices skip.
private const val RAISED = "0123456789+-=()ni"
private const val RAISED_SIGNS = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ"
private const val LOWERED = "0123456789+-=()aeoxhklmnpstijruv"
private const val LOWERED_SIGNS = "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜᵢⱼᵣᵤᵥ"

private const val OPENING = "([{“‘\"'"

/** Where each cell of a table goes. */
class Grid(table: Block.Table) {
    class Placed(val cell: Cell, val row: Int, val column: Int, val rows: Int, val columns: Int)

    /** The fewest rows together that no cell goes across the edge of. [cells] count their rows from the first of them. */
    class Band(val rows: Int, val cells: List<Placed>, says: () -> String) {
        /** What a screen reader says. It is worked out for the rows in sight, since it has all their headings again. */
        val reads by lazy(says)
    }

    /** From the first row to the last, without those that have nothing. */
    val bands: List<Band>

    val columns: Int

    init {
        val wide = mutableListOf<Placed>()
        // The row where each column is free again.
        val free = IntArray(MAX_COLUMNS)
        table.rows.forEachIndexed { r, row ->
            var column = 0
            for (cell in row.cells) {
                while (column < MAX_COLUMNS && free[column] > r) column++
                // No book has a table this wide, and a damaged one is not laid out without end.
                if (column == MAX_COLUMNS) break
                val rows = cell.rows.coerceIn(1, table.rows.size - r)
                val columns = cell.columns.coerceIn(1, MAX_COLUMNS - column)
                wide += Placed(cell, r, column, rows, columns)
                free.fill(r + rows, column, column + columns)
                column += columns
            }
        }
        // A column where no cell starts is only part of wider cells, and would be an empty one.
        val begins = BooleanArray(MAX_COLUMNS).also { for (cell in wide) it[cell.column] = true }
        val before = begins.runningFold(0) { count, one -> if (one) count + 1 else count }
        columns = before.last()
        val placed = wide.map {
            val column = before[it.column]
            Placed(it.cell, it.row, column, it.rows, before[it.column + it.columns] - column)
        }
        // The first rows, as long as they only have headings. The corner over the headings of the rows can be empty.
        val headed = table.rows.indexOfFirst { row ->
            val cells = row.cells.dropWhile { !it.header && it.text.isBlank() }
            cells.isEmpty() || !cells.all { it.header }
        }.let { if (it < 0) table.rows.size else it }
        val over = Array(columns) { mutableListOf<String>() }
        for (cell in placed) {
            if (cell.row >= headed || cell.cell.text.isBlank()) continue
            val said = readOf(cell.cell.text, cell.cell.scripts)
            for (c in cell.column until cell.column + cell.columns) over[c] += said
        }
        val headings = over.map { it.joinToString(" ") }
        val byRow = placed.groupBy { it.row }
        bands = buildList {
            var first = 0
            while (first < table.rows.size) {
                var end = first + 1
                var r = first
                val cells = mutableListOf<Placed>()
                while (r < end) {
                    for (cell in byRow[r].orEmpty()) {
                        end = maxOf(end, r + cell.rows)
                        cells += Placed(cell.cell, r - first, cell.column, cell.rows, cell.columns)
                    }
                    r++
                }
                val top = first
                val band = Band(end - first, cells) {
                    cells.filter { it.cell.text.isNotBlank() }.joinToString { cell ->
                        val said = readOf(cell.cell.text, cell.cell.scripts)
                        val heading = if (top + cell.row < headed) "" else headings[cell.column]
                        if (heading.isEmpty()) said else "$heading: $said"
                    }
                }
                if (cells.isNotEmpty()) add(band)
                first = end
            }
        }
    }

    companion object {
        const val MAX_COLUMNS = 200
    }
}
