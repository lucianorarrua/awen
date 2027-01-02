package app.awen.reader

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.StartOffset
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.focused
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.requestFocus
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.text
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import app.awen.core.Lookup
import app.awen.core.Meaning
import app.awen.core.Toggled
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How the card looks where it is. */
internal class CardLook(
    /** Of the reading text, which that of the card goes with. */
    val textSize: Dp,
    /** The controls go under the words. */
    val large: Boolean,
    /** Null in the ruled Binding. */
    val edges: Edges?,
    /** What the words take up to. More than that scrolls inside. */
    val wordsHeight: Dp,
    /** Those of the system beside it, which its color fills. */
    val insets: WindowInsets,
)

internal class CardActions(
    /** Null when there is nothing to hear. */
    val hear: (() -> Unit)?,
    /** Null when the word has no meaning to keep. */
    val save: SaveAction?,
    /** Null when the sentence is not offered. */
    val sentence: (() -> Unit)?,
    /** To the next word, or with -1 to the previous one. Null when there is none. */
    val step: (Int) -> (() -> Unit)?,
    val close: () -> Unit,
)

internal class SaveAction(
    val saved: Boolean,
    /** What could not be done at the last tap. */
    val failure: Toggled?,
    val toggle: () -> Unit,
)

/**
 * What a word, or the expression it belongs to, means where it was touched. It has no meaning to show when the word has
 * none of its own, and says so. It takes the focus for each [focusRequest], which is null when a touch opened it.
 */
@Composable
internal fun WordCard(
    lookup: Lookup,
    language: String,
    translationLanguage: String?,
    look: CardLook,
    sounding: Boolean,
    focusRequest: Int?,
    actions: CardActions,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val appear = remember { Animatable(0f) }
    LaunchedEffect(Unit) { appear.animateTo(1f, tween(APPEAR_MS)) }
    val woven = look.edges != null
    val ink = palette.bandInk(woven)
    val frame = modifier
        // Without a layer of its own, which would cut the edge that is over its top.
        .graphicsLayer {
            alpha = appear.value
            compositingStrategy = CompositingStrategy.ModulateAlpha
        }
        .drawBehind { bandGround(palette, look.edges) }
        // What falls beside its controls does not go through to the page.
        .pointerInput(Unit) {}
        .windowInsetsPadding(look.insets)
        .padding(start = 18.dp, end = 12.dp, top = 12.dp, bottom = 12.dp)
    val words: @Composable (Modifier) -> Unit = {
        CardWords(lookup, language, translationLanguage, look, focusRequest, actions, it)
    }
    val keys: @Composable (Modifier) -> Unit = { place ->
        Row(place, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            actions.hear?.let { hear ->
                val waves = waves(sounding)
                CardKey(stringResource(R.string.hear), stringResource(R.string.hear_word, lookup.text), ink, hear) {
                    icon(Icon.SPEAKER, ink, Offset.Zero, size.width)
                    Icon.WAVES.forEachIndexed { i, wave -> icon(wave, ink.copy(alpha = waves[i].value), Offset.Zero, size.width) }
                }
            }
            actions.save?.let { save ->
                val saved = stringResource(if (save.saved) R.string.saved else R.string.not_saved)
                CardKey(
                    stringResource(if (save.saved) R.string.saved else R.string.save),
                    stringResource(R.string.save_word, lookup.text),
                    ink,
                    save.toggle,
                    Modifier.semantics {
                        toggleableState = ToggleableState(save.saved)
                        stateDescription = saved
                    },
                ) {
                    if (save.saved) scale(size.width / 24, pivot = Offset.Zero) { drawPath(Icon.SAVE.path, ink) }
                    icon(Icon.SAVE, ink, Offset.Zero, size.width)
                }
            }
            actions.sentence?.let { sentence ->
                CardKey(stringResource(R.string.whole_sentence), stringResource(R.string.translate_sentence), ink, sentence) {
                    icon(Icon.TRANSLATE, ink, Offset.Zero, size.width)
                }
            }
        }
    }
    val failure: @Composable (Modifier) -> Unit = { place ->
        actions.save?.failure?.let { failure ->
            Text(
                stringResource(if (failure == Toggled.NOT_TAKEN_BACK) R.string.could_not_take_back else R.string.could_not_save),
                // A screen reader says a live region when it appears.
                place.semantics { liveRegion = LiveRegionMode.Polite },
                color = ink,
                style = chrome(15f, 18f),
            )
        }
    }
    Column(frame, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (look.large) {
            words(Modifier.fillMaxWidth())
            // Beside the controls there is room for it, and the card does not grow.
            Row(Modifier.align(Alignment.End), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
                failure(Modifier.weight(1f))
                keys(Modifier)
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                words(Modifier.weight(1f))
                keys(Modifier)
            }
        }
        if (!look.large) failure(Modifier)
    }
}

