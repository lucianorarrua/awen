package app.awen.reader

import android.view.accessibility.AccessibilityManager
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.FloatState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.AwaitPointerEventScope
import androidx.compose.ui.input.pointer.PointerInputChange
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.focused
import androidx.compose.ui.semantics.requestFocus
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.Hyphens
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.awen.core.Lookup
import app.awen.core.read
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.filterIsInstance

/** How tall the controls of a sentence are when they go under it, with large text. */
internal val CONTROLS_UNDER = 48.dp

internal enum class Cover { NONE, ARRIVING, LEAVING }

/** How a sentence looks: where it goes on the screen, and what of the voice is over it. */
internal data class SentenceLook(
    val gutter: Dp,
    /** What is left of the screen on each side of the page. */
    val left: Dp,
    val right: Dp,
    /** Where the block of the voice starts. */
    val edge: Dp,
    val large: Boolean,
    val size: Dp,
    val edges: Edges?,
    val cover: Cover,
    val repeats: Boolean,
)

/** What is being looked up in one sentence. */
internal class SentenceLookups(
    /** The word with its card open. */
    val lookup: Lookup?,
    /** Whether its translation is open, also while it is still on its way. */
    val opened: Boolean,
    /** How much of its translation is there. Null when it is closed. */
    val share: FloatState?,
    /** Takes the height of the whole translation, and gives the one it takes now. */
    val height: (Int) -> Int,
    /** Whether the focus comes here, as the card that was opened from here closes. */
    val takesFocus: Boolean,
)

internal class SentenceActions(
    val play: () -> Unit,
    val translate: () -> Unit,
    /** For a touch on a margin, which can have something to close instead of doing what it is for. Says whether the page was gliding. */
    val margin: (glided: Boolean, action: () -> Unit) -> Unit,
    /** Something was touched among the words, at this place of their layout, and whether the page was gliding. */
    val touch: (Offset, Boolean) -> Unit,
    /** Looks up the first word, for who cannot touch one. */
    val lookUp: () -> Unit,
    /** Shows one of its images whole, by its index, for who cannot touch it. */
    val enlarge: (Int) -> Unit,
    /** Whether the page moves by itself. A touch then stops it, and is still for what was touched. */
    val gliding: () -> Boolean,
)

