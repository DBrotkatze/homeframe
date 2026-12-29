package app.homeframe.tv

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Jellyfin's and Emby's rows (#354): New, Continue watching, Next up and Favorites, which the
 * hub reads from the server every 10 minutes (backend mediaserver/) and serves at
 * /api/tv/library. The cards are in the Plex rows' shape (rating_key, poster, progress,
 * episode...) plus "server", so the Plex row draws them; their posters are the hub's
 * /media/<kind>/image/... and never the media server's own address: the TV holds no key.
 */
object LibraryRows {
    const val JELLYFIN = "jellyfin"
    const val EMBY = "emby"

    /** One server's lists. [kind] is "jellyfin" or "emby", [app] its TV app's package. */
    data class Server(val kind: String, val name: String, val app: String,
                      val new: List<Map<String, Any?>> = emptyList(), val continueWatching: List<Map<String, Any?>> = emptyList(),
                      val nextUp: List<Map<String, Any?>> = emptyList(), val favorites: List<Map<String, Any?>> = emptyList())

    /** The lists a server's tabs show, in order, by the tab's key (see [tabs]). */
    val LISTS = listOf("New", "Continue", "Next up", "Favorites")

    val servers = MutableStateFlow<List<Server>>(emptyList())
    private val http by lazy { OkHttpClient.Builder().addInterceptor(DemoNet).build() }
    private var loadedAt = 0L

    /** A JSON list of cards as maps (numbers as Long or Double, as the Plex rows' maps). */
    fun cards(a: Any?): List<Map<String, Any?>> = (a as? JsonArray)?.mapNotNull { (it as? JsonObject)?.toPlain() }.orEmpty()

    private fun JsonObject.text(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: ""

    /** The hub's answer (pure, for the tests): its servers, each with its rows. */
    fun parse(body: String): List<Server> {
        val root = runCatching { Json.parseToJsonElement(body) as? JsonObject }.getOrNull() ?: return emptyList()
        return (root["servers"] as? JsonArray).orEmpty().mapNotNull { e ->
            val o = e as? JsonObject ?: return@mapNotNull null
            val kind = o.text("kind")
            if (kind != JELLYFIN && kind != EMBY) return@mapNotNull null
            val rows = o["rows"] as? JsonObject ?: JsonObject(emptyMap())
            Server(kind, o.text("name").ifBlank { if (kind == EMBY) "Emby" else "Jellyfin" }, o.text("app"),
                cards(rows["new"]), cards(rows["continue"]), cards(rows["next_up"]), cards(rows["favorites"]))
        }
    }

    /** The search's results (pure, for the tests). */
    fun results(body: String): List<Map<String, Any?>> =
        cards(runCatching { (Json.parseToJsonElement(body) as? JsonObject)?.get("results") }.getOrNull())

    suspend fun load(force: Boolean = false) = withContext(Dispatchers.IO) {
        if (!force && System.currentTimeMillis() - loadedAt < 60_000) return@withContext
        runCatching {
            val req = Request.Builder().url(Prefs.hubUrl + "/api/tv/library").header("x-device-token", Prefs.tvToken).build()
            val body = http.newCall(req).execute().use { if (it.isSuccessful) it.body?.string() else null } ?: return@runCatching
            servers.value = parse(body)
            loadedAt = System.currentTimeMillis()
        }
    }

    /** The tabs of [servers] (pure): "<kind>/<list>" to its cards, an empty list left out. */
    fun tabs(servers: List<Server>): List<Pair<String, List<Map<String, Any?>>>> = buildList {
        for (s in servers) {
            val lists = listOf(s.new, s.continueWatching, s.nextUp, s.favorites)
            LISTS.zip(lists).forEach { (name, items) -> if (items.isNotEmpty()) add("${s.kind}/$name" to items) }
        }
    }

    /** "<kind>/<list>" as (kind, list); null for a tab that isn't one of these. */
    fun tabOf(key: String): Pair<String, String>? {
        val kind = key.substringBefore('/', "")
        val name = key.substringAfter('/', "")
        return if ((kind == JELLYFIN || kind == EMBY) && name in LISTS) kind to name else null
    }

    /** Search the house's Jellyfin and Emby servers through the hub; empty on any failure. */
    suspend fun search(q: String): List<Map<String, Any?>> = withContext(Dispatchers.IO) {
        runCatching {
            val url = Prefs.hubUrl + "/api/tv/library/search?q=" + Uri.encode(q)
            val req = Request.Builder().url(url).header("x-device-token", Prefs.tvToken).build()
            http.newCall(req).execute().use { r ->
                if (!r.isSuccessful) emptyList() else results(r.body?.string() ?: "{}")
            }
        }.getOrDefault(emptyList())
    }

    /** Mark a title watched or unwatched on its server; true when the hub said done. */
    suspend fun mark(server: String, ratingKey: String, watched: Boolean): Boolean = withContext(Dispatchers.IO) {
        runCatching {
            val body = buildJsonObject {
                put("server", server); put("rating_key", ratingKey); put("action", if (watched) "watched" else "unwatched")
            }.toString()
            val req = Request.Builder().url(Prefs.hubUrl + "/api/tv/library/action").header("x-device-token", Prefs.tvToken)
                .post(body.toRequestBody("application/json".toMediaType())).build()
            http.newCall(req).execute().use { it.isSuccessful }
        }.getOrDefault(false).also { if (it) { loadedAt = 0L; load(force = true) } }
    }
}

/**
 * Opening a Jellyfin or Emby title in the server's own Android TV app (#354).
 *
 * Jellyfin's app opens an item's page from its exported StartupActivity with the extra "ItemId"
 * (a UUID), the way the home screen's channel rows open it. Emby's app opens an item's page
 * from embyatv://tv.emby.embyatv/play/<id> (the link its own home-screen rows use). Neither app
 * documents a way to start playback from another app, so the title's page opens: OK plays it.
 * Without the app, the TV says to install it; when the link doesn't take, the app opens.
 */
object LibraryLinks {
    const val JELLYFIN_APP = "org.jellyfin.androidtv"
    const val EMBY_APP = "tv.emby.embyatv"
    const val JELLYFIN_START = "org.jellyfin.androidtv.ui.startup.StartupActivity"

