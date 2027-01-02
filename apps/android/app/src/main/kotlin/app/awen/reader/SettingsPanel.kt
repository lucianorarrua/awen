package app.awen.reader

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.awen.core.Binding
import app.awen.core.Look
import app.awen.core.PaletteName
import app.awen.core.Settings
import app.awen.core.Theme
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

/** The Book whose look is chosen. */
internal data class DressedBook(val fingerprint: String, val title: String, val suggests: String?)

/**
 * The settings, over the page they change. From the bottom, or [sideways] from the right. It takes the focus as it opens
 * and keeps it until it is closed.
 */
@Composable
internal fun SettingsPanel(
    settings: Settings,
    book: DressedBook,
    /** The phone's own font size already makes the words as large as they get. */
    capped: Boolean,
    edges: Edges?,
    sideways: Boolean,
    change: (Settings.() -> Settings) -> Unit,
    onDone: () -> Unit,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val woven = edges != null
    val ink = palette.bandInk(woven)
    val entrance = remember { Animatable(0f) }
    LaunchedEffect(Unit) { entrance.animateTo(1f, tween(RISE_MS, easing = TURN_EASING)) }
    val focus = remember { FocusRequester() }
    val first = remember { FocusRequester() }
    var onTitle by remember { mutableStateOf(false) }
    val focusManager = LocalFocusManager.current
    LaunchedEffect(Unit) {
        delay(TOLD_MS)
        focus.requestFocus()
    }
    val title = stringResource(R.string.settings)
    val sides = if (sideways) WindowInsetsSides.Right + WindowInsetsSides.Vertical else WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom
    Column(
        modifier
            .graphicsLayer {
                val away = 1 - entrance.value
                if (sideways) translationX = away * size.width else translationY = away * size.height
            }
            .drawBehind { if (sideways) sideGround(palette, woven) else bandGround(palette, edges) }
            // What falls beside its controls does not go through to the page.
            .pointerInput(Unit) {}
            .semantics { isTraversalGroup = true }
            // Tab goes round the controls, and never to the page behind or to the title.
            .onPreviewKeyEvent { event ->
                if (event.key != Key.Tab) return@onPreviewKeyEvent false
                if (event.type == KeyEventType.KeyDown) {
                    val way = if (event.isShiftPressed) FocusDirection.Previous else FocusDirection.Next
                    if (!focusManager.moveFocus(way) || onTitle) {
                        // From one end to the other.
                        first.requestFocus()
                        var more = event.isShiftPressed
                        while (more) more = focusManager.moveFocus(FocusDirection.Next)
                    }
                }
                true
            }
            .focusProperties { onExit = { cancelFocusChange() } }
            .focusGroup()
            .windowInsetsPadding(WindowInsets.safeDrawing.only(sides)),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        val strong = chrome(15f, 18f, 600)
        val width = Modifier.widthIn(max = 480.dp).fillMaxWidth()
        Row(
            width.padding(start = 18.dp, end = 6.dp, top = 2.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val heading = Modifier.focusRequester(focus).onFocusChanged { onTitle = it.isFocused }.focusable().semantics { heading() }
            Text(title, heading, color = ink, style = strong)
            TextButton(stringResource(R.string.done), strong.copy(color = ink), Modifier.focusRequester(first), onDone)
        }
        val scroll = rememberScrollState()
        Column(
            width.weight(1f, fill = false)
                .drawWithContent {
                    drawContent()
                    scrollMark(scroll, ink, size.width - 8.dp.toPx())
                }
                .verticalScroll(scroll).padding(start = 18.dp, end = 18.dp, bottom = 12.dp),
        ) {
            Text(stringResource(R.string.all_books), Modifier.semantics { heading() }, color = ink, style = strong)
            Row(Modifier.fillMaxWidth().clearAndSetSemantics {}, horizontalArrangement = Arrangement.SpaceBetween) {
                SettingName(stringResource(R.string.text_size), ink)
                SettingName(settings.textSize.toString(), ink, weight = 500)
            }
            TextSize(settings.textSize, woven) { size -> change { withTextSize(size) } }
            if (capped) Text(stringResource(R.string.text_capped), Modifier.padding(bottom = 4.dp), color = ink, style = chrome(13f, 16f))
            SettingName(stringResource(R.string.theme), ink)
            val themes = listOf(Theme.PHONE to R.string.theme_phone, Theme.LIGHT to R.string.theme_light, Theme.DARK to R.string.theme_dark)
            Options(
                stringResource(R.string.theme),
                themes.map { (theme, name) -> Option(stringResource(name), settings.theme == theme) { change { withTheme(theme) } } },
                columns = 3,
                edges,
                gap = 0.dp,
            )
            ThisBook(settings, book, edges, change, onOwnLook = {
                change { withOwnLook(book.fingerprint) }
                // The control goes, and the focus with it.
                focus.requestFocus()
            })
        }
    }
}

/** What stays with this Book, set apart from what goes to every other. */
@Composable
private fun ThisBook(settings: Settings, book: DressedBook, edges: Edges?, change: (Settings.() -> Settings) -> Unit, onOwnLook: () -> Unit) {
    val palette = LocalPalette.current
    val woven = edges != null
    val ink = palette.bandInk(woven)
    val look = settings.look(book.fingerprint, book.suggests)
    Spacer(Modifier.padding(top = 12.dp).fillMaxWidth().height(1.dp).background(if (woven) palette.voiceQuiet else palette.unheard))
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(top = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.this_book), Modifier.semantics { heading() }, color = ink, style = chrome(15f, 18f, 600))
            Text(book.title, color = ink, style = chrome(13f, 16f))
        }
        if (look != Look.suggested(book.suggests)) {
            TextButton(stringResource(R.string.own_look), chrome(15f, 18f, 600).copy(color = ink), onClick = onOwnLook)
        }
    }
    SettingName(stringResource(R.string.binding), ink)
    val bindings = listOf(Binding.WOVEN to R.string.woven, Binding.RULED to R.string.ruled)
    BoxWithConstraints {
        // As many to a row as fit, so that more Palettes only add rows.
        val columns = (maxWidth / OPTION_WIDTH).toInt().coerceAtLeast(1)
        Column {
            Options(
                stringResource(R.string.binding),
                bindings.map { (binding, name) ->
                    Option(stringResource(name), look.binding == binding) { change { withBinding(binding, book.fingerprint, book.suggests) } }
                },
                columns,
                edges,
                gap = 0.dp,
            )
            SettingName(stringResource(R.string.palette), ink)
            val palettes = listOf(PaletteName.HEATHER to R.string.heather, PaletteName.OXBLOOD to R.string.oxblood)
            Options(
                stringResource(R.string.palette),
                palettes.map { (name, label) ->
                    Option(stringResource(label), look.palette == name, paletteOf(name, isDark(settings.theme))) {
                        change { withPalette(name, book.fingerprint, book.suggests) }
                    }
                },
                columns,
                edges,
                gap = 0.dp,
            )
        }
    }
}

