package app.homeframe.tv

/**
 * How the remote moves through the Live TV guide (LiveGuideUi.kt), as plain functions so the
 * tests can walk it. The grid shows [WINDOW_MS] of time at once and slides by half hours; the
 * highlight is one program ([Spot]) and carries a time ([anchor]) so Up and Down land on what
 * airs at that moment on the next channel, not on whatever happens to be widest.
 */
object GuideNav {
    const val HALF = 1_800_000L
    const val HOUR = 3_600_000L
    /** The time the grid shows across at once. */
    const val WINDOW_MS = 2 * HOUR
    /** A program starting in the last quarter hour of the window is too little to see: the window moves. */
    private const val TAIL = 15 * 60_000L

    /** The highlight: a row, and a program in it ([index] -1 on a row with no programs: the whole row). */
    data class Spot(val row: Int, val index: Int)

    fun floorHalf(t: Long): Long = t - Math.floorMod(t, HALF)

    /** The window's start, kept inside the guide. */
    fun clamp(start: Long, g: LiveTv.Guide): Long = start.coerceIn(g.start, maxOf(g.start, g.end - WINDOW_MS))

    /** Where the window starts at [now]: this half hour. */
    fun home(now: Long, g: LiveTv.Guide): Long = clamp(floorHalf(now), g)

    /** The program on at [t], else the first after it, else the last; -1 with none. */
    fun indexAt(programs: List<LiveTv.Program>, t: Long): Int {
        if (programs.isEmpty()) return -1
        val on = programs.indexOfFirst { t >= it.start && t < it.stop }
        if (on >= 0) return on
        val after = programs.indexOfFirst { it.start >= t }
        return if (after >= 0) after else programs.lastIndex
    }

    /** The time the highlight carries up and down: where [p] shows in the window starting at [win]. */
    fun anchor(p: LiveTv.Program?, win: Long, fallback: Long): Long = if (p == null) fallback else maxOf(p.start, win)

    /**
     * The window that shows [p], from [win]: as it is while [p] is in view; moved on so [p] starts
     * in its second half hour when [p] starts past it (or in its last quarter hour); moved back to
     * [p]'s start when [p] ended before it, or when going back ([back]) to a program that started before it.
     */
    fun windowFor(win: Long, p: LiveTv.Program?, g: LiveTv.Guide, back: Boolean = false): Long {
        if (p == null) return win
        val end = win + WINDOW_MS
        val next = when {
            p.start >= end - TAIL -> floorHalf(p.start) - HALF
            p.stop <= win -> floorHalf(maxOf(p.start, g.start))
            back && p.start < win -> floorHalf(maxOf(p.start, g.start))
            else -> win
        }
        return clamp(next, g)
    }

    /** Up or Down [delta] rows, to the program on at [anchor] there; null past either end. */
    fun vertical(rows: List<LiveTv.GuideRow>, from: Spot, delta: Int, anchor: Long): Spot? {
        if (rows.isEmpty()) return null
        val row = (from.row + delta).coerceIn(0, rows.lastIndex)
        if (row == from.row) return null
        return Spot(row, indexAt(rows[row].programs, anchor))
    }

    /** Left or Right along the row; null at its first or last program. */
    fun horizontal(rows: List<LiveTv.GuideRow>, from: Spot, delta: Int): Spot? {
        val programs = rows.getOrNull(from.row)?.programs ?: return null
        if (programs.isEmpty()) return null
        val at = from.index + delta
        return if (at in programs.indices) Spot(from.row, at) else null
    }

    /** The highlight's program, or null on a row with none. */
    fun program(rows: List<LiveTv.GuideRow>, s: Spot): LiveTv.Program? = rows.getOrNull(s.row)?.programs?.getOrNull(s.index)

    /** The row to start on: [from]'s (the channel playing), else the first; the program on at [now]. */
    fun start(rows: List<LiveTv.GuideRow>, from: String, now: Long): Spot {
        val row = rows.indexOfFirst { it.channel.id == from }.coerceAtLeast(0)
        return Spot(row, indexAt(rows.getOrNull(row)?.programs.orEmpty(), now))
    }

