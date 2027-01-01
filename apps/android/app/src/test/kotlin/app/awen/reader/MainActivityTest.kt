package app.awen.reader

import androidx.core.view.WindowCompat
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class MainActivityTest {
    /** The dock under it is dark in both themes, also in the Library, and the phone here is in light. */
    @Test
    fun `the icons of the navigation bar are light`() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).create().get()

        assertFalse(WindowCompat.getInsetsController(activity.window, activity.window.decorView).isAppearanceLightNavigationBars)
    }
}