@Composable
private fun SettingName(text: String, ink: Color, weight: Int = 400) =
    Text(text, Modifier.padding(top = 8.dp, bottom = 2.dp), color = ink, style = chrome(13f, 16f, weight))

@Composable
private fun TextButton(label: String, style: TextStyle, modifier: Modifier = Modifier, onClick: () -> Unit) = Box(
    modifier.heightIn(min = 48.dp).widthIn(min = 64.dp).press(style.color, onClick = onClick).padding(horizontal = 12.dp),
    contentAlignment = Alignment.Center,
) { Text(label, style = style) }

/** A slider between the smallest letter and the largest, each of which takes a step towards its own. */
@Composable
private fun TextSize(size: Int, woven: Boolean, choose: (Int) -> Unit) {
    val palette = LocalPalette.current
    val sizes = Settings.TEXT_SIZES
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Letter(stringResource(R.string.smaller_text), size, 15.dp, spent = size == sizes.first, woven) { choose(size - Settings.TEXT_STEP) }
        val name = stringResource(R.string.text_size)
        val current by rememberUpdatedState(choose)
        val manager = accessibility()
        val source = remember { MutableInteractionSource() }
        val focused by source.collectIsFocusedAsState()
        val (filled, empty, thumb) = if (woven) {
            Triple(palette.voiceInk, palette.voiceQuiet, palette.voiceInk)
        } else {
            Triple(palette.heard, palette.unheard, palette.lit)
        }
        Box(
            Modifier.weight(1f).height(48.dp)
                .semantics {
                    contentDescription = name
                    stateDescription = size.toString()
                    progressBarRangeInfo = ProgressBarRangeInfo(
                        size.toFloat(),
                        sizes.first.toFloat()..sizes.last.toFloat(),
                        steps = sizes.count() - 2,
                    )
                    setProgress { choose(it.roundToInt()); true }
                }
                .onKeyEvent { event ->
                    val way = when (event.key) {
                        Key.DirectionRight -> 1
                        Key.DirectionLeft -> -1
                        else -> return@onKeyEvent false
                    }
                    if (event.type == KeyEventType.KeyDown) choose(size + way * Settings.TEXT_STEP)
                    true
                }
                .focusable(interactionSource = source)
                .pointerInput(Unit) {
                    // TalkBack answers a double tap with a touch in the middle, which is for no size.
                    detectTapGestures { if (!manager.isTouchExplorationEnabled) current(sizeAt(it.x)) }
                }
                .pointerInput(Unit) {
                    detectHorizontalDragGestures { change, _ ->
                        change.consume()
                        current(sizeAt(change.position.x))
                    }
                }
                .drawBehind {
                    val share = (size - sizes.first).toFloat() / (sizes.last - sizes.first)
                    val half = THUMB.toPx() / 2
                    val at = half + share * (this.size.width - 2 * half)
                    val middle = this.size.height / 2
                    val track = 4.dp.toPx()
                    drawRect(empty, Offset(0f, middle - track / 2), Size(this.size.width, track))
                    drawRect(filled, Offset(0f, middle - track / 2), Size(at, track))
                    val high = 28.dp.toPx()
                    drawRect(thumb, Offset(at - half, middle - high / 2), Size(2 * half, high))
                    if (focused) focusOutline(palette.bandInk(woven), Offset.Zero, this.size)
                },
        )
        Letter(stringResource(R.string.larger_text), size, 26.dp, spent = size == sizes.last, woven) { choose(size + Settings.TEXT_STEP) }
    }
}

