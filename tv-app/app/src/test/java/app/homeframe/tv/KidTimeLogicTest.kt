package app.homeframe.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** TV time for kids (#344): the server's `kid_time` block, and what the app in front means for who is watching. */
class KidTimeLogicTest {
    private val own = "app.homeframe.tv"
    private val robin = KidDay(id = "local_robin", name = "Robin", limited = true, allowed = 30, left_s = 600,
        blocked = listOf("com.example.chat"), free = listOf("org.example.reading"))
    private fun info(viewer: String = "local_robin", kid: KidDay = robin) =
        KidTimeInfo(on = true, viewer = viewer, people = listOf(kid, KidDay(id = "local_sky", name = "Sky")))

    @Test fun theConfigCarriesItAndAnOlderServerNothing() {
        val b = json.decodeFromString<Bundle>("""{"kid_time": {"on": true, "viewer": "local_robin", "warn_minutes": 10, "pin": true,
            "day": "2026-11-04", "at_ms": 1, "later": 1, "people": [{"id": "local_robin", "name": "Robin", "limited": true,
            "open": true, "gate_open": true, "chores_left": 0, "allowed": 30, "used_s": 1200, "left_s": 600,
            "blocked": ["com.example.chat"], "free": []}]}}""")
        val k = b.kid_time!!
        assertEquals(10, k.warn_minutes)
        assertEquals(600, k.people.single().left_s)
        assertNull(json.decodeFromString<Bundle>("{}").kid_time)
    }

    @Test fun homeframesOwnScreensAreNeverCountedOrLocked() {
        assertEquals(KidVerdict.FREE, KidTimeLogic.verdict(info(), own, own, 0))
        assertEquals(KidVerdict.FREE, KidTimeLogic.verdict(info(), "", own, 0))
        assertEquals(KidVerdict.FREE, KidTimeLogic.verdict(null, "com.example.video", own, 0))
        assertEquals(KidVerdict.FREE, KidTimeLogic.verdict(info().copy(on = false), "com.example.video", own, 0))
    }

    @Test fun aKidsAppCountsUntilTheirTimeIsUp() {
        assertEquals(KidVerdict.COUNTS, KidTimeLogic.verdict(info(), "com.example.video", own, 600))
        assertEquals(KidVerdict.COUNTS, KidTimeLogic.verdict(info(), KidTimeLogic.LIVE_TV, own, 1))
        assertEquals(KidVerdict.TIME_UP, KidTimeLogic.verdict(info(), "com.example.video", own, 0))
        assertFalse(KidTimeLogic.mayOpen(KidVerdict.TIME_UP))
        assertTrue(KidTimeLogic.mayOpen(KidVerdict.COUNTS))
    }

    @Test fun theirOwnAppsAreBlockedOrFree() {
        assertEquals(KidVerdict.BLOCKED, KidTimeLogic.verdict(info(), "com.example.chat", own, 600))
        assertEquals(KidVerdict.FREE, KidTimeLogic.verdict(info(), "org.example.reading", own, 0))
        // A kid with no daily limit still has their blocked apps.
        val sky = info("local_sky", robin.copy(id = "x"))
        assertEquals(KidVerdict.FREE, KidTimeLogic.verdict(sky, "com.example.video", own, 0))
    }

    @Test fun choresFirstAndNobodyPickedAndAGrownUp() {
        val gated = info(kid = robin.copy(gate_open = false, chores_left = 2))
        assertEquals(KidVerdict.CHORES_FIRST, KidTimeLogic.verdict(gated, "com.example.video", own, 600))
        // Blocked is said before chores: that app never opens for them.
        assertEquals(KidVerdict.BLOCKED, KidTimeLogic.verdict(gated, "com.example.chat", own, 600))
        assertEquals(KidVerdict.WHO, KidTimeLogic.verdict(info(""), "com.example.video", own, 600))
        assertEquals(KidVerdict.WHO, KidTimeLogic.verdict(info("local_gone"), "com.example.video", own, 600))
        assertEquals(KidVerdict.FREE, KidTimeLogic.verdict(info(KidTimeLogic.ADULT), "com.example.chat", own, 0))
    }

    @Test fun theTvCountsOnItsOwnClockBetweenReports() {
        assertEquals(600, KidTimeLogic.leftSeconds(robin, 0, 0))
        assertEquals(530, KidTimeLogic.leftSeconds(robin, 60, 10_999))
        assertEquals(0, KidTimeLogic.leftSeconds(robin, 600, 5_000))
        // Asleep, or a long gap (the app paused): nothing counted; a tick is never more than 5 s.
        assertEquals(0, KidTimeLogic.tick(1500, awake = false))
        assertEquals(1500, KidTimeLogic.tick(1500, awake = true))
        assertEquals(5000, KidTimeLogic.tick(600_000, awake = true))
        assertEquals(0, KidTimeLogic.tick(-20, awake = true))
    }

    @Test fun timeIsReportedEveryMinuteAndAtOnceAtTheEnd() {
        assertFalse(KidTimeLogic.reportDue(30_000, 30_000, 300))
        assertTrue(KidTimeLogic.reportDue(30_000, 60_000, 300))
        assertTrue(KidTimeLogic.reportDue(2_000, 1_000, 0))
        assertFalse(KidTimeLogic.reportDue(500, 120_000, 0))
    }

    @Test fun theHeadsUpComesOnceADay() {
        assertTrue(KidTimeLogic.shouldWarn(300, 5, "", "local_robin:2026-11-04"))
        assertFalse(KidTimeLogic.shouldWarn(301, 5, "", "local_robin:2026-11-04"))
        assertFalse(KidTimeLogic.shouldWarn(120, 5, "local_robin:2026-11-04", "local_robin:2026-11-04"))
        assertTrue(KidTimeLogic.shouldWarn(120, 5, "local_robin:2026-11-04", "local_robin:2026-11-05"))
        assertFalse(KidTimeLogic.shouldWarn(0, 5, "", "k"))
    }

    @Test fun minutesRoundUpAndFacesSayTheirDay() {
        assertEquals(1, KidTimeLogic.minutes(1))
        assertEquals(10, KidTimeLogic.minutes(600))
        assertEquals("left", KidTimeLogic.state(robin))
        assertEquals("done", KidTimeLogic.state(robin.copy(open = false, left_s = 0)))
        assertEquals("chores", KidTimeLogic.state(robin.copy(gate_open = false)))
        assertEquals("free", KidTimeLogic.state(KidDay(id = "local_sky")))
    }

    @Test fun thePinPadTakesFourToTwelveDigits() {
        var pin = ""
        for (key in listOf("4", "8", "x", "2")) pin = KidTimeLogic.pinAfter(pin, key)
        assertEquals("482", pin)
        assertFalse(KidTimeLogic.pinReady(pin))
        pin = KidTimeLogic.pinAfter(pin, "6")
        assertTrue(KidTimeLogic.pinReady(pin))
        assertEquals("482", KidTimeLogic.pinAfter(pin, "del"))
        assertEquals(12, (1..20).fold("") { p, _ -> KidTimeLogic.pinAfter(p, "1") }.length)
    }

    @Test fun aNewDayOrWakingAsksWhosWatchingAgain() {
        assertTrue(KidTimeLogic.askAgain(wasAwake = false, awake = true, lastDay = "2026-11-04", today = "2026-11-04"))
        assertTrue(KidTimeLogic.askAgain(wasAwake = true, awake = true, lastDay = "2026-11-04", today = "2026-11-05"))
        assertFalse(KidTimeLogic.askAgain(wasAwake = true, awake = true, lastDay = "2026-11-04", today = "2026-11-04"))
        assertFalse(KidTimeLogic.askAgain(wasAwake = true, awake = true, lastDay = "", today = "2026-11-04"))
    }
}
