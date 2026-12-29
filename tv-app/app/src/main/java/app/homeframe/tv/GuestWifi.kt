package app.homeframe.tv

import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import com.google.zxing.qrcode.encoder.Encoder
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/**
 * The guests' Wi-Fi card on a TV (#370; the server's moments/wifi.py `card_for_tv`), without
 * Android in the way (unit-tested). A TV the admin ticked, or a Guest TV, has `wifi: true` in
 * its config and a Wi-Fi button on Home (GuestWifiUi.kt); the card is asked for when the screen
 * opens (`tv_wifi` over the socket, backend tv/ha_proxy.py), so the password is never in the
 * config. The code's text is the server's, escaped and quoted there as phones read it; this app
 * only draws it (ZXing's encoder, the QR library Android's own scanners grew from).
 */
data class WifiCard(
    val ssid: String,
    val security: String,
    /** What the code carries: `WIFI:T:WPA;S:…;P:…;;`. */
    val qr: String,
    /** The password in words here: absent on a Kid or Guest TV unless the house allows it. */
    val password: String = "",
    /** The network does not announce its name. */
    val hidden: Boolean = false,
) {
    /** The code only: say how to get on without a camera. */
    val asks get() = password.isEmpty() && security != "nopass"
}

/** A QR code's modules, dark or light, [size] by [size], without the quiet zone. */
class QrModules(val size: Int, private val dark: BooleanArray) {
    fun dark(x: Int, y: Int) = dark[y * size + x]
}

object GuestWifi {
    const val SCREEN = "wifi"
    /** The light border a scanner needs around the code, in modules. */
    const val QUIET = 4

    /** The card in a `tv_answer` to `tv_wifi`; null when the server said no or did not answer. */
    fun card(answer: JsonObject?): WifiCard? {
        if ((answer?.get("ok") as? JsonPrimitive)?.booleanOrNull != true) return null
        val w = answer["wifi"] as? JsonObject ?: return null
        val ssid = w.str("ssid").orEmpty()
        val qr = w.str("qr").orEmpty()
        if (ssid.isEmpty() || !qr.startsWith("WIFI:")) return null
        return WifiCard(ssid, w.str("security") ?: "WPA", qr, w.str("password").orEmpty(),
            (w["hidden"] as? JsonPrimitive)?.booleanOrNull == true)
    }

    /** The code for [text] at the screens' level (M); null when it cannot be made. Plain ASCII is
     *  encoded as it is; anything else as UTF-8, said so in the code (ECI), so "Café" stays "Café". */
    fun modules(text: String): QrModules? = runCatching {
        val hints = if (text.all { it.code < 128 }) emptyMap() else mapOf(EncodeHintType.CHARACTER_SET to "UTF-8")
        val m = Encoder.encode(text, ErrorCorrectionLevel.M, hints).matrix
        QrModules(m.width, BooleanArray(m.width * m.height) { m.get(it % m.width, it / m.width).toInt() == 1 })
    }.getOrNull()

    private fun JsonObject.str(k: String): String? = (this[k] as? JsonPrimitive)?.contentOrNull
}
