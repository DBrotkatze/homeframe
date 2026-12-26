package app.homeframe.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** Moving through the Live TV guide with the remote (GuideNav), and the channels' own marks (ChannelArt). */
class GuideNavTest {
    private val m = 60_000L
    private fun p(title: String, from: Long, to: Long) = LiveTv.Program("content", title, start = from * m, stop = to * m)
    private fun row(id: String, vararg programs: LiveTv.Program) =
        LiveTv.GuideRow(LiveTv.Channel(id, null, id, null, null), programs.toList())

    // a grid of 8 hours from minute 0; the window shows two
    private val guide = LiveTv.Guide(0, 480 * m, emptyList())
    private val rows = listOf(
        row("films", p("Long film", 0, 150), p("Second film", 150, 260), p("Late film", 260, 480)),
        row("shows", p("A", 0, 30), p("B", 30, 60), p("C", 60, 90), p("D", 90, 120), p("E", 120, 150), p("F", 150, 480)),
        row("quiet"),
    )

    @Test fun `the program on at a time, else the next, else the last`() {
        val shows = rows[1].programs
        assertEquals(0, GuideNav.indexAt(shows, 0))
        assertEquals(2, GuideNav.indexAt(shows, 75 * m))
        assertEquals(5, GuideNav.indexAt(shows, 900 * m))
        val gap = listOf(p("x", 0, 10), p("y", 20, 30))
        assertEquals(1, GuideNav.indexAt(gap, 15 * m))
        assertEquals(-1, GuideNav.indexAt(emptyList(), 0))
    }

    @Test fun `up and down keep the time the highlight carries`() {
        // from "Long film" carried at minute 75 (it shows from the window's start): C, not A
        val down = GuideNav.vertical(rows, GuideNav.Spot(0, 0), 1, 75 * m)!!
        assertEquals(GuideNav.Spot(1, 2), down)
        // and back up lands on the film again
        assertEquals(GuideNav.Spot(0, 0), GuideNav.vertical(rows, down, -1, 75 * m))
        // a row with no programs is the whole row
        assertEquals(GuideNav.Spot(2, -1), GuideNav.vertical(rows, down, 1, 75 * m))
        // nothing past the ends; a page stops at the last row
        assertNull(GuideNav.vertical(rows, GuideNav.Spot(0, 0), -1, 0))
        assertEquals(2, GuideNav.vertical(rows, GuideNav.Spot(0, 0), 6, 0)!!.row)
    }

    @Test fun `left and right go program by program and stop at the row's ends`() {
        assertEquals(GuideNav.Spot(1, 1), GuideNav.horizontal(rows, GuideNav.Spot(1, 0), 1))
        assertNull(GuideNav.horizontal(rows, GuideNav.Spot(1, 0), -1))
        assertNull(GuideNav.horizontal(rows, GuideNav.Spot(1, 5), 1))
        assertNull(GuideNav.horizontal(rows, GuideNav.Spot(2, -1), 1))
    }

    @Test fun `the window follows the highlight in half hours, inside the guide`() {
        val win = 0L
        // in view: the window stays
        assertEquals(win, GuideNav.windowFor(win, p("in", 30, 60), guide))
        // starting past the window: it moves so the program starts in its second half hour
        assertEquals(120 * m, GuideNav.windowFor(win, p("later", 150, 200), guide))
        // starting in its last quarter hour is too little to see: it moves too
        assertEquals(60 * m, GuideNav.windowFor(win, p("edge", 110, 140), guide))
        // ended before the window: back to it
        assertEquals(30 * m, GuideNav.windowFor(240 * m, p("early", 40, 70), guide))
        // going back to a program that began before the window shows its start
        assertEquals(60 * m, GuideNav.windowFor(120 * m, p("began", 75, 150), guide, back = true))
        // but going forward onto it does not jump back
        assertEquals(120 * m, GuideNav.windowFor(120 * m, p("began", 75, 150), guide))
        // never past the guide's end
        assertEquals(360 * m, GuideNav.windowFor(win, p("last", 470, 480), guide))
        assertEquals(0L, GuideNav.clamp(-5 * m, guide))
    }

