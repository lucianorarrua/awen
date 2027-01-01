package app.awen.core

import kotlin.test.Test
import kotlin.test.assertEquals

class IllustrationsTest {
    private fun cell(text: String, header: Boolean = false, columns: Int = 1, rows: Int = 1) =
        Cell(text, header = header, columns = columns, rows = rows)

    private fun table(vararg rows: List<Cell>) = Block.Table(rows.map { Row(it) })

    private fun Shown.raised() = scripts.map { text.substring(it.from, it.to) to it.raised }

    @Test
    fun `what is raised or lowered is still so with an image before it`() {
        val sentence = Sentence(
            0,
            "Let be 102 or x1.",
            0,
            images = listOf(SentenceImage(4, "a")),
            scripts = listOf(Script(9, 10, "sup"), Script(15, 16, "sub")),
        )

        assertEquals(listOf("2" to true, "1" to false), Shown(sentence).raised())
    }

    @Test
    fun `a formula of text keeps its own raised characters`() {
        val formula = SentenceFormula(5, "h = a/b2", listOf(Script(7, 8, "sup")))

        assertEquals(listOf("2" to true), Shown(Sentence(0, "Then holds.", 0, formulas = listOf(formula))).raised())
    }

    @Test
    fun `a piece outside the text, or of a type that is not known, is plain`() {
        val scripts = listOf(Script(5, 2, "sup"), Script(900, 950, "sub"), Script(0, 1, "ruby"), Script(2, 90, "sup"))

        assertEquals(listOf("c" to true), Shown(Sentence(0, "abc", 0, scripts = scripts)).raised())
    }

    @Test
    fun `a sentence is read with what its images are in their place`() {
        val sentence = Sentence(
            0,
            "Let be 102.",
            0,
            images = listOf(SentenceImage(4, "a", description = "x squared"), SentenceImage(10, "b", formula = true)),
            scripts = listOf(Script(9, 10, "sup")),
        )

        assertEquals("Let x squared be 10² a formula.", sentence.read { it.description ?: "a formula" })
    }

    @Test
    fun `raised and lowered text is read with the characters that exist for it, or as it is`() {
        fun read(text: String, type: String) = readOf(text, listOf(Script(1, text.length, type)))

        assertEquals("x⁻¹", read("x−1", "sup"))
        assertEquals("aₙ₊₁", read("an+1", "sub"))
        // There is none for a raised "th" that a voice knows, and half of it would be worse.
        assertEquals("9th", read("9th", "sup"))
        assertEquals("x2*", read("x2*", "sup"))
    }

    @Test
    fun `each cell of a table has its column, also beside one that takes several rows`() {
        val grid = Grid(
            table(
                listOf(cell("a", rows = 2), cell("b", columns = 2)),
                listOf(cell("c"), cell("d")),
                listOf(cell("e"), cell("f"), cell("g"), cell("h")),
            ),
        )

        assertEquals(
            listOf("a" to 0, "b" to 1, "c" to 1, "d" to 2, "e" to 0, "f" to 1, "g" to 2, "h" to 3),
            grid.bands.flatMap { it.cells }.map { it.cell.text to it.column },
        )
        assertEquals(4, grid.columns)
        // Rows that a cell goes across are together.
        assertEquals(listOf(2, 1), grid.bands.map { it.rows })
    }

    @Test
    fun `a row with no cells is part of those that reach it, and nothing by itself`() {
        val reached = Grid(table(listOf(cell("a", rows = 2), cell("b", rows = 2)), emptyList(), listOf(cell("c"))))
        assertEquals(listOf(2, 1), reached.bands.map { it.rows })

        assertEquals(1, Grid(table(listOf(cell("a")), emptyList())).bands.size)
    }

    @Test
    fun `a cell cannot take more than there is`() {
        val grid = Grid(table(listOf(cell("a", columns = 2_000_000_000, rows = 2_000_000_000)), listOf(cell("b"))))

        assertEquals(listOf(2), grid.bands.map { it.rows })
        assertEquals(Grid.MAX_COLUMNS, grid.columns)
    }

    @Test
    fun `a row is read with the heading of each column`() {
        val grid = Grid(
            table(
                listOf(cell("After", header = true), cell("Inches", header = true), cell("Notes", header = true)),
                listOf(cell("the cake", header = true), Cell("102", listOf(Script(2, 3, "sup"))), cell("")),
            ),
        )

        assertEquals(listOf("After, Inches, Notes", "After: the cake, Inches: 10²"), grid.bands.map { it.reads })
    }

    @Test
    fun `a heading over several columns is read with each, and a table without headings is read as it is`() {
        val headed = Grid(
            table(
                listOf(cell("", header = true), cell("Size", header = true, columns = 2)),
                listOf(cell("", header = true), cell("before", header = true), cell("after", header = true)),
                listOf(cell("door"), cell("2"), cell("15")),
            ),
        )
        assertEquals("door, Size before: 2, Size after: 15", headed.bands.last().reads)

        assertEquals(listOf("a, b"), Grid(table(listOf(cell("a"), cell("b")))).bands.map { it.reads })
    }
}
