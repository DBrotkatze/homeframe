package app.homeframe.tv

import com.google.zxing.common.BitMatrix
import com.google.zxing.qrcode.decoder.Decoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The guests' Wi-Fi on a TV (GuestWifi.kt, #370): the card the server sends, and a code that reads back. */
class GuestWifiTest {
    private fun answer(s: String): JsonObject = Json.parseToJsonElement(s).jsonObject

    /** What a phone's scanner reads from the modules the screen draws. */
    private fun read(m: QrModules): String {
        val bits = BitMatrix(m.size)
        for (y in 0 until m.size) for (x in 0 until m.size) if (m.dark(x, y)) bits.set(x, y)
        return Decoder().decode(bits).text
    }

    @Test fun theCardIsReadAndANoIsNoCard() {
        val c = GuestWifi.card(answer("""{"ok":true,"wifi":{"ssid":"Visitors","security":"WPA",
            "qr":"WIFI:T:WPA;S:Visitors;P:welcome-in-42;;","words":true,"password":"welcome-in-42"}}"""))
        assertEquals(WifiCard("Visitors", "WPA", "WIFI:T:WPA;S:Visitors;P:welcome-in-42;;", "welcome-in-42"), c)
        assertFalse(c!!.asks)
        assertNull(GuestWifi.card(answer("""{"ok":false,"code":"not_here"}""")))
        assertNull(GuestWifi.card(answer("""{"ok":true,"wifi":{"ssid":"","qr":"WIFI:;;"}}""")))
        assertNull(GuestWifi.card(null))
    }

    @Test fun aKidOrGuestTvHasTheCodeAndIsToldToAsk() {
        val c = GuestWifi.card(answer("""{"ok":true,"wifi":{"ssid":"Visitors","security":"WPA",
            "qr":"WIFI:T:WPA;S:Visitors;P:welcome-in-42;H:true;;","words":false,"hidden":true}}"""))!!
        assertEquals("", c.password)
        assertTrue(c.asks && c.hidden)
        // an open network has no password to ask for
        assertFalse(WifiCard("Cafe", "nopass", "WIFI:T:nopass;S:Cafe;;").asks)
    }

    @Test fun theCodeReadsBackAsTheServerWroteIt() {
        for (text in listOf(
            "WIFI:T:WPA;S:Visitors;P:welcome-in-42;;",
            """WIFI:T:WPA;S:"CAFE";P:a\;b\,c;H:true;;""",
            // past ASCII: UTF-8, said so in the code, so the name is not mangled
            "WIFI:T:WPA;S:Café 5G;P:pässwörd;;",
            "WIFI:T:WPA;S:ゲスト;P:" + "x".repeat(63) + ";;",
        )) {
            val m = GuestWifi.modules(text)
            assertNotNull(text, m)
            assertEquals(text, read(m!!))
        }
    }

    @Test fun theWordsAreInEveryLanguageTheTvSpeaks() {
        for (tag in listOf("", "de", "ar")) {
            val say = ResWords(tag)
            for (id in listOf(R.string.wifi_title, R.string.wifi_scan, R.string.wifi_ask, R.string.wifi_none, R.string.wifi_hidden)) {
                assertTrue(say.s(id).isNotBlank())
            }
        }
        assertEquals("Gäste-WLAN", ResWords("de").s(R.string.wifi_title))
    }
}
