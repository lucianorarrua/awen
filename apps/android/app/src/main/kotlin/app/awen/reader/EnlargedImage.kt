package app.awen.reader

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.focused
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.requestFocus
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.text
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import app.awen.core.Block
import app.awen.core.Image
import app.awen.core.readOf
import java.io.File
import java.math.BigDecimal
import java.math.RoundingMode
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How an image is moved in the room that shows it. At 1 it fits, and then it is in the middle. */
internal class Zoom {
    var scale by mutableFloatStateOf(1f)
        private set

    /** How far its middle is from that of the room, in pixels. */
    var moved by mutableStateOf(Offset.Zero)
        private set

    /** The image as it [fits] in the [room]. */
    var fits = Size.Zero
    var room = Size.Zero

    val fitted get() = scale <= 1.001f

    /** Counts what moved it. What is still gliding stops when something else does. */
    private var moves = 0

    /** The zoom that it glides to, or has. */
    private var goal = 1f

    /** Zooms [times] around a point of the room, and moves by [pan]. It never leaves an empty edge that it could fill. */
    fun change(point: Offset, pan: Offset, times: Float) {
        moves++
        val to = (scale * times).coerceIn(1f, MOST)
        goal = to
        val from = point - Offset(room.width / 2, room.height / 2)
        moved = within(to, from + (moved - from) * (to / scale) + pan)
        scale = to
    }

    private fun within(scale: Float, place: Offset): Offset {
        val x = ((fits.width * scale - room.width) / 2).coerceAtLeast(0f)
        val y = ((fits.height * scale - room.height) / 2).coerceAtLeast(0f)
        return Offset(place.x.coerceIn(-x, x), place.y.coerceIn(-y, y))
    }

    /** From fitted to [NEAR] around this point, and back from any other. */
    suspend fun toggle(point: Offset) = glide(if (goal <= 1.001f) NEAR else 1f, point)

    /** A step in or out around the middle, for who cannot pinch. */
    suspend fun step(times: Float) = glide((goal * times).coerceIn(1f, MOST), Offset(room.width / 2, room.height / 2))

    private suspend fun glide(to: Float, point: Offset) {
        val mine = ++moves
        goal = to
        val (from, start) = scale to moved
        val middle = point - Offset(room.width / 2, room.height / 2)
        val end = within(to, middle + (start - middle) * (to / from))
        Animatable(0f).animateTo(1f, tween(GLIDE_MS, easing = TURN_EASING)) {
            if (moves == mine) {
                scale = lerp(from, to, value)
                moved = lerp(start, end, value)
            }
        }
    }

    companion object {
        /** What a double tap goes to. */
        const val NEAR = 3f
        const val MOST = 8f
        private const val GLIDE_MS = 250
    }
}

/**
 * An image over the whole screen, in the colors it has on the page. Two fingers zoom it, one moves it, and a double tap
 * goes in and out. It takes the focus, which stays in it.
 */
