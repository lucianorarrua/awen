package app.awen.reader

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.math.BigDecimal
import java.math.RoundingMode
import kotlinx.coroutines.delay

/** Speed or Sleep: what it is now over its name. It opens its choices. */
internal class ValueControl(
    val value: String,
    /** Whether it is anything other than what it starts with. */
    val active: Boolean,
    val open: Boolean,
    /** Takes the focus back from its choices. */
    val focus: FocusRequester,
    val toggle: () -> Unit,
)

internal class DockActions(val repeat: () -> Unit, val toggle: () -> Unit, val toggleFocus: FocusRequester)

/** Speed, Sleep, Repeat, and play or pause under the thumb. */
@Composable
internal fun Controls(
    speed: ValueControl,
    sleep: ValueControl,
    playing: Boolean,
    previous: Boolean,
    sideways: Boolean,
    /** On its side there is no room for a row of its own for Repeat. */
    crowded: Boolean,
    actions: DockActions,
) {
    val palette = LocalPalette.current
    val repeat: @Composable (Modifier) -> Unit = { modifier ->
        Control(
            Icon.REPEAT,
            stringResource(if (previous) R.string.previous else R.string.repeat),
            24.dp,
            palette.dockInk,
            modifier.press(palette.dockInk, onClick = actions.repeat),
        )
    }
    val says = stringResource(if (playing) R.string.pause else R.string.play)
    val toggle: @Composable (Modifier) -> Unit = { modifier ->
        Control(
            if (playing) Icon.PAUSE else Icon.PLAY,
            null,
            28.dp,
            palette.pressInk,
            modifier.clip(RoundedCornerShape(4.dp)).background(palette.press).takesFocus(actions.toggleFocus)
                .press(palette.pressInk, onClick = actions.toggle).semantics { contentDescription = says },
        )
    }
    val values: @Composable (Modifier) -> Unit = { modifier ->
        Value(speed, stringResource(R.string.speed), modifier)
        Value(sleep, stringResource(R.string.sleep), modifier)
    }
    if (sideways) {
        Column(Modifier.padding(horizontal = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) { values(Modifier.weight(1f).heightIn(min = 64.dp)) }
            if (crowded) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    repeat(Modifier.width(68.dp).heightIn(min = 64.dp))
                    toggle(Modifier.weight(1f).heightIn(min = 64.dp))
                }
            } else {
                repeat(Modifier.fillMaxWidth().heightIn(min = 56.dp))
                toggle(Modifier.fillMaxWidth().heightIn(min = 64.dp))
            }
        }
    } else {
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            values(Modifier.weight(1f).heightIn(min = 64.dp))
            repeat(Modifier.width(76.dp).heightIn(min = 64.dp))
            toggle(Modifier.width(88.dp).heightIn(min = 64.dp))
        }
    }
}

@Composable
private fun Value(control: ValueControl, name: String, modifier: Modifier) {
    val palette = LocalPalette.current
    val color = if (control.active) palette.lit else palette.dockInk
    val says = stringResource(R.string.control_value, name, control.value)
    val style = chrome(18f, 21f, 500).copy(color = color)
    Column(
        modifier.takesFocus(control.focus).press(color, onClick = control.toggle).semantics {
            contentDescription = says
            if (control.open) collapse { control.toggle(); true } else expand { control.toggle(); true }
        },
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.heightIn(min = 28.dp).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
            // The minutes of a long chapter can have three digits. The least is not in sp, which the font scale would bring
            // over the size itself.
            val least = with(LocalDensity.current) { 12.dp.toSp() }
            BasicText(control.value, style = style, maxLines = 1, autoSize = TextAutoSize.StepBased(least, style.fontSize, 0.25.sp))
        }
        Text(name, Modifier.padding(top = 2.dp).clearAndSetSemantics {}, color = color, style = chrome(13f, 16f), maxLines = 1)
    }
}

@Composable
private fun Control(icon: Icon, label: String?, side: Dp, color: Color, modifier: Modifier) {
    Column(modifier, verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.heightIn(min = 28.dp), contentAlignment = Alignment.Center) {
            Box(Modifier.size(side).drawBehind { icon(icon, color, Offset.Zero, size.width) })
        }
        if (label != null) Text(label, Modifier.padding(top = 2.dp), color = color, style = chrome(13f, 16f), maxLines = 1)
    }
}

/** What Speed or Sleep offers, on top of the dock, under a line that says what it does, if it has to be said. */
@Composable
internal fun DockChoices(name: String, about: String?, options: List<Option>, columns: Int, edges: Edges?, insets: WindowInsets, modifier: Modifier) {
    val palette = LocalPalette.current
    val appear = remember { Animatable(0f) }
    LaunchedEffect(Unit) { appear.animateTo(1f, tween(APPEAR_MS)) }
    val chosen = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        delay(TOLD_MS)
        chosen.requestFocus()
    }
    val side = if (edges != null) 12.dp else 18.dp
    Column(
        modifier
            .graphicsLayer {
                alpha = appear.value
                compositingStrategy = CompositingStrategy.ModulateAlpha
            }
            .drawBehind { bandGround(palette, edges) }
            .pointerInput(Unit) {}
            .semantics { paneTitle = name }
            .windowInsetsPadding(insets)
            .padding(start = side, end = side, top = 12.dp, bottom = 10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (about != null) {
            Text(
                about,
                Modifier.padding(horizontal = 8.dp),
                color = palette.bandInk(edges != null),
                style = chrome(13f, 16f),
            )
        }
        Options(options, columns, edges, gap = if (edges != null) 6.dp else 0.dp, chosen)
    }
}

/** As it is said, with no more decimals than it needs: 0.75, 1. */
internal fun speedName(speed: Float): String =
    BigDecimal(speed.toDouble()).setScale(2, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()
