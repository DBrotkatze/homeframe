package app.homeframe.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Jellyfin's and Emby's rows on the TV (#354): the hub's answer, the tabs, the links into their apps. */
class LibraryRowsTest {
    private val body = """
        {"servers": [
          {"kind": "jellyfin", "name": "Den", "app": "org.jellyfin.androidtv", "updated": 1.0,
           "rows": {"new": [{"rating_key": "0000000000000000000000000000a103", "server": "jellyfin", "title": "The Tide",
                             "poster": "/media/jellyfin/image/0000000000000000000000000000a103/poster", "year": 2024, "added": 1766000000.5}],
                    "continue": [{"rating_key": "b1", "server": "jellyfin", "title": "Harbor", "progress": 0.4, "left_min": 31}],
                    "next_up": [], "favorites": null}},
          {"kind": "emby", "name": "", "app": "tv.emby.embyatv", "rows": {"next_up": [{"rating_key": "105", "server": "emby", "title": "Show", "episode": "S1 · E2"}]}},
          {"kind": "plex", "name": "not ours", "rows": {}}
        ]}
    """.trimIndent()

    @Test fun `the hub's answer reads into each server's lists`() {
        val servers = LibraryRows.parse(body)
        assertEquals(listOf("jellyfin", "emby"), servers.map { it.kind })
        val den = servers[0]
        assertEquals("Den", den.name)
        assertEquals("The Tide", den.new.single()["title"])
        assertEquals(2024L, den.new.single()["year"])
        assertEquals(0.4, (den.continueWatching.single()["progress"] as Number).toDouble(), 1e-9)
        assertTrue(den.nextUp.isEmpty() && den.favorites.isEmpty())
        // a server without a name is called what it is
        assertEquals("Emby", servers[1].name)
    }

    @Test fun `a broken answer is no servers`() {
        assertTrue(LibraryRows.parse("not json").isEmpty())
        assertTrue(LibraryRows.parse("{}").isEmpty())
    }

    @Test fun `the tabs leave empty lists out and say whose they are`() {
        val tabs = LibraryRows.tabs(LibraryRows.parse(body)).map { it.first }
        assertEquals(listOf("jellyfin/New", "jellyfin/Continue", "emby/Next up"), tabs)
        assertEquals("emby" to "Next up", LibraryRows.tabOf("emby/Next up"))
        // Plex's own tabs and a season's are not these
        assertNull(LibraryRows.tabOf("New"))
        assertNull(LibraryRows.tabOf("For Halloween"))
        assertNull(LibraryRows.tabOf("plex/New"))
    }

    @Test fun `search results read the same way`() {
        val found = LibraryRows.results("""{"results": [{"rating_key": "105", "server": "emby", "title": "Show"}]}""")
        assertEquals("emby", found.single()["server"])
        assertTrue(LibraryRows.results("{}").isEmpty())
    }

    @Test fun `Jellyfin's app reads an id as a UUID`() {
        assertEquals("00000000-0000-0000-0000-00000000a103", LibraryLinks.jellyfinUuid("0000000000000000000000000000a103"))
        assertEquals("00000000-0000-0000-0000-00000000a103", LibraryLinks.jellyfinUuid("00000000-0000-0000-0000-00000000A103"))
        assertNull(LibraryLinks.jellyfinUuid("105"))
        assertNull(LibraryLinks.jellyfinUuid("z000000000000000000000000000a103"))
    }

    @Test fun `Emby's link opens the item's page`() {
        assertEquals("embyatv://tv.emby.embyatv/play/105", LibraryLinks.embyLink("105"))
        assertNull(LibraryLinks.embyLink(""))
        assertNull(LibraryLinks.embyLink("../x"))
    }

    @Test fun `each server opens its own app`() {
        assertEquals("org.jellyfin.androidtv", LibraryLinks.appFor("jellyfin"))
        assertEquals("tv.emby.embyatv", LibraryLinks.appFor("emby"))
        assertNull(LibraryLinks.appFor("plex"))
    }

    @Test fun `the hub's artwork goes with the TV's token`() {
        assertTrue(PlexSource.onHub("/media/jellyfin/image/a1/poster"))
        assertEquals("tok", PlexSource.request("/media/emby/image/105/poster", "http://hub.example:8520", "http://ha.example:8123", "tok")
            .header("x-device-token"))
    }

    @Test fun `a season's title from Jellyfin says so`() {
        val item = SeasonalItem(rating_key = "a1", title = "Hocus", poster = "/media/jellyfin/image/a1/poster", server = "jellyfin")
        val map = item.asPlexItem("http://hub")
        assertEquals("jellyfin", map["server"])
        assertEquals("http://hub/media/jellyfin/image/a1/poster", map["poster"])
        assertNull(SeasonalItem(rating_key = "9").asPlexItem("http://hub")["server"])
    }
}