@Composable
internal fun EnlargedImage(
    image: Image,
    reading: Reading,
    look: IllustrationLook,
    sideways: Boolean,
    /** The room under what is at the bottom, as in the dock. */
    below: Dp,
    onClose: () -> Unit,
) {
    val palette = LocalPalette.current
    val appear = remember { Animatable(0f) }
    LaunchedEffect(Unit) { appear.animateTo(1f, tween(APPEAR_MS)) }
    val zoom = remember(image) { Zoom() }
    val title = stringResource(R.string.enlarged_image)
    val close = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    val frame = Modifier.fillMaxSize().graphicsLayer { alpha = appear.value }.background(palette.ground)
        // Nothing goes through to the page.
        .pointerInput(Unit) { detectTapGestures { } }
        .semantics {
            paneTitle = title
            isTraversalGroup = true
        }
        // Tab goes from the image to the button and back, and never to the page behind.
        .onPreviewKeyEvent { event ->
            if (event.key != Key.Tab) return@onPreviewKeyEvent false
            if (event.type == KeyEventType.KeyDown) {
                val way = if (event.isShiftPressed) FocusDirection.Previous else FocusDirection.Next
                if (!focusManager.moveFocus(way) && !focusManager.moveFocus(if (event.isShiftPressed) FocusDirection.Next else FocusDirection.Previous)) {
                    close.requestFocus()
                }
            }
            true
        }
        .focusProperties { onExit = { cancelFocusChange() } }
        .focusGroup()
    val picture = image as? Block.Picture
    val caption: @Composable (Modifier) -> Unit = { place ->
        picture?.caption?.let {
            BasicText(
                remember(picture) { scripted(it, picture.captionScripts) },
                // The image says it to a screen reader. Its room stays while it is out of sight, so that nothing moves.
                place.clearAndSetSemantics {}.graphicsLayer { alpha = if (zoom.fitted) 1f else 0f }.verticalScroll(rememberScrollState()),
                captionStyle(look, reading.language),
            )
        }
    }
    // On the page, where the color of play would be lost: in the light of Heather it is that of the page.
    val button: @Composable (Modifier) -> Unit = { place ->
        Box(
            place.clip(RoundedCornerShape(4.dp)).background(palette.voice).takesFocus(close).press(palette.voiceInk, onClick = onClose),
            contentAlignment = Alignment.Center,
        ) {
            Text(stringResource(R.string.close), color = palette.voiceInk, style = chrome(15f, 18f, 600), maxLines = 1)
        }
    }
    if (sideways) {
        val beside = WindowInsets.safeDrawing.only(WindowInsetsSides.Right + WindowInsetsSides.Vertical)
        Row(frame) {
            Whole(image, reading, zoom, Modifier.weight(1f).fillMaxHeight().windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Left + WindowInsetsSides.Vertical)))
            // The button is where play was.
            Column(
                Modifier.fillMaxHeight().windowInsetsPadding(beside).width(DOCK_WIDTH).padding(start = 8.dp, end = 8.dp, top = 16.dp, bottom = below),
                verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.Bottom),
            ) {
                caption(Modifier.weight(1f, fill = false))
                button(Modifier.fillMaxWidth().heightIn(min = 64.dp))
            }
        }
    } else {
        Column(frame.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)), horizontalAlignment = Alignment.CenterHorizontally) {
            Whole(image, reading, zoom, Modifier.weight(1f).fillMaxWidth())
            Row(
                Modifier.width(look.width + 32.dp).padding(start = 16.dp, end = 12.dp, top = 12.dp, bottom = below),
                horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.End),
                verticalAlignment = Alignment.Bottom,
            ) {
                caption(Modifier.weight(1f).heightIn(max = look.half / 2))
                button(Modifier.size(88.dp, 64.dp))
            }
        }
    }
}