    fun appFor(kind: String): String? = when (kind) {
        LibraryRows.JELLYFIN -> JELLYFIN_APP
        LibraryRows.EMBY -> EMBY_APP
        else -> null
    }

    /** Jellyfin's ids are 32 hex digits; its app reads them as a UUID, with dashes. */
    fun jellyfinUuid(id: String): String? {
        val hex = id.replace("-", "").lowercase()
        if (hex.length != 32 || hex.any { it !in "0123456789abcdef" }) return null
        return "${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}"
    }

    /** Emby's link to an item's page; null for an id that isn't one of Emby's. */
    fun embyLink(id: String): String? =
        if (id.isNotEmpty() && id.length <= 64 && id.all { it.isLetterOrDigit() || it == '-' }) "embyatv://tv.emby.embyatv/play/$id" else null

    /** The intent that opens [id] in [kind]'s app (null: none can). */
    fun intent(kind: String, id: String): Intent? = when (kind) {
        LibraryRows.JELLYFIN -> jellyfinUuid(id)?.let { uuid ->
            Intent(Intent.ACTION_MAIN).setComponent(ComponentName(JELLYFIN_APP, JELLYFIN_START)).putExtra("ItemId", uuid)
        }
        LibraryRows.EMBY -> embyLink(id)?.let { Intent(Intent.ACTION_VIEW, Uri.parse(it)).setPackage(EMBY_APP) }
        else -> null
    }?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    /** The server's name for the TV's words: the house's name for it, else Jellyfin or Emby. */
    fun name(kind: String): String = Repo.bundle.value.media_servers.firstOrNull { it.kind == kind }?.name?.takeIf { it.isNotBlank() }
        ?: if (kind == LibraryRows.EMBY) "Emby" else "Jellyfin"

    /** Open a card (a map with "server" and "rating_key") in its server's app. */
    fun open(ctx: Context, item: Map<String, Any?>) {
        val kind = item["server"] as? String ?: return
        val id = plexKey(item["rating_key"])
        val app = appFor(kind) ?: return
        val title = item["title"] as? String ?: ""
        val appName = if (kind == LibraryRows.EMBY) "Emby" else "Jellyfin"
        // the demo house's films are made up: say what would happen instead (Demo.kt)
        if (Demo.active) {
            Repo.command(Command("", "show_alert", mapOf("key" to "demo-library", "kind" to "info", "seconds" to 6,
                "title" to "Demo house", "message" to "In a real home, ${title.ifBlank { "this" }} would open in $appName now.")))
            return
        }
        if (!KidTime.mayLaunch(ctx, app)) return
        if (!Apps.isInstalled(ctx, app)) {
            val words = ctx.getString(R.string.library_install_app, appName)
            // a command from the hub arrives off the main thread: the toast goes on it
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                android.widget.Toast.makeText(ctx.applicationContext, words, android.widget.Toast.LENGTH_LONG).show()
            }
            return
        }
        val go = intent(kind, id)
        if (go == null || runCatching { ctx.applicationContext.startActivity(go) }.isFailure) Apps.launch(ctx, app)
    }
}
