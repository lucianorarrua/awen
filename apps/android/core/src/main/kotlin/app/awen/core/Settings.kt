package app.awen.core

import kotlinx.serialization.Serializable

// What the reader chooses, as docs/spec/settings.md describes it. Every reader has the same rules, which
// docs/spec/cases/settings.json checks.

/** The form of a Book. It starts with a Palette of its own, until the reader chooses another. */
enum class Binding(val id: String, val ownPalette: PaletteName) {
    WOVEN("woven", PaletteName.HEATHER),
    RULED("ruled", PaletteName.OXBLOOD),
}

enum class PaletteName(val id: String) { HEATHER("heather"), OXBLOOD("oxblood") }

enum class Theme(val id: String) { PHONE("phone"), LIGHT("light"), DARK("dark") }

/** How a Book looks. */
data class Look(val binding: Binding, val palette: PaletteName) {
    companion object {
        /** That of a Book whose packages suggest this Binding, or none, or one that is not known. */
        fun suggested(binding: String?): Look = suggestedBinding(binding).let { Look(it, it.ownPalette) }
    }
}

private fun suggestedBinding(id: String?) = Binding.entries.find { it.id == id } ?: Binding.RULED

/** What the reader chose for one Book, by name. Null where the Book goes its own way. */
@Serializable
data class ChosenLook(val binding: String? = null, val palette: String? = null)

/** What the reader chose: [speed], [textSize] and [theme] for every Book, and the looks by the fingerprint of each. */
data class Settings(
    val speed: Float = 1f,
    /** Of the reading text, in scalable units. */
    val textSize: Int = TEXT_SIZES.first,
    val theme: Theme = Theme.PHONE,
    val chosen: Map<String, ChosenLook> = emptyMap(),
) {
    fun withSpeed(speed: Float) = copy(speed = offeredSpeed(speed))

    fun withTextSize(size: Int) = copy(textSize = offeredSize(size))

    fun withTheme(theme: Theme) = copy(theme = theme)

    /** The look of a [book] whose packages suggest the Binding [suggests]. What the reader chose wins. */
    fun look(book: String, suggests: String?): Look {
        val own = chosen[book]
        val binding = Binding.entries.find { it.id == own?.binding } ?: suggestedBinding(suggests)
        return Look(binding, PaletteName.entries.find { it.id == own?.palette } ?: binding.ownPalette)
    }

    /** The Palette chosen before stays, unless it is the one that this Binding brings. */
    fun withBinding(binding: Binding, book: String, suggests: String?) =
        choosing(binding, PaletteName.entries.find { it.id == chosen[book]?.palette }, book, suggests)

    fun withPalette(palette: PaletteName, book: String, suggests: String?) =
        choosing(look(book, suggests).binding, palette, book, suggests)

    /** Drops what was chosen for this Book. */
    fun withOwnLook(book: String) = copy(chosen = chosen - book)

    /** Choosing what the Book would have anyway is choosing nothing, so that a later suggestion can still arrive. */
    private fun choosing(binding: Binding, palette: PaletteName?, book: String, suggests: String?): Settings {
        val look = ChosenLook(
            binding.id.takeIf { binding != suggestedBinding(suggests) },
            palette?.id.takeIf { palette != binding.ownPalette },
        )
        return if (look == ChosenLook()) withOwnLook(book) else copy(chosen = chosen + (book to look))
    }

    fun write(): String = storedJson.encodeToString(StoredSettings(speed = speed, textSize = textSize, theme = theme.id, looks = chosen))

    companion object {
        val SPEEDS = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f)
        const val TEXT_STEP = 2
        val TEXT_SIZES = 18..36 step TEXT_STEP

        /** What nobody offers, as a speed asked for from outside the app, is brought inside the range. */
        fun offeredSpeed(speed: Float) = speed.coerceIn(SPEEDS.first(), SPEEDS.last())

        private fun offeredSize(size: Int) =
            size.coerceIn(TEXT_SIZES.first, TEXT_SIZES.last).let { it - (it - TEXT_SIZES.first) % TEXT_STEP }

        /** What cannot be read counts as not chosen. */
        fun read(saved: String?): Settings {
            val stored = try {
                saved?.let { packageJson.decodeFromString<StoredSettings>(it) }
            } catch (_: IllegalArgumentException) {
                null
            } ?: return Settings()
            return Settings(
                offeredSpeed(stored.speed),
                offeredSize(stored.textSize),
                Theme.entries.find { it.id == stored.theme } ?: Theme.PHONE,
                stored.looks,
            )
        }
    }
}

/**
 * By names and not by what the code has, so that one from another version can be read. The [version] is there for a later
 * reader: this one reads what it knows, whatever the number is.
 */
@Serializable
private data class StoredSettings(
    val version: Int = 1,
    val speed: Float = 1f,
    val textSize: Int = Settings.TEXT_SIZES.first,
    val theme: String = Theme.PHONE.id,
    val looks: Map<String, ChosenLook> = emptyMap(),
)
