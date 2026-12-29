package app.homeframe.tv

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Games on the TV (Games.kt, #355): the server's answer, and only its own game screen opens. */
class GamesTest {
    private fun answer(s: String): JsonObject = Json.parseToJsonElement(s).jsonObject
    private val hub = "http://192.0.2.10:8520"
    init { Words.say = ResWords() }   // the TV's English words, as ModelTest reads bundles

    @Test fun theAnswerGivesThePageOrNothing() {
        assertEquals("http://192.0.2.10:8080/games/screen?ticket=abc",
            Games.url(answer("""{"type":"tv_answer","id":3,"ok":true,"url":"http://192.0.2.10:8080/games/screen?ticket=abc"}""")))
        assertNull(Games.url(answer("""{"ok":false,"error":"Games are off"}""")))
        assertNull(Games.url(answer("""{"ok":true}""")))
        assertNull(Games.url(answer("""{"ok":true,"url":""}""")))
        assertNull(Games.url(answer("""{"ok":true,"url":5}""")))
        assertNull(Games.url(answer("""{"url":"http://192.0.2.10:8080/games/screen"}""")))
        assertNull(Games.url(null))
    }

    @Test fun theGameScreenOnTheTvsOwnServerOpens() {
        assertTrue(Games.safeUrl("http://192.0.2.10:8080/games/screen?ticket=abc", hub))
        assertTrue(Games.safeUrl("https://192.0.2.10/games/screen?ticket=abc", hub))
        // any port on the same host: the web page's port is not the TV's
        assertTrue(Games.safeUrl("http://192.0.2.10:8520/games/screen?ticket=abc", hub))
        assertTrue(Games.safeUrl("http://hub.local:8080/games/screen?ticket=x", "http://HUB.local:8520"))
    }

    @Test fun anythingElseDoesNot() {
        for (u in listOf(
            "http://192.0.2.11:8080/games/screen?ticket=abc",   // another host
            "http://192.0.2.10.evil.example/games/screen",       // starts with the hub's host
            "http://192.0.2.10@evil.example/games/screen",       // user part: the host is evil
            "http://evil.example@192.0.2.10/games/screen",       // a user part at all
            "http://192.0.2.10:8080/games/other",
            "http://192.0.2.10:8080/games/screen/",
            "http://192.0.2.10:8080/",
            "http://192.0.2.10:8080/games/%73creen",
            "javascript:alert(1)",
            "file:///sdcard/games/screen",
            "ftp://192.0.2.10/games/screen",
            "content://192.0.2.10/games/screen",
            "",
            "not a url",
        )) assertFalse(u, Games.safeUrl(u, hub))
        // no hub address: nothing opens
        assertFalse(Games.safeUrl("http://192.0.2.10:8080/games/screen", ""))
    }

    @Test fun thePageMayMoveOnlyWithinItsServer() {
        assertTrue(Games.staysOn("http://192.0.2.10:8080/games/play?round=2", hub))
        assertFalse(Games.staysOn("https://example.com/", hub))
        assertFalse(Games.staysOn("intent://scan#Intent;end", hub))
        assertFalse(Games.staysOn("http://192.0.2.10@example.com/", hub))
    }

    @Test fun aBundleWithoutGamesHasNoButton() {
        assertFalse(json.decodeFromString<Bundle>("{}").games)
        assertTrue(json.decodeFromString<Bundle>("""{"games":true}""").games)
    }

    @Test fun theWordsAreInEveryLanguageTheTvSpeaks() {
        for (tag in listOf("", "de", "ar")) {
            val say = ResWords(tag)
            for (id in listOf(R.string.games_title, R.string.games_opening, R.string.games_failed)) {
                assertTrue(say.s(id).isNotBlank())
            }
        }
        assertEquals("Spiele", ResWords("de").s(R.string.games_title))
        assertEquals("Games couldn't open. Try again in a moment.", ResWords().s(R.string.games_failed))
    }
}