/** The image itself, which fits in this room until it is zoomed. */
@Composable
private fun Whole(image: Image, reading: Reading, zoom: Zoom, modifier: Modifier) {
    val palette = LocalPalette.current
    val scope = rememberCoroutineScope()
    val caption = remember(image) { (image as? Block.Picture)?.let { its -> its.caption?.let { readOf(it, its.captionScripts) } } }
    val says = nameOf(image, reading.language, caption)
    val resources = LocalResources.current
    val zoomIn = stringResource(R.string.zoom_in)
    val zoomOut = stringResource(R.string.zoom_out)
    val source = remember { MutableInteractionSource() }
    val isFocused by source.collectIsFocusedAsState()
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        // As for the card of a word: Android has to know of it first.
        delay(TOLD_MS)
        focus.requestFocus()
    }
    val images = LocalImages.current
    val coloring = image.coloring(palette, enlarged = true)
    val file = File(reading.folder, image.image)
    val pixels by produceState<Pixels>(Pixels.Waiting, file, coloring) {
        // Only one is open like this, and it can be as large as all the others together.
        val its = image.pixels()
        val less = if (its == null) 1f else minOf(1f, LARGEST_SIDE / its.maxDimension)
        value = images.open(file, its?.let { it * less } ?: Size(LARGEST_SIDE, LARGEST_SIDE), coloring, keep = false)
    }
    BoxWithConstraints(
        modifier
            .clearAndSetSemantics {
                text = says
                role = Role.Image
                focused = isFocused
                requestFocus { focus.requestFocus() }
                if (pixels is Pixels.Unreadable) {
                    stateDescription = resources.getString(R.string.image_unreadable)
                    return@clearAndSetSemantics
                }
                // Read here, so that a zoom only draws again and lays nothing out.
                val times = BigDecimal(zoom.scale.toDouble()).setScale(1, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()
                stateDescription = resources.getString(R.string.zoom_value, times)
                customActions = listOfNotNull(
                    CustomAccessibilityAction(zoomIn) { scope.launch { zoom.step(STEP) }; true }.takeIf { zoom.scale < Zoom.MOST },
                    CustomAccessibilityAction(zoomOut) { scope.launch { zoom.step(1 / STEP) }; true }.takeIf { !zoom.fitted },
                )
            }
            .pointerInput(zoom) { detectTransformGestures { point, pan, by, _ -> zoom.change(point, pan, by) } }
            .pointerInput(zoom) { detectTapGestures(onDoubleTap = { scope.launch { zoom.toggle(it) } }) }
            .onKeyEvent { event ->
                val middle = Offset(zoom.room.width / 2, zoom.room.height / 2)
                val far = zoom.room.minDimension / 4
                val act: () -> Unit = when (event.key) {
                    Key.Plus, Key.Equals, Key.NumPadAdd -> { -> scope.launch { zoom.step(STEP) } }
                    Key.Minus, Key.NumPadSubtract -> { -> scope.launch { zoom.step(1 / STEP) } }
                    Key.DirectionLeft -> { -> zoom.change(middle, Offset(far, 0f), 1f) }
                    Key.DirectionRight -> { -> zoom.change(middle, Offset(-far, 0f), 1f) }
                    Key.DirectionUp -> { -> zoom.change(middle, Offset(0f, far), 1f) }
                    Key.DirectionDown -> { -> zoom.change(middle, Offset(0f, -far), 1f) }
                    else -> return@onKeyEvent false
                }
                if (event.type == KeyEventType.KeyDown) act()
                true
            }
            .takesFocus(focus)
            .focusable(interactionSource = source)
            .focusOutline(palette.ink, isFocused)
            .clipToBounds(),
        contentAlignment = Alignment.Center,
    ) {
        val density = LocalDensity.current
        val room = Size(constraints.maxWidth.toFloat(), constraints.maxHeight.toFloat())
        val fits = with(density) {
            val around = 2 * 16.dp.toPx()
            val known = image.pixels() ?: (pixels as? Pixels.Here)?.whole
            val its = known ?: UNKNOWN
            // A small one is not blown up until nothing can be told in it.
            val most = if (known == null) Float.MAX_VALUE else 2.dp.toPx()
            its * minOf(most, (room.width - around).coerceAtLeast(1f) / its.width, (room.height - around).coerceAtLeast(1f) / its.height)
        }
        zoom.room = room
        zoom.fits = fits
        when (val its = pixels) {
            is Pixels.Here -> Box(
                Modifier.fillMaxSize().drawBehind {
                    val shown = fits * zoom.scale
                    val corner = Offset((size.width - shown.width) / 2, (size.height - shown.height) / 2)
                    image(its.bitmap, Rect(corner + zoom.moved, shown))
                },
            )
            Pixels.Unreadable -> Text(stringResource(R.string.image_unreadable), Modifier.padding(16.dp), color = palette.ink, style = words(15f, 23f))
            Pixels.Waiting -> {}
        }
    }
}

/** The side of an image that is opened to be enlarged. A larger one is opened smaller. */
private const val LARGEST_SIDE = 4096f

/** What each step of who cannot pinch multiplies by. */
private const val STEP = 2f
