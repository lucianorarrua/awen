package app.awen.reader

import app.awen.core.TextStorage

/** Keeps its text only as long as the test. */
internal class InMemory : TextStorage {
    private var text: String? = null

    override fun read() = text

    override fun write(value: String) {
        text = value
    }
}