    /** The highlight kept on the same channel and time after the guide is read again. */
    fun keep(old: List<LiveTv.GuideRow>, new: List<LiveTv.GuideRow>, s: Spot, anchor: Long): Spot {
        val id = old.getOrNull(s.row)?.channel?.id
        val row = new.indexOfFirst { it.channel.id == id }.let { if (it < 0) s.row.coerceIn(0, maxOf(0, new.lastIndex)) else it }
        return Spot(row, indexAt(new.getOrNull(row)?.programs.orEmpty(), anchor))
    }

    /** How [p] stands at [now]: ended, on now, or still to come. */
    enum class When { PAST, LIVE, LATER }
    fun whenOf(p: LiveTv.Program, now: Long): When = when {
        now >= p.stop -> When.PAST
        now >= p.start -> When.LIVE
        else -> When.LATER
    }

    /** Whole minutes from [from] to [to], rounded up (a program 30 s away "starts in 1 min"). */
    fun minutes(from: Long, to: Long): Int = (((to - from).coerceAtLeast(0) + 59_999) / 60_000).toInt()
}

/**
 * A channel's own mark where it has no logo (ChannelMark, LiveTvUi.kt): a color of its own, and
 * a drawn sign for what it shows when its name or group says ("Comedy TV", "Sci-Fi & Fantasy",
 * a Tunarr group "Movies"), else its initials ([LiveTv.monogram]).
 */
object ChannelArt {
    /** The signs ChannelMark can draw, in the order they are looked for. */
    private val KINDS = listOf(
        "kids" to listOf("cartoon", "kids", "animation", "animated", "toon", "anime"),
        "horror" to listOf("horror", "scary", "fright", "halloween", "after dark"),
        "scifi" to listOf("sci-fi", "scifi", "science fiction", "fantasy", "space", "galaxy"),
        "mystery" to listOf("thriller", "mystery", "crime", "detective", "noir", "suspense"),
        "action" to listOf("action", "adventure"),
        "family" to listOf("family"),
        "comedy" to listOf("comedy", "sitcom", "sketch", "laugh", "funny"),
        "sports" to listOf("sport", "football", "soccer", "basketball", "baseball", "hockey", "golf"),
        "news" to listOf("news", "weather"),
        "music" to listOf("music", "concert", "mtv"),
        "nature" to listOf("nature", "wild", "outdoor", "garden", "documentar"),
        "drama" to listOf("drama"),
        "film" to listOf("movie", "film", "cinema", "matinee", "theater", "theatre"),
        "tv" to listOf("tv"),
    )

    /**
     * The letters on a tile with no sign: a station's call sign as it is ("KDEM", "KING-HD":
     * "KING"), else the name's initials ([LiveTv.monogram]).
     */
    fun letters(name: String, number: String? = null): String =
        Regex("^([A-Z][A-Z0-9]{2,4})(?:[-\\s].*)?$").find(name.trim())?.groupValues?.get(1) ?: LiveTv.monogram(name, number)

    /** What [name] (then [group], then the program's [genre]) says the channel shows, or null. */
    fun kindOf(name: String, group: String = "", genre: String = ""): String? {
        for (text in listOf(name, group, genre)) {
            val words = " " + text.lowercase().replace(Regex("[^a-z0-9]+"), " ").trim() + " "
            val dashed = text.lowercase()
            for ((kind, keys) in KINDS) if (keys.any { k ->
                    if (k.length <= 3) words.contains(" $k ") else words.contains(k.replace("-", " ")) || dashed.contains(k)
                }) return kind
        }
        return null
    }

    /**
     * A hue (0..360) of the channel's own, the same on every TV and every read: near its kind's
     * (comedy warm, sci-fi violet), turned a little by its name so two comedy channels differ.
     */
    fun hue(name: String, kind: String?): Float {
        var h = 0
        for (ch in name.lowercase()) h = h * 31 + ch.code
        val base = KIND_HUES[kind] ?: return Math.floorMod(h, 360).toFloat()
        return Math.floorMod((base + Math.floorMod(h, 41) - 20).toInt(), 360).toFloat()
    }

    private val KIND_HUES = mapOf(
        "horror" to 350f, "scifi" to 255f, "mystery" to 220f, "action" to 18f, "kids" to 45f, "family" to 150f,
        "comedy" to 38f, "sports" to 130f, "news" to 205f, "music" to 300f, "nature" to 110f, "drama" to 275f,
        "film" to 0f, "tv" to 190f,
    )
}
