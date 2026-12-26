package app.homeframe.tv

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.*
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.delay
import java.time.Instant
import java.time.ZoneId

/**
 * The Live TV guide (#310): every source's channels as rows, a heading over each source where
 * there is more than one (the antenna first, then the house's own Tunarr channels, as the
 * server orders them: docs/LIVE-TV-API.md), two hours across at a time out of the next
 * [LiveTv.GUIDE_HOURS]. Programs come from the guides the server already read (GET
 * /api/tv/live/guide: Tunarr's and SiliconDust's); a channel neither covers shows its now and
 * next from GET /api/tv/live. Read when it opens and again every few minutes while it is open
 * ([LiveTv.GUIDE_EVERY_MS]).
 *
 * Above the grid, the highlighted program in full: its channel, on now or when it starts, its
 * episode, how far in, what it is about, and its picture behind. The grid is one stop for the
 * highlight and the remote moves a cursor through it (GuideNav): Up and Down keep the time,
 * Left and Right go program by program and slide the window along, the Page and Channel keys
 * move a screenful, Fast-forward and Rewind an hour, Back returns to now (and closes the guide
 * once it is there), OK plays the channel. A line marks now; what has ended is dimmed. Opened from the Guide card at
 * the start of the Live TV row, the Live TV tile in the apps row, and with the Guide or Menu key
 * while a channel plays.
 */
class LiveGuideActivity : ComponentActivity() {
    override fun attachBaseContext(base: Context) = super.attachBaseContext(AppLanguage.wrap(base))

    override fun onResume() { super.onResume(); window.decorView.post { A11yQuiet.apply(this) } }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val from = intent.getStringExtra(EXTRA).orEmpty()
        setContent {
            val b by Repo.bundle.collectAsState()
            val worn = rememberLook(b.config, b.world).media
            CompositionLocalProvider(LocalLook provides worn) {
                DesignCanvas { GuideScreen(from) { id -> LiveTvActivity.open(this, id); finish() } }
            }
        }
    }

    companion object {
        const val EXTRA = "channel"
        /** [from]: the channel playing, where the highlight starts. */
        fun open(ctx: Context, from: String = "") = ctx.startActivity(Intent(ctx, LiveGuideActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(EXTRA, from))
    }
}

private fun clockAt(ms: Long): String = Fmt.time(Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()))

private val CHANNEL_W = 300.dp
private val ROW_H = 76.dp
private val ROW_GAP = 6.dp
private val CELL_GAP = 4.dp
/** Rows a Page or Channel key moves. */
private const val PAGE_ROWS = 6

