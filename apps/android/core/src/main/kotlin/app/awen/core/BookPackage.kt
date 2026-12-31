package app.awen.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject

// The JSON of a Book Package, as docs/spec/book-package.md describes it. Only what the reader uses
// so far is read; the rest is ignored.

internal val packageJson = Json { ignoreUnknownKeys = true }

@Serializable
internal data class PackageIndex(
    val book: PackageBook,
    val translationLanguage: String,
    val contents: List<PackageSection>,
)

@Serializable
internal data class PackageBook(
    val fingerprint: String,
    val title: String,
    val authors: List<String>,
    val language: String,
    val cover: String? = null,
    val binding: String? = null,
)

@Serializable
internal data class PackageSection(
    val title: String,
    val start: Int,
    val end: Int,
    val words: Int,
    val narrated: Boolean,
    val chapter: PackageChapter? = null,
)

@Serializable
internal data class PackageChapter(val text: String, val audio: String, val durationMs: Long)

@Serializable
internal data class ChapterText(val blocks: List<Block>) {
    @Serializable
    data class Block(val type: String, val sentences: List<Sentence> = emptyList(), val image: String? = null)

    @Serializable
    data class Sentence(
        val at: Int,
        val text: String = "",
        val startMs: Long,
        val words: List<Word> = emptyList(),
        val images: List<Image> = emptyList(),
    )

    /** [from] and [to] count the code points of the sentence. */
    @Serializable
    data class Word(val from: Int, val to: Int)

    @Serializable
    data class Image(val image: String)

    val sentences: List<Sentence> get() = blocks.filter { it.type == "text" }.flatMap { it.sentences }

    val images: List<String>
        get() = blocks.filter { it.type == "image" }.mapNotNull { it.image } +
            sentences.flatMap { sentence -> sentence.images.map { it.image } }

    /**
     * Whether each sentence starts after the one before and inside the chapter, from [start] to [end],
     * and its words are in order inside its text. A reader finds sentences and words by those numbers.
     */
    fun isInOrder(start: Int, end: Int): Boolean {
        var from = start
        return sentences.all { sentence ->
            val follows = sentence.at in from until end
            from = sentence.at + 1
            var said = 0
            follows && sentence.words.all { word ->
                (word.from >= said && word.to >= word.from).also { said = word.to }
            } && said <= sentence.text.codePointCount(0, sentence.text.length)
        }
    }
}

/** The package is of a version that this reader does not know. */
internal class NewerFormat : Exception()

/** The file is not a Book Package, or it is damaged. */
internal class DamagedPackage : Exception()

private val FINGERPRINT = Regex("1-[0-9a-f]{64}")
private val COVER = Regex("""cover\.(jpg|png|gif|webp)""")

/** A path inside the package. */
private val PATH = Regex("""[a-z0-9-]+(/[a-z0-9-]+)*\.[a-z0-9]+""")

private const val VERSION = 1

/** Reads `awen.json`. The version is checked first, since another one can have another shape. */
internal fun readIndex(json: String): PackageIndex {
    val version = (packageJson.parseToJsonElement(json).jsonObject["version"] as? JsonPrimitive)
        ?.takeUnless { it.isString }?.intOrNull
    if (version != null && version > VERSION) throw NewerFormat()
    if (version != VERSION) throw DamagedPackage()
    val index = packageJson.decodeFromString<PackageIndex>(json)
    val chapters = index.contents.filter { it.chapter != null }
    val valid = FINGERPRINT.matches(index.book.fingerprint) &&
        index.book.title.isNotEmpty() &&
        index.book.cover?.let(COVER::matches) != false &&
        chapters.isNotEmpty() &&
        index.contents.filter { it.narrated }.let { all -> all.map { it.start }.toSet().size == all.size } &&
        chapters.all { section ->
            val chapter = section.chapter!!
            section.narrated && chapter.durationMs > 0 && PATH.matches(chapter.text) && PATH.matches(chapter.audio)
        }
    if (!valid) throw DamagedPackage()
    return index
}

internal fun isPackagePath(path: String): Boolean = PATH.matches(path)
