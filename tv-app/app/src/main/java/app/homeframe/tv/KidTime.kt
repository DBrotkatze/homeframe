package app.homeframe.tv

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.time.LocalDate

/**
 * TV time for kids on this TV (#344): the Android side of [KidTimeLogic]. The home screen is
 * this app, so it knows the app in front (TvActivity's loop calls [onForeground] every 1.5 s):
 * a counting app's seconds are counted and sent to the server once a minute; a heads-up chip
 * comes [KidTimeInfo.warn_minutes] before the end; at the end, or for a blocked app, an app before
 * the chores, or any app with nobody picked, the TV goes back to its home screen and shows why
 * (the "kid_time" screen, KidTimeUi.kt). Opening an app from Homeframe asks [mayLaunch] first.
 */
object KidTime {
    private const val TAG = "KidTime"
    const val SCREEN = "kid_time"

    val info = MutableStateFlow<KidTimeInfo?>(null)
    /** Why the TV came home: a [KidVerdict] name, for the screen to say; null: just switching. */
    val reason = MutableStateFlow<KidVerdict?>(null)
    /** The server's last answer to a request from the screen: (op, code), code "" when it worked. */
    val answer = MutableStateFlow<Pair<String, String>?>(null)

    private var unreportedMs = 0L
    private var unconfirmedS = 0L
    private var lastTick = 0L
    private var lastReport = 0L
    private var lastHome = 0L
    private var warned = ""
    private var wasAwake = true
    private var day = ""
    private val main = Handler(Looper.getMainLooper())

    fun onBundle(b: Bundle) = set(b.kid_time)

    /** A `kid_time` message from the server: the same block as the config's. */
    fun onMessage(obj: JsonObject) = set(runCatching { json.decodeFromJsonElement(KidTimeInfo.serializer(), obj) }.getOrNull())

    fun onResult(obj: JsonObject) {
        val ok = obj["ok"]?.jsonPrimitive?.booleanOrNull == true
        answer.value = (obj["op"]?.jsonPrimitive?.contentOrNull ?: "") to (if (ok) "" else obj["code"]?.jsonPrimitive?.contentOrNull ?: "failed")
    }

    @Synchronized private fun set(next: KidTimeInfo?) {
        // Somebody else watching now: what was counted is the one before's, sent as theirs.
        val before = info.value
        if (before != null && before.viewer != next?.viewer) {
            report(before.viewer, System.currentTimeMillis())
            unreportedMs = 0
        }
        // what the server says now counts everything this TV sent it
        unconfirmedS = 0
        info.value = next?.takeIf { it.on }
    }

    /** The viewer's seconds left now, on this TV's clock; null with nobody limited watching. */
    @Synchronized fun leftS(i: KidTimeInfo? = info.value): Long? {
        val kid = KidTimeLogic.kid(i, i?.viewer ?: "")?.takeIf { it.limited } ?: return null
        return KidTimeLogic.leftSeconds(kid, unconfirmedS, unreportedMs)
    }

    private fun verdict(ctx: Context, app: String): KidVerdict =
        KidTimeLogic.verdict(info.value, app, ctx.packageName, leftS() ?: Long.MAX_VALUE)

    /** The launch gate: whether [pkg] may open; when not, the TV shows why instead. */
    fun mayLaunch(ctx: Context, pkg: String): Boolean {
        val v = verdict(ctx, pkg)
        if (KidTimeLogic.mayOpen(v)) return true
        show(ctx, v)
        return false
    }

    /** From TvActivity's loop: the app in front now ("" unknown), and whether the TV is awake. */
    @Synchronized fun onForeground(ctx: Context, foreground: String, awake: Boolean) {
        val now = System.currentTimeMillis()
        val i = info.value
        val since = if (lastTick == 0L) 0 else now - lastTick
        lastTick = now
        val today = LocalDate.now().toString()
        if (i != null && KidTimeLogic.askAgain(wasAwake, awake, day, today)) ask()
        wasAwake = awake; day = today
        if (i == null) { unreportedMs = 0; return }
        val app = if (LiveTv.watching.value != null) KidTimeLogic.LIVE_TV else foreground
        when (val v = verdict(ctx, app)) {
            KidVerdict.FREE -> Unit
            KidVerdict.COUNTS -> {
                unreportedMs += KidTimeLogic.tick(since, awake)
                val left = leftS() ?: Long.MAX_VALUE
                val key = "${i.viewer}:${i.day}"
                if (KidTimeLogic.shouldWarn(left, i.warn_minutes, warned, key)) { warned = key; headsUp(ctx, left) }
                if (left <= 0) { report(i.viewer, now); show(ctx, KidVerdict.TIME_UP) }
            }
            else -> if (awake) show(ctx, v)
        }
        if (KidTimeLogic.reportDue(unreportedMs, now - lastReport, leftS() ?: 1L)) report(i.viewer, now)
    }

    private fun report(viewer: String, now: Long) {
        val seconds = unreportedMs / 1000
        if (seconds <= 0 || viewer.isEmpty() || viewer == KidTimeLogic.ADULT) return
        if (send("used", buildJsonObject { put("person", viewer); put("seconds", seconds) })) {
            unreportedMs -= seconds * 1000
            unconfirmedS += seconds
            lastReport = now
        }
    }

    /** "5 minutes of TV left", over whatever is playing (Alerts' info chip). */
    private fun headsUp(ctx: Context, leftS: Long) {
        val words = AppLanguage.wrap(ctx)
        val name = KidTimeLogic.kid(info.value, info.value?.viewer ?: "")?.name ?: ""
        Repo.command(Command("", "show_alert", mapOf("key" to "kid-time-warn", "kind" to "info", "seconds" to 12,
            "title" to words.getString(R.string.kid_time_warn_title, name),
            "message" to words.resources.getQuantityString(R.plurals.kid_time_minutes_left, KidTimeLogic.minutes(leftS), KidTimeLogic.minutes(leftS)))))
    }

    /** Back to Homeframe's home, its kid-time screen saying why. At most once every few seconds:
     *  the loop sees the app for a moment more while Home comes up. */
    fun show(ctx: Context, why: KidVerdict?) {
        val now = System.currentTimeMillis()
        reason.value = why
        if (now - lastHome < 3_000) return
        lastHome = now
        main.post { runCatching { ctx.startActivity(HomeActivity.open(ctx, SCREEN)) }.onFailure { Log.w(TAG, "home: ${it.message}") } }
    }

    // --- what the screen asks the server --------------------------------------------------

    fun pick(person: String, pin: String = "") = send("viewer", buildJsonObject {
        put("person", person); if (pin.isNotEmpty()) put("pin", pin)
    })

    fun more(person: String, minutes: Int, pin: String) = send("more", buildJsonObject {
        put("person", person); put("minutes", minutes); put("pin", pin)
    })

    fun openGate(person: String, pin: String) = send("gate", buildJsonObject { put("person", person); put("pin", pin) })

    /** Nobody is watching yet: the TV woke, or a new day began. */
    fun ask() {
        warned = ""
        send("ask", JsonObject(emptyMap()))
    }

    private fun send(op: String, extra: JsonObject): Boolean {
        answer.value = null
        val msg = JsonObject(extra + mapOf("type" to JsonPrimitive("kid_time"), "op" to JsonPrimitive(op)))
        return HubService.instance?.hub?.send(msg) == true
    }
}