    @Test fun `home is this half hour, and the carried time is where a program shows`() {
        assertEquals(60 * m, GuideNav.home(75 * m, guide))
        assertEquals(360 * m, GuideNav.home(470 * m, guide))
        assertEquals(60 * m, GuideNav.anchor(p("Long film", 0, 150), 60 * m, 0))
        assertEquals(90 * m, GuideNav.anchor(p("D", 90, 120), 60 * m, 0))
        assertEquals(7L, GuideNav.anchor(null, 60 * m, 7))
    }

    @Test fun `it starts on the channel playing, and a new read keeps the highlight's channel`() {
        assertEquals(GuideNav.Spot(1, 2), GuideNav.start(rows, "shows", 70 * m))
        assertEquals(GuideNav.Spot(0, 0), GuideNav.start(rows, "gone", 10 * m))
        val reordered = listOf(rows[2], rows[1], rows[0])
        assertEquals(GuideNav.Spot(0, -1), GuideNav.keep(rows, reordered, GuideNav.Spot(2, -1), 0))
        assertEquals(GuideNav.Spot(2, 1), GuideNav.keep(rows, reordered, GuideNav.Spot(0, 0), 200 * m))
    }

    @Test fun `on now, ended, or to come, and the minutes to it`() {
        val show = p("B", 30, 60)
        assertEquals(GuideNav.When.LATER, GuideNav.whenOf(show, 29 * m))
        assertEquals(GuideNav.When.LIVE, GuideNav.whenOf(show, 30 * m))
        assertEquals(GuideNav.When.PAST, GuideNav.whenOf(show, 60 * m))
        assertEquals(1, GuideNav.minutes(0, 30_000))
        assertEquals(25, GuideNav.minutes(5 * m, 30 * m))
        assertEquals(0, GuideNav.minutes(40 * m, 30 * m))
    }

    @Test fun `a channel's sign comes from its name, then its group`() {
        assertEquals("comedy", ChannelArt.kindOf("Comedy TV"))
        assertEquals("scifi", ChannelArt.kindOf("Sci-Fi & Fantasy"))
        assertEquals("mystery", ChannelArt.kindOf("Thrillers & Mystery"))
        assertEquals("action", ChannelArt.kindOf("Action & Adventure"))
        assertEquals("horror", ChannelArt.kindOf("Horror"))
        assertEquals("kids", ChannelArt.kindOf("Cartoons After Dark"))
        assertEquals("comedy", ChannelArt.kindOf("Sketch & Strange"))
        assertEquals("film", ChannelArt.kindOf("Saturday Matinee"))
        assertEquals("nature", ChannelArt.kindOf("Garden & Field"))
        // no sign in the name: the group's; none at all: null (the tile wears letters)
        assertEquals("tv", ChannelArt.kindOf("Always Sunny", "TV"))
        assertEquals("film", ChannelArt.kindOf("Harbor Lights", "Movies"))
        assertNull(ChannelArt.kindOf("KDEM"))
        // "tv" only as a word: not inside another
        assertNull(ChannelArt.kindOf("Ultvista"))
    }

    @Test fun `a channel's color is its own and steady, near its kind's`() {
        assertEquals(ChannelArt.hue("Comedy TV", "comedy"), ChannelArt.hue("Comedy TV", "comedy"))
        val a = ChannelArt.hue("Comedy TV", "comedy"); val b = ChannelArt.hue("Comedy", "comedy")
        assertTrue(a in 18f..58f && b in 18f..58f)
        val free = ChannelArt.hue("KDEM", null)
        assertTrue(free in 0f..360f)
    }

    @Test fun `a station's tile shows its call sign, anything else its initials`() {
        assertEquals("KDEM", ChannelArt.letters("KDEM"))
        assertEquals("KING", ChannelArt.letters("KING-HD"))
        assertEquals("HL", ChannelArt.letters("Harbor Lights"))
        assertEquals("D", ChannelArt.letters("Drama"))
    }

    private fun assertTrue(ok: Boolean) = org.junit.Assert.assertTrue(ok)
}