@Composable
private fun GuideScreen(from: String, play: (String) -> Unit) {
    val look = LocalLook.current
    val g by LiveTv.guide.collectAsState()
    val groups by LiveTv.groups.collectAsState()
    LaunchedEffect(Unit) {
        LiveTv.load(); LiveTv.loadGuide(force = true)
        while (true) { delay(LiveTv.GUIDE_EVERY_MS); LiveTv.load(force = true); LiveTv.loadGuide(force = true) }
    }
    // the now line, the progress bars and "starts in" move every quarter minute; nothing else ticks
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) { while (true) { delay(15_000); now = System.currentTimeMillis() } }
    val guide = g
    val rows = remember(guide, groups) { guide?.let { LiveTv.rows(it, groups) }.orEmpty() }
    Box(Modifier.fillMaxSize().background(look.veil(.94f))) {
        if (guide == null || rows.isEmpty()) {
            Column(Modifier.padding(horizontal = SAFE_X, vertical = SAFE_Y)) {
                TopBar(look, now, away = false)
                Spacer(Modifier.height(40.dp))
                T(stringResource(if (guide == null) R.string.live_tuning else R.string.live_nothing), 24, look.sub)
            }
        } else GuideBody(guide, rows, from, now, look, play)
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun GuideBody(guide: LiveTv.Guide, rows: List<LiveTv.GuideRow>, from: String, now: Long, look: Look, play: (String) -> Unit) {
    var spot by remember { mutableStateOf(GuideNav.start(rows, from, now)) }
    var win by remember { mutableLongStateOf(GuideNav.home(now, guide)) }
    var anchor by remember { mutableLongStateOf(now) }
    // a new read (every few minutes): the highlight stays on its channel and time
    var shownRows by remember { mutableStateOf(rows) }
    if (shownRows !== rows) {
        spot = GuideNav.keep(shownRows, rows, spot, anchor)
        win = GuideNav.clamp(win, guide)
        shownRows = rows
    }
    val home = GuideNav.home(now, guide)
    val away = win != home
    val selected = GuideNav.program(rows, spot)

    // the grid slides between windows; the rows read the slide in their layers, so it moves without recomposing them
    val origin = remember { guide.start }
    val shift = remember { Animatable((win - origin).toFloat()) }
    LaunchedEffect(win) {
        val ms = ReduceMotion.movement(look.ms(300))
        if (ms == 0) shift.snapTo((win - origin).toFloat()) else shift.animateTo((win - origin).toFloat(), tween(ms, easing = FastOutSlowInEasing))
    }

    fun go(to: GuideNav.Spot, back: Boolean = false, carry: Boolean = false) {
        val p = GuideNav.program(rows, to)
        val w = GuideNav.windowFor(win, p, guide, back)
        spot = to; win = w
        if (carry) anchor = GuideNav.anchor(p, w, anchor)
    }
    fun jump(by: Long) {
        val w = GuideNav.clamp(win + by, guide)
        if (w == win) return
        win = w
        anchor = (anchor + by).coerceIn(w, w + GuideNav.WINDOW_MS - 1)
        spot = GuideNav.Spot(spot.row, GuideNav.indexAt(rows[spot.row].programs, anchor))
    }
    BackHandler(enabled = away) {
        win = home; anchor = now
        spot = GuideNav.Spot(spot.row, GuideNav.indexAt(rows[spot.row].programs, now))
    }

    val sections = remember(rows) { LiveTv.sections(rows) }
    val headed = sections.size > 1
    // each row's place in the list, past the group headings
    val listIndex = remember(rows) {
        val out = IntArray(rows.size); var i = 0; var r = 0
        for ((_, run) in sections) { if (headed) i++; repeat(run.size) { out[r++] = i++ } }
        out
    }
    val headingPx = with(LocalDensity.current) { HEADING_H.roundToPx() }
    val list = rememberLazyListState(initialFirstVisibleItemIndex = maxOf(0, listIndex.getOrElse(spot.row) { 0 } - 2))
    LaunchedEffect(spot.row) {
        val at = listIndex.getOrElse(spot.row) { return@LaunchedEffect }
        val shown = list.layoutInfo.visibleItemsInfo
        val first = shown.firstOrNull()?.index ?: 0
        val last = shown.lastOrNull()?.index ?: 0
        // the highlight keeps a row or two of what is around it in view
        // with group headings, the row two above sits just under the heading that stays at the top
        if (at <= first + 1 || at >= last - 1) list.animateScrollToItem(maxOf(0, at - 2), if (headed) -headingPx else 0)
    }

    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { withFrameNanos { }; runCatching { focus.requestFocus() } }

    Box(Modifier.fillMaxSize()) {
        Backdrop(rows.getOrNull(spot.row)?.channel, selected, look)
        Column(Modifier.fillMaxSize().padding(start = SAFE_X, end = SAFE_X, top = SAFE_Y)) {
            TopBar(look, now, away)
            Spacer(Modifier.height(18.dp))
            Details(rows.getOrNull(spot.row)?.channel, selected, now, look, Modifier.height(250.dp))
            Spacer(Modifier.height(18.dp))
            BoxWithConstraints(Modifier.fillMaxSize()) {
                val gridW = maxWidth - CHANNEL_W
                val density = LocalDensity.current
                val pxPerMs = with(density) { gridW.toPx() } / GuideNav.WINDOW_MS
                val dpPerMs = gridW.value / GuideNav.WINDOW_MS
                val slide = remember(guide.start, pxPerMs) { { (shift.value - (guide.start - origin)) * pxPerMs } }
                Column(Modifier.fillMaxSize()
                    .focusRequester(focus)
                    .semantics { contentDescription = listOfNotNull(rows.getOrNull(spot.row)?.channel?.name, selected?.title).joinToString(", ") }
                    .onPreviewKeyEvent { e ->
                        if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent when (e.key) {
                            Key.DirectionUp, Key.DirectionDown, Key.DirectionLeft, Key.DirectionRight -> true
                            else -> false
                        }
                        when (e.key) {
                            Key.DirectionDown -> GuideNav.vertical(rows, spot, 1, anchor)?.let { go(it) }
                            Key.DirectionUp -> GuideNav.vertical(rows, spot, -1, anchor)?.let { go(it) }
                            Key.DirectionRight -> GuideNav.horizontal(rows, spot, 1)?.let { go(it, carry = true) }
                            Key.DirectionLeft -> GuideNav.horizontal(rows, spot, -1)?.let { go(it, back = true, carry = true) }
                            Key.PageDown, Key.ChannelDown -> GuideNav.vertical(rows, spot, PAGE_ROWS, anchor)?.let { go(it) }
                            Key.PageUp, Key.ChannelUp -> GuideNav.vertical(rows, spot, -PAGE_ROWS, anchor)?.let { go(it) }
                            Key.MediaFastForward, Key.MediaSkipForward -> jump(GuideNav.HOUR)
                            Key.MediaRewind, Key.MediaSkipBackward -> jump(-GuideNav.HOUR)
                            Key.DirectionCenter, Key.Enter, Key.NumPadEnter -> rows.getOrNull(spot.row)?.let { play(it.channel.id) }
                            else -> return@onPreviewKeyEvent false
                        }
                        true
                    }
                    .focusable()) {
                    TimeHeader(guide, win, now, gridW, dpPerMs, slide, look)
                    Box(Modifier.fillMaxSize()) {
                        // behind the rows: it shows between them and where a guide ends, never across a title
                        NowLine(guide, now, gridW, slide, look)
                        LazyColumn(state = list, modifier = Modifier.fillMaxSize(), userScrollEnabled = false,
                            verticalArrangement = Arrangement.spacedBy(ROW_GAP), contentPadding = PaddingValues(bottom = 24.dp)) {
                            var r = 0
                            for ((source, run) in sections) {
                                val firstRow = r
                                if (headed) stickyHeader(key = "\u0000$source") { GroupHeading(source, run.size, look) }
                                itemsIndexed(run, key = { _, row -> row.channel.id }) { i, row ->
                                    val at = firstRow + i
                                    GuideRowView(row, guide, now, if (at == spot.row) spot.index else NOT_HERE, gridW, dpPerMs, slide, look)
                                }
                                r += run.size
                            }
                        }
                        // a row half under the heading fades out, rather than showing cut in two
                        val scrolled by remember { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > 0 } }
                        if (scrolled) Box(Modifier.fillMaxWidth().padding(top = if (headed) HEADING_H else 0.dp).height(40.dp)
                            .background(Brush.verticalGradient(listOf(look.veil(1f), look.veil(1f).copy(alpha = 0f)))))
                    }
                }
            }
        }
    }
}

