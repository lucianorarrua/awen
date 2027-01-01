package app.awen.core

import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.StandardCopyOption.ATOMIC_MOVE
import java.nio.file.StandardOpenOption.READ

// How the reader keeps what it knows, as JSON files that are replaced in one move.

// The version is written although it is the default.
internal val storedJson = Json { encodeDefaults = true }

/** Null when there is none, or it cannot be read. */
internal inline fun <reified T> readStored(file: File): T? = try {
    if (file.isFile) packageJson.decodeFromString<T>(file.readText()) else null
} catch (_: IllegalArgumentException) {
    null
} catch (_: IOException) {
    null
}

internal inline fun <reified T> writeStored(file: File, value: T) {
    file.parentFile!!.mkdirs()
    val next = File(file.path + ".new")
    next.outputStream().use {
        it.write(storedJson.encodeToString(value).toByteArray())
        it.fd.sync()
    }
    moveStored(next, file)
}

internal fun moveStored(from: File, to: File) {
    Files.move(from.toPath(), to.toPath(), ATOMIC_MOVE)
}

/**
 * Waits until the names in a folder are on disk. Without it a file that was written whole can be missing after the power
 * goes, and one that was moved over another can be the old one again, for as long as the system takes to write them.
 */
internal fun flushNames(folder: File) {
    FileChannel.open(folder.toPath(), READ).use { it.force(true) }
}

/** Keeps a file that cannot be read under another name, so that it is not written over. */
internal fun setAside(file: File) {
    moveStored(file, asides(file).first { !it.exists() })
}

/** Whether [setAside] ever kept one of this file. */
internal fun hasAside(file: File): Boolean = asides(file).first().exists()

private fun asides(file: File) =
    generateSequence(1) { it + 1 }.map { File(file.parentFile, "${file.nameWithoutExtension}-unreadable-$it.json") }