@Composable
internal fun SentenceRow(
    row: PageRow.Line,
    look: SentenceLook,
    open: SentenceLookups,
    spoken: Boolean,
    turn: () -> Float,
    others: () -> Float,
    onLayout: (TextLayoutResult) -> Unit,
    actions: SentenceActions,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val sentence = row.sentence
    val style = readingStyle(look.size, look.large, row.reading.language).copy(color = palette.ink)
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    var translated by remember { mutableStateOf<TextLayoutResult?>(null) }
    val playMargin = rememberMargin()
    val translateMargin = rememberMargin()
    val words = remember { MutableInteractionSource() }
    val wordsFocused by words.collectIsFocusedAsState()

    val above = if (row.opensParagraph) 12.dp else 0.dp
    val below = if (row.closesParagraph) 12.dp else 0.dp
    val start = look.left + look.gutter + if (look.large) 10.dp else 14.dp
    val end = look.right + look.gutter + if (look.large) 8.dp else 12.dp
    val controls = if (look.large) CONTROLS_UNDER else 0.dp
    val underWords = if (look.large) 0.dp else 12.dp
    val overTranslation = if (look.large) 8.dp else 0.dp
    val boxes = remember(layout, open.lookup) {
        layout?.let { laidOut -> open.lookup?.parts?.flatMap { laidOut.boxes(it, row.shown) } }.orEmpty()
    }
    val images = imagesIn(row, layout)

    val drawing = Modifier.drawWithContent {
        val top = above.toPx()
        val bottom = size.height - below.toPx()
        val edge = look.edge.toPx()
        val farEdge = size.width - look.right.toPx()
        val gutter = look.gutter.toPx()
        // Where the words' column starts and ends.
        val column = (look.left + look.gutter).toPx()
        val columnEnd = farEdge - gutter
        val line = 1.dp.toPx()
        val textAt = Offset(start.toPx(), top + 12.dp.toPx())
        drawRect(palette.rule, Offset(column - line, top), Size(line, bottom - top))
        drawRect(palette.rule, Offset(columnEnd, top), Size(line, bottom - top))
        drawContent()
        images?.run { draw(palette.ink, textAt) }
        layout?.let { patches(palette, look.edges != null, onVoice = false, it, boxes, textAt, images) }

        val side = 18.dp.toPx()
        val firstLine = style.lineHeight.toPx()
        val y = if (look.large) bottom - 33.dp.toPx() else top + 12.dp.toPx() + (firstLine - side) / 2
        val left = if (look.large) column + 15.dp.toPx() else column - (gutter + side) / 2
        val right = if (look.large) columnEnd - 15.dp.toPx() - side else columnEnd + (gutter - side) / 2
        fun translateSign(color: Color, under: Color, box: Color) {
            if (sentence.translation == null) return
            if (open.opened) {
                val around = 6.dp.toPx()
                drawRoundRect(box, Offset(right - around, y - around), Size(side + 2 * around, side + 2 * around), CornerRadius(2.dp.toPx()))
            }
            icon(Icon.TRANSLATE, if (open.opened) under else color, Offset(right, y), side)
        }
        // Read while drawing, so that neither the turn nor the fade composes the page again.
        val shown = if (spoken || open.opened) 1f else others()
        val playShown = maxOf(shown, playMargin.shown())
        val translateShown = maxOf(shown, translateMargin.shown())
        if (playShown > 0f) icon(Icon.PLAY, palette.quiet.copy(alpha = playShown), Offset(left, y), side)
        if (translateShown > 0f) translateSign(palette.quiet.copy(alpha = translateShown), palette.ground, palette.ink)

        // Drawn over the block, which would cover it.
        fun focus(onBlock: Color) {
            val high = if (look.large) (controls + below).toPx() else size.height
            val wide = if (look.large) size.width / 2 else column
            if (playMargin.focused) focusOutline(onBlock, Offset(0f, size.height - high), Size(wide, high))
            if (translateMargin.focused) {
                val from = if (look.large) size.width / 2 else columnEnd
                focusOutline(onBlock, Offset(from, size.height - high), Size(size.width - from, high))
            }
        }
        fun wordsFocus(color: Color) {
            if (wordsFocused) focusOutline(color, Offset(column, top), Size(columnEnd - column, textAt.y - top + (layout?.size?.height ?: 0) + 12.dp.toPx()))
        }
        if (look.cover == Cover.NONE) {
            focus(palette.ink)
            wordsFocus(palette.ink)
            return@drawWithContent
        }
        val share = turn()
        val swept = edge + share * (farEdge - edge)
        val from = if (look.cover == Cover.ARRIVING) edge else swept
        val to = if (look.cover == Cover.ARRIVING) swept else farEdge
        clipRect(from, -12.dp.toPx(), to, size.height + 12.dp.toPx()) {
            val ruled = look.edges == null
            voiceBlock(palette, look.edges, if (ruled) column - line else edge, if (ruled) columnEnd + line else farEdge, top, bottom)
            layout?.let {
                drawText(it, color = palette.voiceInk, topLeft = textAt)
                images?.run { draw(palette.voiceInk, textAt) }
                patches(palette, !ruled, onVoice = true, it, boxes, textAt, images)
            }
            val folded = open.share?.floatValue ?: 0f
            translated?.takeIf { folded > 0f }?.let {
                // The same place and the same fold as the one underneath.
                val its = textAt.y + (layout?.size?.height ?: 0) + underWords.toPx()
                clipRect(top = its, bottom = bottom - controls.toPx()) {
                    drawText(it, color = palette.voiceAside, alpha = folded, topLeft = Offset(textAt.x, its + overTranslation.toPx()))
                }
            }
            // In a bar of music the controls stay outside it, unless they are under the words.
            val sign = if (!ruled) palette.voiceQuiet else if (look.large) palette.voiceInk else palette.ink
            val under = if (!ruled || look.large) palette.voice else palette.ground
            // No block covers the signs underneath, which would show through the new ones.
            if (ruled) {
                val around = (if (open.opened) 6 else 2).dp.toPx()
                for (x in listOf(left, right)) {
                    drawRect(under, Offset(x - around, y - around), Size(side + 2 * around, side + 2 * around))
                }
            }
            icon(if (look.repeats) Icon.REPEAT else Icon.PLAY, sign, Offset(left, y), side)
            translateSign(sign, under, if (ruled && !look.large) palette.ink else palette.voiceInk)
        }
        // With large text the margin is on the block in both Bindings.
        focus(if (look.cover == Cover.ARRIVING && (look.edges != null || look.large)) palette.voiceInk else palette.ink)
        wordsFocus(if (look.cover == Cover.ARRIVING) palette.voiceInk else palette.ink)
    }

    Box(modifier.then(drawing)) {
        Column {
            Original(row, look, open, spoken, style, words, wordsFocused, start - look.left - look.gutter, above + 12.dp, actions, onLayout = {
                layout = it
                onLayout(it)
            }, Modifier.padding(start = start, end = end, top = above + 12.dp, bottom = underWords))
            val share = open.share
            if (share != null && sentence.translation != null) {
                Translation(
                    sentence.translation!!,
                    look,
                    row.reading.translationLanguage,
                    share,
                    open.height,
                    { translated = it },
                    Modifier.padding(start = start, end = end, top = overTranslation, bottom = if (look.large) 0.dp else 14.dp),
                )
            }
            Spacer(Modifier.height(controls + below))
        }
        // The whole margin beside a sentence answers, with its control in sight or not.
        @Composable
        fun margin(margin: Margin, action: () -> Unit): Modifier {
            val current by rememberUpdatedState(actions)
            val currentAction by rememberUpdatedState(action)
            return Modifier.pointerInput(Unit) {
                touches(within = { true }, { current.gliding() }, onlyGliding = true) { _, _ -> current.margin(true, currentAction) }
            }.clickable(margin.source, indication = null, role = Role.Button, onClick = { actions.margin(false, action) })
        }
        // Without a translation there is nothing on the right, and a touch there is one on the page.
        val translates = sentence.translation != null
        if (look.large) {
            val half = Modifier.fillMaxWidth(0.5f).height(controls + below)
            Box(Modifier.align(Alignment.BottomStart).clearAndSetSemantics {}.then(half).then(margin(playMargin, actions.play)))
            if (translates) Box(Modifier.align(Alignment.BottomEnd).clearAndSetSemantics {}.then(half).then(margin(translateMargin, actions.translate)))
        } else {
            Box(Modifier.matchParentSize().clearAndSetSemantics {}) {
                val high = Modifier.fillMaxHeight().heightIn(min = 48.dp)
                Box(high.width(look.left + look.gutter).then(margin(playMargin, actions.play)))
                if (translates) {
                    Box(high.width(look.right + look.gutter).align(Alignment.CenterEnd).then(margin(translateMargin, actions.translate)))
                }
            }
        }
    }
}