private const val NOT_HERE = -2
private val HEADING_H = 34.dp

/** The top line: the guide's name, the keys that matter here, the time. */
@Composable
private fun TopBar(look: Look, now: Long, away: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        T(stringResource(R.string.live_guide), 30, look.text, FontWeight.Medium)
        Spacer(Modifier.weight(1f))
        KeyHint("OK", stringResource(R.string.live_guide_watch), look)
        Spacer(Modifier.width(22.dp))
        KeyHint("\u2039 \u203A", stringResource(R.string.live_guide_time), look)
        Spacer(Modifier.width(22.dp))
        KeyHint(stringResource(R.string.live_guide_back_key), stringResource(if (away) R.string.live_guide_now else R.string.live_guide_close), look)
        Spacer(Modifier.width(36.dp))
        F(Fmt.clock(Instant.ofEpochMilli(now).atZone(ZoneId.systemDefault())), 30, look.text)
    }
}

@Composable
private fun KeyHint(key: String, what: String, look: Look) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        T(key, 14, look.text, FontWeight.Medium, Modifier.border(1.dp, look.sub.copy(alpha = .6f), RoundedCornerShape(6.dp)).padding(8.dp, 2.dp))
        Spacer(Modifier.width(8.dp))
        T(what, 16, look.sub)
    }
}