@Composable
private fun CardWords(
    lookup: Lookup,
    language: String,
    translationLanguage: String?,
    look: CardLook,
    focusRequest: Int?,
    actions: CardActions,
    modifier: Modifier,
) {
    val palette = LocalPalette.current
    val meaning = lookup.meaning
    val noMeaning = stringResource(R.string.no_meaning)
    val notTranslated = stringResource(R.string.not_translated)
    val says = when (meaning) {
        is Meaning.Here -> meaning.translation
        Meaning.None -> noMeaning
        Meaning.NotTranslated -> notTranslated
    }
    val translated = translationLanguage?.takeIf { meaning is Meaning.Here }
    val size = with(LocalDensity.current) { min(maxOf(17.sp.toDp(), look.textSize * 0.7f), 26.dp).toSp() }
    val style = TextStyle(fontFamily = Besley, fontSize = size, lineHeight = 1.4.em, color = palette.voiceInk)

    val next = stringResource(R.string.next_word)
    val previous = stringResource(R.string.previous_word)
    val close = stringResource(R.string.close)
    val spoken = remember(lookup, says, language, translated) {
        buildAnnotatedString {
            withStyle(inLanguage(language)) { append(lookup.text) }
            append(": ")
            withStyle(inLanguage(translated)) { append(says) }
        }
    }
    val source = remember { MutableInteractionSource() }
    val isFocused by source.collectIsFocusedAsState()
    val focus = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    LaunchedEffect(focusRequest) {
        if (focusRequest == null) return@LaunchedEffect
        // TalkBack can leave the card without taking the focus from it, and is told only of one that changes.
        if (isFocused) focusManager.clearFocus()
        // Compose tells Android of a focus only on something it told of before, and TalkBack follows what it is told.
        delay(TOLD_MS)
        focus.requestFocus()
    }
    val scroll = rememberScrollState()
    val scope = rememberCoroutineScope()
    LaunchedEffect(lookup) { scroll.scrollTo(0) }
    Column(
        modifier
            .clearAndSetSemantics {
                text = spoken
                liveRegion = LiveRegionMode.Polite
                focused = isFocused
                requestFocus { focus.requestFocus() }
                customActions = listOf(1 to next, -1 to previous).mapNotNull { (way, name) ->
                    actions.step(way)?.let { step -> CustomAccessibilityAction(name) { step(); true } }
                } + CustomAccessibilityAction(close) { actions.close(); true }
            }
            .onKeyEvent { event ->
                val down = when (event.key) {
                    Key.PageDown -> 1
                    Key.PageUp -> -1
                    else -> 0
                }
                if (down != 0) {
                    // About a line stays in sight, to go on from.
                    if (event.type == KeyEventType.KeyDown) scope.launch { scroll.animateScrollBy(down * 0.75f * scroll.viewportSize) }
                    return@onKeyEvent true
                }
                val way = when (event.key) {
                    Key.DirectionRight -> 1
                    Key.DirectionLeft -> -1
                    else -> return@onKeyEvent false
                }
                // At the last word the key still does nothing else, so that the focus does not leave by surprise.
                if (event.type == KeyEventType.KeyDown) actions.step(way)?.invoke()
                true
            }
            .focusRequester(focus)
            .focusable(interactionSource = source)
            .drawWithContent {
                if (look.edges == null) bar(palette)
                drawContent()
                // Beside the words: past the double barline, or in the room before the controls.
                scrollMark(scroll, if (look.edges == null) palette.dockInk else palette.voiceQuiet, this.size.width + 2.dp.toPx())
                if (!isFocused) return@drawWithContent
                // Woven words have no room around them, so there it goes outside them and the scroll mark.
                val mark = if (look.edges == null) 0f else 4.dp.toPx()
                focusOutline(palette.voiceInk, Offset.Zero, this.size.copy(width = this.size.width + mark), if (look.edges == null) 1.dp else (-4).dp)
            }
            .then(if (look.edges == null) Modifier.padding(start = 14.dp, end = 17.dp, top = 10.dp, bottom = 10.dp) else Modifier)
            .heightIn(max = look.wordsHeight)
            .verticalScroll(scroll),
    ) {
        BasicText(
            buildAnnotatedString {
                withStyle(inLanguage(language).copy(fontSize = 1.1765.em, fontWeight = FontWeight.SemiBold)) { append(lookup.text) }
                (meaning as? Meaning.Here)?.pronunciation?.let { sound ->
                    append("  ")
                    withStyle(SpanStyle(fontFamily = Phonetic, fontSize = 0.8824.em)) { append(betweenSlashes(sound)) }
                }
            },
            style = style,
        )
        BasicText(
            AnnotatedString(says),
            Modifier.padding(top = 2.dp),
            style = style.copy(
                fontStyle = if (meaning is Meaning.Here) FontStyle.Italic else FontStyle.Normal,
                localeList = translated?.let { LocaleList(it) },
            ),
        )
    }
}

