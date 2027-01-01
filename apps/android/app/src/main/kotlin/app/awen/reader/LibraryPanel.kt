package app.awen.reader

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** What the Library has to say or to ask, on top of the dock, with its [keys] at the lower right. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Panel(
    title: String,
    text: String,
    sideways: Boolean,
    maxWords: Dp,
    /** Gives the focus to what it says. */
    words: FocusRequester,
    modifier: Modifier,
    progress: (@Composable () -> Unit)? = null,
    keys: @Composable () -> Unit,
) {
    val palette = LocalPalette.current
    // It appears as the notices do, unless the phone has animations removed.
    val appeared = remember { Animatable(0f) }
    LaunchedEffect(Unit) { appeared.animateTo(1f, tween(APPEAR_MS)) }
    // A line closes it on every side it shares, since it can be of the same color as the dock.
    val line = @Composable { Spacer(Modifier.fillMaxWidth().height(1.dp).background(palette.voiceQuiet)) }
    val shared = if (sideways) {
        Modifier.drawBehind {
            val width = 1.dp.toPx()
            drawRect(palette.voiceQuiet, Offset(this.size.width - width, 0f), Size(width, this.size.height))
        }.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom))
    } else {
        Modifier
    }
    Column(modifier.graphicsLayer { alpha = appeared.value }.background(palette.voice).then(shared)) {
        line()
        Column(
            Modifier.align(Alignment.CenterHorizontally).widthIn(max = 480.dp).fillMaxWidth()
                .padding(start = 8.dp, end = 8.dp, top = 8.dp, bottom = 4.dp),
        ) {
            val source = remember { MutableInteractionSource() }
            val focused by source.collectIsFocusedAsState()
            // Like everything that is pressed, it takes the focus only from a keyboard.
            val keyboard = LocalInputModeManager.current.inputMode == InputMode.Keyboard
            Column(
                // The margin above and below is room for the outline, and does not count as words.
                Modifier.heightIn(max = maxWords + 8.dp)
                    .focusRequester(words).focusProperties { canFocus = keyboard }.focusable(interactionSource = source)
                    .focusOutline(palette.voiceInk, focused, inside = 1.dp)
                    .padding(horizontal = 8.dp, vertical = 4.dp)
                    .verticalScroll(rememberScrollState())
                    .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
            ) {
                Text(title, color = palette.voiceInk, style = chrome(15f, 18f, 700))
                if (text.isNotEmpty()) Text(text, color = palette.voiceInk, style = chrome(15f, 18f))
            }
            progress?.invoke()
            FlowRow(Modifier.fillMaxWidth().padding(top = if (progress != null) 4.dp else 0.dp), horizontalArrangement = Arrangement.End) { keys() }
        }
        if (!sideways) line()
    }
}

/** One of the keys of a [Panel]. Once it is [gone] it keeps its place and the focus, and does not answer. */
@Composable
internal fun PanelKey(name: String, modifier: Modifier, gone: Boolean = false, onClick: () -> Unit) {
    val palette = LocalPalette.current
    Box(
        Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp).then(modifier)
            .then(if (gone) Modifier.semantics { disabled() } else Modifier)
            .press(palette.voiceInk) { if (!gone) onClick() }.padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(name, color = if (gone) Color.Transparent else palette.voiceInk, style = chrome(15f, 18f, 600))
    }
}