/**
 * Behind the details: the highlighted program's picture, faded into the guide from the right,
 * as the home screen's Plex backdrop is; where it has none, a glow in its channel's color.
 */
@Composable
private fun BoxScope.Backdrop(c: LiveTv.Channel?, p: LiveTv.Program?, look: Look) {
    val ctx = LocalContext.current
    val art = p?.art?.takeIf { it.isNotBlank() }
    val ground = look.veil(.94f).copy(alpha = 1f)
    val hue = remember(c?.name, c?.group) { c?.let { ChannelArt.hue(it.name, ChannelArt.kindOf(it.name, it.group)) } }
    Box(Modifier.align(Alignment.TopEnd).fillMaxWidth(.62f).height(520.dp)) {
        Crossfade(art ?: hue, animationSpec = tween(ReduceMotion.fade(look.ms(450))), label = "guide-backdrop") { shown ->
            Box(Modifier.fillMaxSize()) {
                when (shown) {
                    is String -> AsyncImage(remember(shown) { ImageRequest.Builder(ctx).data(PlexSource.url(shown)).size(1280, 720).build() },
                        null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop, alpha = .55f)
                    is Float -> Box(Modifier.fillMaxSize().background(Brush.radialGradient(
                        listOf(channelColors(shown).first.copy(alpha = .32f), Color.Transparent),
                        center = androidx.compose.ui.geometry.Offset(Float.POSITIVE_INFINITY, 0f), radius = 1100f)))
                }
            }
        }
        Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to ground, .45f to ground.copy(alpha = .55f), 1f to Color.Transparent)))
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(.35f to Color.Transparent, 1f to ground)))
    }
}

