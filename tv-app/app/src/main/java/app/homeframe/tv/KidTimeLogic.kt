package app.homeframe.tv

import kotlinx.serialization.Serializable

/*
 * TV time for kids (#344): the server's `kid_time` block and what it means for the app in front.
 * The server keeps the minutes (its shared allowance ledger) and who is watching; this TV counts
 * the seconds a counting app is in front, reports them, warns before the end and, at the end,
 * goes back to its own home screen with the kid's apps locked (KidTime.kt does the Android
 * part). Between reports it counts on its own clock, so a TV off the network still stops at
 * zero. No Android in here (unit-tested).
 */

/** One kid's TV day as the server last said it, with their own apps. */
@Serializable data class KidDay(
    val id: String = "", val name: String = "", val colour: String = "",
    /** False: no daily limit (the parents left them free); their blocked apps still apply. */
    val limited: Boolean = false,
    val open: Boolean = true, val gate_open: Boolean = true, val chores_left: Int = 0,
    val allowed: Int = 0, val used_s: Int = 0, val left_s: Int = 0,
    val blocked: List<String> = emptyList(), val free: List<String> = emptyList(),
)

/** The TV's `kid_time`: [viewer] is a kid's id, "adult", or "" for nobody picked yet. */
@Serializable data class KidTimeInfo(
    val on: Boolean = false, val viewer: String = "", val people: List<KidDay> = emptyList(),
    val warn_minutes: Int = 5, val pin: Boolean = false, val day: String = "", val at_ms: Long = 0,
)

/** What the app in front means: let it be, count it, or take the TV home and say why. */
enum class KidVerdict { FREE, COUNTS, BLOCKED, TIME_UP, CHORES_FIRST, WHO }

object KidTimeLogic {
    /** Homeframe's own Live TV (#310), which plays inside this app, as the server names it. */
    const val LIVE_TV = "homeframe.live_tv"
    const val ADULT = "adult"
    /** Time counted is sent at most this often (and at once when it runs out). */
    const val REPORT_EVERY_MS = 60_000L
    /** A gap between two looks longer than this is the TV asleep or the app paused, not watching. */
    const val MOST_TICK_MS = 5_000L
    /** A grown-up's choices for more time, in minutes. */
    val MORE = listOf(15, 30, 60)

    fun kid(info: KidTimeInfo?, id: String): KidDay? = info?.people?.firstOrNull { it.id == id }

    /** Seconds [kid] has left now: the server's, less what this TV counted that the server has
     *  not counted yet ([unconfirmedS] sent, [unreportedMs] not sent). Never below zero. */
    fun leftSeconds(kid: KidDay, unconfirmedS: Long, unreportedMs: Long): Long =
        maxOf(0L, kid.left_s - unconfirmedS - unreportedMs / 1000)

    /**
     * What [app] in front means for whoever is watching, with [leftS] seconds left. Homeframe's own
     * screens ([ownPkg]: home, its pages, the screensaver) are never counted or locked; Live TV,
     * inside this app, comes as [LIVE_TV].
     */
    fun verdict(info: KidTimeInfo?, app: String, ownPkg: String, leftS: Long): KidVerdict {
        if (info == null || !info.on || app.isEmpty() || app == ownPkg) return KidVerdict.FREE
        if (info.viewer == ADULT) return KidVerdict.FREE
        val kid = kid(info, info.viewer) ?: return KidVerdict.WHO
        return when {
            app in kid.blocked -> KidVerdict.BLOCKED
            app in kid.free || !kid.limited -> KidVerdict.FREE
            !kid.gate_open -> KidVerdict.CHORES_FIRST
            leftS <= 0 -> KidVerdict.TIME_UP
            else -> KidVerdict.COUNTS
        }
    }

    /** Whether [app] may be opened now (the launch gate): what the verdict lets be or counts. */
    fun mayOpen(v: KidVerdict) = v == KidVerdict.FREE || v == KidVerdict.COUNTS

    /** How long since the last look counts: only while the TV is awake, and never a long gap. */
    fun tick(sinceLastMs: Long, awake: Boolean): Long = if (!awake || sinceLastMs <= 0) 0 else minOf(sinceLastMs, MOST_TICK_MS)

    /** Whether to send what was counted: a minute since the last report, or none left at all. */
    fun reportDue(unreportedMs: Long, sinceReportMs: Long, leftS: Long): Boolean =
        unreportedMs >= 1000 && (sinceReportMs >= REPORT_EVERY_MS || leftS <= 0)

    /** The heads-up: once a viewer's day, when [leftS] first falls to the warning or under. */
    fun shouldWarn(leftS: Long, warnMinutes: Int, warnedKey: String, key: String): Boolean =
        leftS in 1..warnMinutes * 60L && warnedKey != key

    /** Minutes left as said: rounded up, so the last seconds still say "1 min". */
    fun minutes(leftS: Long): Int = ((leftS + 59) / 60).toInt()

    /** What a kid's face says on the picker: their time left, done, or after chores. */
    fun state(kid: KidDay): String = when {
        !kid.limited -> "free"
        !kid.gate_open -> "chores"
        !kid.open || kid.left_s <= 0 -> "done"
        else -> "left"
    }

    /** The PIN pad's digits after [key] ("0"-"9", "del"): 4 to 12 digits, as the server takes. */
    fun pinAfter(pin: String, key: String): String = when {
        key == "del" -> pin.dropLast(1)
        key.length == 1 && key[0].isDigit() && pin.length < 12 -> pin + key
        else -> pin
    }

    fun pinReady(pin: String) = pin.length in 4..12

    /** A new day on this TV's clock, or the TV woken: ask "Who's watching?" again. */
    fun askAgain(wasAwake: Boolean, awake: Boolean, lastDay: String, today: String): Boolean =
        (awake && !wasAwake) || (lastDay.isNotEmpty() && lastDay != today)
}