/**
 * A pronunciation as it is written, which goes to a line of its own rather than being split between two.
 * A line never breaks before a slash, not even after a space, unless a zero width space allows it.
 */
internal fun betweenSlashes(sound: String) = "\u200b" + "/${sound.replace(' ', '\u00a0')}/".replace(SPLITS, "\u2060")

/** Where a line could be split: after the first slash and before a sign of stress. A word joiner prevents it. */
private val SPLITS = Regex("(?<=^/)|(?=[ˈˌ])")

internal fun inLanguage(language: String?) = SpanStyle(localeList = language?.let { LocaleList(it) })

/** A text of the Book for a screen reader, which says it with the voice of its [language]. */
internal fun said(text: String, language: String?) = buildAnnotatedString { withStyle(inLanguage(language)) { append(text) } }

@Composable
private fun CardKey(
    label: String,
    says: String,
    ink: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    drawing: DrawScope.() -> Unit,
) {
    Column(
        Modifier.widthIn(min = 68.dp).heightIn(min = 64.dp).press(ink, onClick = onClick).semantics { contentDescription = says }.then(modifier),
        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.size(24.dp).drawBehind(drawing))
        Text(label, Modifier.clearAndSetSemantics {}, color = ink, style = chrome(13f, 16f), maxLines = 1)
    }
}

/** How much of each wave is seen: they light up one after the other while the word sounds. */
@Composable
private fun waves(sounding: Boolean): List<State<Float>> {
    if (!sounding) return remember { List(Icon.WAVES.size) { mutableFloatStateOf(1f) } }
    val transition = rememberInfiniteTransition()
    return Icon.WAVES.indices.map {
        transition.animateFloat(0.2f, 1f, infiniteRepeatable(tween(WAVE_MS, easing = LinearEasing), initialStartOffset = StartOffset(it * WAVE_LATER_MS)))
    }
}

/** What opens over the dock: one more band of the blanket, or in the ruled Binding the dock itself. */
internal fun DrawScope.bandGround(palette: Palette, woven: Edges?) {
    if (woven == null) {
        drawRect(palette.dock)
        drawRect(palette.unheard, size = Size(size.width, 1.dp.toPx()))
        return
    }
    // The text ends in a straight line above the pattern.
    val strip = 12.5.dp.toPx()
    drawRect(palette.ground, Offset(0f, -strip), Size(size.width, strip))
    with(woven.up) { draw(palette.edge, 0f, size.width, -woven.height.toFloat()) }
    drawRect(palette.voice)
    drawRect(palette.voiceQuiet, size = Size(size.width, 1.5.dp.toPx()))
}

/** A bar of music on the dock, as the one that holds the words of a card. The dock shows between its closing lines, which may have its own color. */
internal fun DrawScope.bar(palette: Palette) {
    drawRect(palette.voice, size = Size(size.width - 5.dp.toPx(), size.height))
    barlines(palette.lit, 0f, size.width, 0f, size.height)
}

/** There only when not all the words fit. */
internal fun DrawScope.scrollMark(scroll: ScrollState, color: Color, left: Float) {
    if (scroll.maxValue == 0 || scroll.maxValue == Int.MAX_VALUE) return
    val width = 3.dp.toPx()
    val share = scroll.viewportSize.toFloat() / (scroll.viewportSize + scroll.maxValue)
    val high = size.height * share
    val top = (size.height - high) * scroll.value / scroll.maxValue
    drawRect(color, Offset(left, top), Size(width, high))
}

/** More than the tenth of a second that Compose can take to tell Android what is new on the screen. */
internal const val TOLD_MS = 200L
private const val WAVE_MS = 450
private const val WAVE_LATER_MS = 120