/** The words of the sentence, and the whole sentence for a screen reader. */
@Composable
private fun Original(
    row: PageRow.Line,
    look: SentenceLook,
    open: SentenceLookups,
    spoken: Boolean,
    style: TextStyle,
    source: MutableInteractionSource,
    isFocused: Boolean,
    /** Where the words start, from the rule on the left and from the top of the row. */
    inset: Dp,
    top: Dp,
    actions: SentenceActions,
    onLayout: (TextLayoutResult) -> Unit,
    /** The room around the words. */
    modifier: Modifier,
) {
    val sentence = row.sentence
    val current by rememberUpdatedState(actions)
    val playFrom = stringResource(R.string.play_from_here)
    val state = listOfNotNull(
        stringResource(R.string.being_spoken).takeIf { spoken },
        stringResource(R.string.translation_shown).takeIf { open.opened },
    ).joinToString()
    val translate = stringResource(if (open.opened) R.string.hide_translation else R.string.translate)
    val lookUp = stringResource(R.string.look_up)
    val canLookUp = row.lookups.all.isNotEmpty()
    val unnamed = unnamed()
    val spokenText = remember(sentence, row.reading.language, unnamed) {
        val read = sentence.read { it.description?.ifBlank { null } ?: unnamed(it) }
        buildAnnotatedString { withStyle(inLanguage(row.reading.language)) { append(read) } }
    }
    val images = row.shown.images.size
    // Enter looks a word up, or without any shows the first image.
    val takesFocus = canLookUp || images > 0
    val enlarge = stringResource(R.string.enlarge_image)
    val enlargeOne = List(if (images > 1) images else 0) { stringResource(R.string.enlarge_image_of, it + 1, images) }
    val context = LocalContext.current
    val manager = remember(context) { context.getSystemService(AccessibilityManager::class.java) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(open.takesFocus) {
        if (open.takesFocus) focus.requestFocus()
    }
    Box(
        Modifier
            // One element for TalkBack, so that a long chapter does not have a thousand stops.
            .clearAndSetSemantics {
                text = spokenText
                if (state.isNotEmpty()) stateDescription = state
                focused = isFocused
                requestFocus { focus.requestFocus() }
                customActions = listOfNotNull(
                    CustomAccessibilityAction(playFrom) { current.play(); true },
                    CustomAccessibilityAction(translate) { current.translate(); true }.takeIf { sentence.translation != null },
                    CustomAccessibilityAction(lookUp) { current.lookUp(); true }.takeIf { canLookUp },
                ) + List(images) { i -> CustomAccessibilityAction(enlargeOne.getOrElse(i) { enlarge }) { current.enlarge(i); true } }
            }
            .pointerInput(look.left, look.right, look.gutter, inset, top) {
                val column = (look.left + look.gutter).toPx()..size.width - (look.right + look.gutter).toPx()
                // The margins are not part of the words, though what is under them is.
                // TalkBack answers a double tap on the sentence with a touch in its middle, which is for no word.
                touches(within = { it.x in column && !manager.isTouchExplorationEnabled }, { current.gliding() }) { at, glided ->
                    current.touch(at - Offset(column.start + inset.toPx(), top.toPx()), glided)
                }
            }
            .onKeyEvent { event ->
                val enters = event.key == Key.Enter || event.key == Key.NumPadEnter || event.key == Key.DirectionCenter
                if (!enters || !takesFocus) return@onKeyEvent false
                if (event.type == KeyEventType.KeyUp) if (canLookUp) actions.lookUp() else actions.enlarge(0)
                true
            }
            .focusRequester(focus)
            .focusable(takesFocus, source),
    ) {
        SentenceText(row.shown, style, modifier, onLayout)
    }
}

/** What the sentence means, under it. It opens and closes by its height. */
@Composable
private fun Translation(
    translation: String,
    look: SentenceLook,
    language: String?,
    share: FloatState,
    height: (Int) -> Int,
    onLayout: (TextLayoutResult) -> Unit,
    /** The room around the words. */
    modifier: Modifier,
) {
    val size = look.size * 0.9444f
    val style = readingStyle(size, look.large, language).copy(
        color = LocalPalette.current.ink,
        fontStyle = FontStyle.Italic,
        lineHeight = with(LocalDensity.current) { size.toSp() } * 1.5294f,
    )
    BasicText(
        remember(translation, language) { buildAnnotatedString { withStyle(inLanguage(language)) { append(translation) } } },
        Modifier
            .graphicsLayer {
                alpha = share.floatValue
                clip = true
            }
            .layout { measurable, constraints ->
                val whole = measurable.measure(constraints)
                layout(whole.width, height(whole.height)) { whole.place(0, 0) }
            }
            .fillMaxWidth()
            .then(modifier),
        style,
        onTextLayout = onLayout,
    )
}

/**
 * Gives each touch [within] a part of this element, and whether the page was [gliding] by itself. A page that moves takes
 * the touch to stop, but what was touched still counts then. With [onlyGliding], the others are left to something else.
 */
internal suspend fun PointerInputScope.touches(
    within: (Offset) -> Boolean,
    gliding: () -> Boolean,
    onlyGliding: Boolean = false,
    onTouch: (Offset, glided: Boolean) -> Unit,
) = awaitEachGesture {
    val down = awaitFirstDown(requireUnconsumed = false)
    val glided = down.isConsumed && gliding()
    if (!glided && (down.isConsumed || onlyGliding)) return@awaitEachGesture
    if (!within(down.position)) return@awaitEachGesture
    val up = (if (glided) stillUp(down) else waitForUpOrCancellation()) ?: return@awaitEachGesture
    up.consume()
    onTouch(up.position, glided)
}

/** The end of a touch that the page took to stop, unless it moved the page after that. */
private suspend fun AwaitPointerEventScope.stillUp(down: PointerInputChange): PointerInputChange? {
    while (true) {
        val change = awaitPointerEvent().changes.find { it.id == down.id } ?: return null
        if ((change.position - down.position).getDistance() > viewConfiguration.touchSlop) return null
        if (!change.pressed) return change
    }
}

/** The column beside a sentence that does what its icon says. */
private class Margin(val source: MutableInteractionSource, private val touched: Animatable<Float, *>, private val isFocused: () -> Boolean) {
    val focused get() = isFocused()

    /** How much of its icon is seen because of a touch or of the focus, whatever the voice does. */
    fun shown(): Float = if (focused) 1f else touched.value
}

@Composable
private fun rememberMargin(): Margin {
    val source = remember { MutableInteractionSource() }
    val focused = source.collectIsFocusedAsState()
    // A touch shows the icon at once, and it fades again.
    val touched = remember { Animatable(0f) }
    LaunchedEffect(source) {
        source.interactions.filterIsInstance<PressInteraction>().collectLatest {
            touched.snapTo(1f)
            if (it !is PressInteraction.Press) touched.animateTo(0f, tween(FADE_MS))
        }
    }
    return remember { Margin(source, touched) { focused.value } }
}

@Composable
internal fun readingStyle(size: Dp, large: Boolean, language: String?): TextStyle {
    val font = with(LocalDensity.current) { size.toSp() }
    return words(18f, 28f, language = language).copy(
        fontSize = font,
        lineHeight = font * 1.5556f,
        fontFeatureSettings = null,
        hyphens = if (large) Hyphens.Auto else Hyphens.None,
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
    )
}
