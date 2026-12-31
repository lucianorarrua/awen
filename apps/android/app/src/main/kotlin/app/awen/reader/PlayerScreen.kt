package app.awen.reader

import android.text.format.DateUtils
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.Util
import kotlinx.coroutines.delay

private data class PlayerSnapshot(
    val title: String,
    val book: String?,
    val positionMs: Long,
    val durationMs: Long?,
    val showsPlay: Boolean,
    val failed: Boolean,
)

@Composable
fun PlayerScreen(player: Player?, onLibrary: () -> Unit) {
    if (player == null) return // Still connecting, so whether an audio was chosen is not known yet.
    var snapshot by remember(player) { mutableStateOf(player.snapshot()) }
    LaunchedEffect(player) {
        while (true) {
            snapshot = player.snapshot()
            delay(REFRESH_MS)
        }
    }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .safeDrawingPadding()
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        snapshot?.let { Playback(player, it) }
        OutlinedButton(onClick = onLibrary) { Text(stringResource(R.string.library)) }
    }
}

@Composable
private fun Playback(player: Player, now: PlayerSnapshot) {
    now.book?.let { Text(it, textAlign = TextAlign.Center) }
    Text(now.title, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
    Text(listOfNotNull(now.positionMs, now.durationMs).joinToString(" / ", transform = ::clock))
    if (now.failed) {
        Text(
            stringResource(R.string.cannot_play),
            color = MaterialTheme.colorScheme.error,
            textAlign = TextAlign.Center,
        )
    }
    Button(onClick = { Util.handlePlayPauseButtonAction(player) }) {
        Text(stringResource(if (now.showsPlay) R.string.play else R.string.pause))
    }
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        OutlinedButton(onClick = player::seekBack) { Text(stringResource(R.string.skip_back)) }
        OutlinedButton(onClick = player::seekForward) { Text(stringResource(R.string.skip_forward)) }
    }
}

private fun Player.snapshot(): PlayerSnapshot? = currentMediaItem?.let {
    PlayerSnapshot(
        title = it.mediaMetadata.title.toString(),
        book = it.mediaMetadata.artist?.toString(),
        positionMs = currentPosition,
        durationMs = duration.takeIf { length -> length != C.TIME_UNSET },
        showsPlay = Util.shouldShowPlayButton(this),
        failed = playerError != null,
    )
}

private fun clock(ms: Long): String = DateUtils.formatElapsedTime(ms / DateUtils.SECOND_IN_MILLIS)

private const val REFRESH_MS = 250L