/** The highlighted program: its channel, whether it is on, what it is, when, and what it is about. */
@Composable
private fun Details(c: LiveTv.Channel?, p: LiveTv.Program?, now: Long, look: Look, modifier: Modifier) {
    Box(modifier.fillMaxWidth()) {
        AnimatedContent(c to p, transitionSpec = {
            fadeIn(tween(ReduceMotion.fade(look.ms(220)))) togetherWith fadeOut(tween(ReduceMotion.fade(look.ms(120))))
        }, contentKey = { (ch, pr) -> "${ch?.id}|${pr?.start}" }, label = "guide-details") { (ch, pr) ->
            if (ch == null) return@AnimatedContent
            Column(Modifier.widthIn(max = 1080.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ChannelMark(ch, 44.dp)
                    Spacer(Modifier.width(14.dp))
                    ch.number?.let { T(it, 18, look.text, FontWeight.Medium); Spacer(Modifier.width(10.dp)) }
                    T(ch.name, 18, look.sub)
                    if (pr != null) { Spacer(Modifier.width(16.dp)); StatusPill(pr, now, look) }
                }
                Spacer(Modifier.height(12.dp))
                val title = when {
                    pr == null -> ch.affiliate.ifBlank { stringResource(R.string.live_nothing) }
                    pr.title.isNotBlank() -> pr.title
                    pr.kind == "flex" -> stringResource(R.string.live_break)
                    else -> stringResource(R.string.live_nothing)
                }
                T(title, if (title.length > 34) 40 else 48, look.text, FontWeight.Medium)
                if (pr != null) {
                    val se = when {
                        pr.season != null && pr.episode != null -> stringResource(R.string.live_season_episode, pr.season.toString(), pr.episode.toString())
                        pr.episode != null -> stringResource(R.string.live_episode, pr.episode.toString())
                        else -> null
                    }
                    val more = listOf(LiveTv.detail(pr, se), pr.genre).filter { it.isNotBlank() }.joinToString("  ·  ")
                    if (more.isNotBlank()) T(more, 22, look.text.copy(alpha = .82f), modifier = Modifier.padding(top = 2.dp))
                    Spacer(Modifier.height(10.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        T(clockAt(pr.start) + " \u2013 " + clockAt(pr.stop) + "  ·  " + duration(pr.stop - pr.start), 18, look.sub)
                        if (GuideNav.whenOf(pr, now) == GuideNav.When.LIVE) {
                            Box(Modifier.padding(start = 16.dp, end = 12.dp).width(220.dp).height(4.dp).clip(RoundedCornerShape(50))
                                .background(look.text.copy(alpha = .18f))) {
                                Box(Modifier.fillMaxHeight().fillMaxWidth(LiveTv.progress(pr, now)).background(look.accent))
                            }
                            T(stringResource(R.string.live_left, GuideNav.minutes(now, pr.stop).toString()), 18, look.sub)
                        }
                    }
                    if (pr.summary.isNotBlank()) T(pr.summary, 19, look.sub, maxLines = 2,
                        modifier = Modifier.padding(top = 12.dp).widthIn(max = 980.dp))
                }
            }
        }
    }
}

@Composable
private fun duration(ms: Long): String {
    val m = GuideNav.minutes(0, ms)
    return if (m >= 60 && m % 60 == 0) stringResource(R.string.live_hours, (m / 60).toString())
    else if (m >= 60) stringResource(R.string.live_hours_minutes, (m / 60).toString(), (m % 60).toString())
    else stringResource(R.string.live_minutes, m.toString())
}

/** On now, starting soon, or over. */
@Composable
private fun StatusPill(p: LiveTv.Program, now: Long, look: Look) {
    val w = GuideNav.whenOf(p, now)
    val words = when {
        w == GuideNav.When.LIVE -> stringResource(R.string.live_on_now)
        w == GuideNav.When.PAST -> stringResource(R.string.live_ended)
        GuideNav.minutes(now, p.start) <= 60 -> stringResource(R.string.live_starts_in, GuideNav.minutes(now, p.start).toString())
        else -> stringResource(R.string.live_starts_at, clockAt(p.start))
    }
    if (w == GuideNav.When.LIVE) Row(Modifier.clip(RoundedCornerShape(50)).background(look.accent).padding(12.dp, 3.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(7.dp).clip(RoundedCornerShape(50)).background(look.onAccent))
        Spacer(Modifier.width(7.dp))
        T(words, 15, look.onAccent, FontWeight.Medium)
    } else T(words, 15, look.text, FontWeight.Medium, Modifier.border(1.dp, look.text.copy(alpha = .35f), RoundedCornerShape(50)).padding(12.dp, 3.dp))
}

/** The half hours across the top, sliding with the grid; the day where the window is not today. */
@Composable
private fun TimeHeader(g: LiveTv.Guide, win: Long, now: Long, gridW: Dp, dpPerMs: Float, slide: () -> Float, look: Look) {
    val zone = ZoneId.systemDefault()
    Row(Modifier.fillMaxWidth().height(40.dp), verticalAlignment = Alignment.CenterVertically) {
        val day = Instant.ofEpochMilli(win).atZone(zone).toLocalDate()
        val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
        T(when (day) {
            today -> stringResource(R.string.live_today)
            today.plusDays(1) -> stringResource(R.string.live_tomorrow)
            else -> Fmt.weekday(day)
        }, 18, look.text, FontWeight.Medium, Modifier.width(CHANNEL_W))
        Box(Modifier.width(gridW).fillMaxHeight().clipToBounds()) {
            Box(Modifier.wrapContentWidth(Alignment.Start, unbounded = true).requiredWidth(((g.end - g.start) * dpPerMs).dp).fillMaxHeight()
                .graphicsLayer { translationX = -slide() }) {
                if (now in g.start until g.end) {
                    val x = ((now - g.start) * dpPerMs).dp
                    Box(Modifier.offset(x = x - 1.dp).width(2.dp).height(14.dp).align(Alignment.BottomStart).background(look.accent))
                    Box(Modifier.offset(x = x - 6.dp, y = (-10).dp).size(12.dp).align(Alignment.BottomStart).clip(RoundedCornerShape(50)).background(look.accent))
                }
                for (m in LiveTv.halfHours(g)) {
                    val x = ((m - g.start) * dpPerMs).dp
                    Box(Modifier.offset(x = x).width(1.dp).height(12.dp).align(Alignment.BottomStart).background(look.text.copy(alpha = .3f)))
                    T(clockAt(m), 17, if (m <= now && now < m + GuideNav.HALF) look.text else look.sub, modifier = Modifier.offset(x = x + 10.dp).align(Alignment.CenterStart))
                }
            }
        }
    }
}

/** Now, as a line down the grid (its knob is on the time header); it slides with the grid and goes when now is out of view. */
@Composable
private fun NowLine(g: LiveTv.Guide, now: Long, gridW: Dp, slide: () -> Float, look: Look) {
    if (now !in g.start until g.end) return
    val density = LocalDensity.current
    val gridPx = with(density) { gridW.toPx() }
    val atPx = (now - g.start).toFloat() * gridPx / GuideNav.WINDOW_MS
    Box(Modifier.padding(start = CHANNEL_W).width(gridW).fillMaxHeight().clipToBounds()) {
        Box(Modifier.offset(x = (-5).dp).fillMaxHeight().width(10.dp).graphicsLayer {
            val x = atPx - slide()
            translationX = x
            alpha = if (x < 0f || x > gridPx) 0f else 1f
        }) {
            Box(Modifier.align(Alignment.TopCenter).fillMaxHeight().width(2.dp).background(look.accent.copy(alpha = .85f)))
        }
    }
}

/** A group's heading (the antenna, the house's own channels), staying at the top while its rows pass under it. */
@Composable
private fun GroupHeading(source: String, count: Int, look: Look) {
    Row(Modifier.fillMaxWidth().height(HEADING_H).background(look.veil(1f)),
        verticalAlignment = Alignment.CenterVertically) {
        T(stringResource(if (source == LiveTv.ANTENNA) R.string.live_group_antenna else R.string.live_group_home).uppercase(),
            15, look.accentText, FontWeight.SemiBold)
        Spacer(Modifier.width(10.dp))
        T(pluralStringResource(R.plurals.live_channels, count, count), 15, look.sub)
    }
}

@Composable
private fun GuideRowView(row: LiveTv.GuideRow, g: LiveTv.Guide, now: Long, selected: Int, gridW: Dp, dpPerMs: Float,
                         slide: () -> Float, look: Look) {
    val c = row.channel
    val here = selected != NOT_HERE
    Row(Modifier.height(ROW_H), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.width(CHANNEL_W).fillMaxHeight().padding(end = 12.dp)
            .clip(RoundedCornerShape(12.dp)).background(if (here) look.text.copy(alpha = .10f) else Color.Transparent)
            .padding(start = 8.dp, end = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            ChannelMark(c, 52.dp)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                c.number?.let { T(it, 15, if (here) look.accentText else look.sub, FontWeight.Medium) }
                T(c.name, 18, look.text, if (here) FontWeight.Medium else FontWeight.Normal)
            }
        }
        Box(Modifier.width(gridW).fillMaxHeight().clipToBounds()) {
            val totalW = ((g.end - g.start) * dpPerMs).dp
            Box(Modifier.wrapContentWidth(Alignment.Start, unbounded = true).requiredWidth(totalW).fillMaxHeight()
                .graphicsLayer { translationX = -slide() }) {
                row.programs.forEachIndexed { i, p ->
                    val from = maxOf(p.start, g.start); val to = minOf(p.stop, g.end)
                    if (to <= from) return@forEachIndexed
                    ProgramCell(p, now, i == selected, x = ((from - g.start) * dpPerMs).dp, w = ((to - from) * dpPerMs).dp - CELL_GAP,
                        slide = slide, look = look)
                }
            }
            // a station with no guide: its network across the row, still a place to land and press OK
            if (row.programs.isEmpty()) {
                val on = selected == -1
                Box(Modifier.fillMaxSize().padding(end = CELL_GAP).clip(RoundedCornerShape(10.dp))
                    .background((if (on) look.ink.copy(alpha = .95f) else look.text.copy(alpha = .06f)).compositeOver(look.veil(1f))), contentAlignment = Alignment.CenterStart) {
                    T(c.affiliate.ifBlank { stringResource(R.string.live_no_guide) }, 17, if (on) look.onInk else look.sub,
                        modifier = Modifier.padding(start = 14.dp))
                }
            }
        }
    }
}

