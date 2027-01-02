package app.awen.reader

import android.app.Activity
import android.view.WindowInsets as ViewInsets
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.areStatusBarsVisible
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.core.view.WindowCompat

/**
 * Has the phone's status bar [shown] over this screen or not. With the phone on its side it is not: it would be over the
 * page and the dock at once, and no color of its icons can be seen on both.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun StatusBar(shown: Boolean) {
    val view = LocalView.current
    // Android can drop the request of a window still being made, as after a rotation, so it asks again on the focus and
    // while it shows.
    val focused = LocalWindowInfo.current.isWindowFocused
    val shows = WindowInsets.areStatusBarsVisible
    LaunchedEffect(shown, focused, shows) {
        val window = (view.context as? Activity)?.window ?: return@LaunchedEffect
        val bars = WindowCompat.getInsetsController(window, view)
        if (shown) bars.show(ViewInsets.Type.statusBars()) else bars.hide(ViewInsets.Type.statusBars())
    }
    DisposableEffect(Unit) {
        onDispose {
            val activity = view.context as? Activity
            // The screen that replaces this one after a rotation decides for itself.
            if (activity != null && !activity.isChangingConfigurations) {
                WindowCompat.getInsetsController(activity.window, view).show(ViewInsets.Type.statusBars())
            }
        }
    }
}