/** The size that the thumb of the slider has at this place. */
private fun PointerInputScope.sizeAt(x: Float): Int {
    val sizes = Settings.TEXT_SIZES
    val half = THUMB.toPx() / 2
    val share = ((x - half) / (size.width - 2 * half)).coerceIn(0f, 1f)
    val steps = (sizes.last - sizes.first) / sizes.step
    return sizes.first + (share * steps).roundToInt() * sizes.step
}

/** It says the [size] that it left. The one that has nothing left to do is crossed out, and keeps the focus. */
@Composable
private fun Letter(says: String, size: Int, side: Dp, spent: Boolean, woven: Boolean, onClick: () -> Unit) {
    val palette = LocalPalette.current
    val ink = when {
        woven -> if (spent) palette.voiceQuiet else palette.voiceInk
        else -> if (spent) palette.heard else palette.dockInk
    }
    Box(
        Modifier.size(48.dp).press(ink) { if (!spent) onClick() }
            .semantics {
                contentDescription = says
                stateDescription = size.toString()
                if (spent) disabled()
            }
            .drawWithContent {
                drawContent()
                if (!spent) return@drawWithContent
                // 30dp long, at 45 degrees.
                val reach = 10.6.dp.toPx()
                drawLine(ink, center + Offset(-reach, reach), center + Offset(reach, -reach), 2.dp.toPx())
            },
        contentAlignment = Alignment.Center,
    ) {
        val high = with(LocalDensity.current) { side.toSp() }
        Text("A", Modifier.clearAndSetSemantics {}, color = ink, style = TextStyle(fontFamily = Besley, fontWeight = FontWeight.Normal, fontSize = high))
    }
}

/** On its side it stands beside the page, with a line between the two. */
private fun DrawScope.sideGround(palette: Palette, woven: Boolean) {
    drawRect(if (woven) palette.voice else palette.dock)
    drawRect(if (woven) palette.voiceQuiet else palette.unheard, size = Size(1.5.dp.toPx(), size.height))
}

private val THUMB = 8.dp
private val OPTION_WIDTH = 132.dp
private const val RISE_MS = 250