@Composable
private fun ProgramCell(p: LiveTv.Program, now: Long, on: Boolean, x: Dp, w: Dp, slide: () -> Float, look: Look) {
    val stage = GuideNav.whenOf(p, now)
    // solid over the guide's ground, so the now line behind the rows never runs through a title
    val ground = look.veil(1f)
    val fill by animateColorAsState(when {
        on -> look.ink.copy(alpha = .95f)
        stage == GuideNav.When.LIVE -> look.text.copy(alpha = .13f)
        stage == GuideNav.When.PAST -> look.text.copy(alpha = .035f)
        else -> look.text.copy(alpha = .07f)
    }.compositeOver(ground), tween(ReduceMotion.fade(look.ms(140))), label = "cell")
    val ink = if (on) look.onInk else if (stage == GuideNav.When.PAST) look.text.copy(alpha = .45f) else look.text
    val sub = if (on) look.onInk.copy(alpha = .7f) else if (stage == GuideNav.When.PAST) look.sub.copy(alpha = .45f) else look.sub
    val density = LocalDensity.current
    val xPx = with(density) { x.toPx() }; val wPx = with(density) { w.toPx() }
    val hidePx = with(density) { 64.dp.toPx() }
    val fadePx = with(density) { 36.dp.toPx() }
    Box(Modifier.offset(x = x).width(w.coerceAtLeast(6.dp)).fillMaxHeight().clip(RoundedCornerShape(10.dp)).background(fill)) {
        Column(Modifier.fillMaxHeight()
            // a program that began before the window keeps its title in view, from the window's edge
            // (laid out narrower there, so it ends in an ellipsis rather than under the next program):
            // read in layout and drawing, so the grid's slide never recomposes a cell
            .layout { m, c ->
                val shift = (slide() - xPx).coerceIn(0f, c.maxWidth.toFloat()).toInt()
                val placed = m.measure(c.copy(minWidth = 0, maxWidth = (c.maxWidth - shift).coerceAtLeast(0)))
                layout(c.maxWidth, placed.height) { placed.placeRelative(shift, 0) }
            }
            // too little of it in view for words: none, rather than a few cut letters
            .graphicsLayer { alpha = ((wPx - (slide() - xPx).coerceAtLeast(0f) - hidePx) / fadePx).coerceIn(0f, 1f) }
            .padding(horizontal = 12.dp),
            verticalArrangement = Arrangement.Center) {
            val title = when {
                p.title.isNotBlank() -> p.title
                p.kind == "flex" -> stringResource(R.string.live_break)
                else -> stringResource(R.string.live_nothing)
            }
            T(title, 18, ink, if (on || stage == GuideNav.When.LIVE) FontWeight.Medium else FontWeight.Normal)
            T(p.subtitle.ifBlank { clockAt(p.start) + " \u2013 " + clockAt(p.stop) }, 14, sub)
        }
        if (stage == GuideNav.When.LIVE) Box(Modifier.align(Alignment.BottomStart).padding(start = 10.dp, end = 10.dp, bottom = 6.dp)
            .fillMaxWidth().height(3.dp).clip(RoundedCornerShape(50)).background((if (on) look.onInk else look.text).copy(alpha = .15f))) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(LiveTv.progress(p, now)).background(if (on) look.onInk.copy(alpha = .7f) else look.accent))
        }
    }
}

/** The Live TV row's first card: the guide. */
@Composable
fun GuideCard(look: Look, modifier: Modifier) {
    val ctx = LocalContext.current
    Card(onClick = { LiveGuideActivity.open(ctx) }, modifier = modifier.width(150.dp).height(108.dp),
        shape = CardDefaults.shape(RoundedCornerShape(12.dp)),
        scale = CardDefaults.scale(focusedScale = 1.06f, pressedScale = 1.06f * PRESSED),
        border = CardDefaults.border(focusedBorder = Border(BorderStroke(look.ring(2.dp), look.accent))),
        colors = CardDefaults.colors(containerColor = look.glassFill, focusedContainerColor = look.cardFocused)) {
        Column(Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
            // three bars of a grid, drawn: no icon font needed
            for (wide in listOf(.9f, .6f, .75f)) {
                Box(Modifier.fillMaxWidth(wide).height(6.dp).clip(RoundedCornerShape(50)).background(look.text.copy(alpha = .5f)))
                Spacer(Modifier.height(5.dp))
            }
            Spacer(Modifier.height(4.dp))
            T(stringResource(R.string.live_guide), 18, look.text, FontWeight.Medium)
        }
    }
}

