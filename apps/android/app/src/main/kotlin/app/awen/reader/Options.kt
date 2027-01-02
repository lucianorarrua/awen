package app.awen.reader

import android.view.accessibility.AccessibilityManager
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** One of several, of which one is [chosen]. */
internal class Option(
    val label: String,
    val chosen: Boolean,
    /** Shown beside its name, when it is one. */
    val palette: Palette? = null,
    /** How many columns it takes. */
    val span: Int = 1,
    val take: () -> Unit,
)

/**
 * The options in rows of [columns], as the Binding draws them: patches of a blanket, or without [edges] bars of music.
 * [focus] goes to the chosen one. Each says for a screen reader that it is of [name]: a pane with a title would say it
 * once, but TalkBack then takes its focus to the first thing on the screen.
 */
@Composable
internal fun Options(name: String, options: List<Option>, columns: Int, edges: Edges?, gap: Dp, focus: FocusRequester? = null) {
    val rows = mutableListOf(mutableListOf<Option>())
    for (option in options) {
        if (rows.last().sumOf { it.span } + option.span > columns) rows += mutableListOf<Option>()
        rows.last() += option
    }
    Column(Modifier.fillMaxWidth().selectableGroup(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (row in rows) {
            Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(gap)) {
                row.forEachIndexed { i, option ->
                    val its = Modifier.weight(option.span.toFloat()).fillMaxHeight()
                    val focused = if (option.chosen && focus != null) its.takesFocus(focus) else its
                    OptionButton(name, option, edges != null, afterChosen = row.getOrNull(i - 1)?.chosen == true, focused)
                }
                val left = columns - row.sumOf { it.span }
                if (left > 0) Spacer(Modifier.weight(left.toFloat()))
            }
        }
    }
}

@Composable
private fun OptionButton(name: String, option: Option, woven: Boolean, afterChosen: Boolean, modifier: Modifier) {
    val palette = LocalPalette.current
    val ink = when {
        woven -> if (option.chosen) palette.ink else palette.voiceInk
        else -> if (option.chosen) palette.voiceInk else palette.dockInk
    }
    val says = stringResource(R.string.option_of, name, option.label)
    Row(
        modifier.heightIn(min = 48.dp)
            .drawBehind {
                when {
                    option.chosen && woven -> patch(palette)
                    option.chosen -> bar(palette)
                    !woven && !afterChosen -> drawRect(palette.unheard, size = Size(1.dp.toPx(), size.height))
                }
            }
            .press(ink, Role.RadioButton, option.take)
            .semantics {
                contentDescription = says
                selected = option.chosen
            }
            .padding(horizontal = 4.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        option.palette?.let { Swatch(it, ink) }
        Text(option.label, Modifier.clearAndSetSemantics {}, color = ink, style = chrome(15f, 18f, if (option.chosen) 700 else 500), textAlign = TextAlign.Center)
    }
}

/** The page and the voice of a Palette, side by side. */
@Composable
private fun Swatch(palette: Palette, outline: Color) = Box(
    Modifier.size(26.dp, 24.dp).drawBehind {
        val line = 1.dp.toPx()
        drawRect(outline)
        val patch = Size((size.width - 2 * line) / 2, size.height - 2 * line)
        drawRect(palette.ground, Offset(line, line), patch)
        drawRect(palette.voice, Offset(line + patch.width, line), patch)
    },
)

/** The chosen one in a woven Binding: a patch of the blanket turned back over, between two threads. */
private fun DrawScope.patch(palette: Palette) {
    val thread = 1.5.dp.toPx()
    drawRect(palette.ground)
    drawRect(palette.voiceQuiet, size = Size(size.width, thread))
    drawRect(palette.voiceQuiet, Offset(0f, size.height - thread), Size(size.width, thread))
}

@Composable
internal fun accessibility(): AccessibilityManager {
    val context = LocalContext.current
    return remember(context) { context.getSystemService(AccessibilityManager::class.java) }
}

/** Whether something is to take the focus now: with a keyboard or with a screen reader, and not with plain touch. */
@Composable
internal fun givesFocus(): () -> Boolean {
    val input = LocalInputModeManager.current
    val manager = accessibility()
    return { input.inputMode == InputMode.Keyboard || manager.isTouchExplorationEnabled }
}

/**
 * Lets what follows, which is pressed, take the focus when it is asked for, with a keyboard or with a screen reader. With
 * plain touch it takes none, so that no outline is left behind.
 */
@Composable
internal fun Modifier.takesFocus(requester: FocusRequester): Modifier {
    val given = givesFocus()
    return focusRequester(requester).focusProperties { canFocus = given() }
}
