package app.homeframe.tv

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

/**
 * The guests' Wi-Fi (its data: GuestWifi.kt): the code a phone's camera joins with, the network's
 * name, and the password in words where the server sent it. Opened by Home's Wi-Fi button; Back
 * returns home. Nothing on it is pressed, so the screen itself holds the highlight.
 */
@Composable
fun GuestWifiScreen(look: Look) {
    var card by remember { mutableStateOf<WifiCard?>(null) }
    var read by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { card = GuestWifi.card(HubAsk.ask("tv_wifi")); read = true }
    val focus = remember { FocusRequester() }
    Column(Modifier.fillMaxSize().background(look.veil(.8f)).padding(horizontal = SAFE_X, vertical = SAFE_Y)
        .focusRequester(focus).focusable()) {
        T(stringResource(R.string.wifi_title), 34, look.text, FontWeight.Medium)
        Spacer(Modifier.height(20.dp))
        val c = card
        when {
            !read -> T(stringResource(R.string.wifi_loading), 24, look.sub)
            c == null -> T(stringResource(R.string.wifi_none), 24, look.sub, maxLines = 2)
            else -> Row(verticalAlignment = Alignment.CenterVertically) {
                QrCode(c.qr, stringResource(R.string.wifi_code), Modifier.size(QR_SIZE))
                Spacer(Modifier.width(40.dp))
                Column(Modifier.weight(1f)) {
                    T(stringResource(R.string.wifi_network), 18, look.sub)
                    T(c.ssid, 32, look.text, FontWeight.Medium, maxLines = 2)
                    if (c.password.isNotEmpty()) {
                        Spacer(Modifier.height(16.dp))
                        T(stringResource(R.string.wifi_password), 18, look.sub)
                        // up to 63 characters: it wraps rather than hides its end
                        T(c.password, 28, look.text, FontWeight.Medium, maxLines = 3)
                    }
                    Spacer(Modifier.height(20.dp))
                    T(stringResource(R.string.wifi_scan), 20, look.sub, maxLines = 2)
                    if (c.asks) T(stringResource(R.string.wifi_ask), 20, look.sub, maxLines = 2)
                    if (c.hidden) T(stringResource(R.string.wifi_hidden), 20, look.sub, maxLines = 2)
                }
            }
        }
    }
    LaunchedEffect(Unit) { withFrameNanos { }; runCatching { focus.requestFocus() } }
}

/** Fits the screen's height under the title on a 540 dp tall TV, with room to spare. */
private val QR_SIZE = 320.dp

/** The code, black on white whatever the theme (a scanner wants the contrast), with its quiet zone. */
@Composable
private fun QrCode(text: String, says: String, modifier: Modifier) {
    val modules = remember(text) { GuestWifi.modules(text) } ?: return
    Canvas(modifier.clip(RoundedCornerShape(12.dp)).background(Color.White).semantics { contentDescription = says }) {
        val box = modules.size + GuestWifi.QUIET * 2
        val cell = size.minDimension / box
        for (y in 0 until modules.size) for (x in 0 until modules.size) {
            if (!modules.dark(x, y)) continue
            // a hair over a cell, so no seam shows between neighbours
            drawRect(Color.Black, Offset((x + GuestWifi.QUIET) * cell, (y + GuestWifi.QUIET) * cell), Size(cell + .5f, cell + .5f))
        }
    }
}
