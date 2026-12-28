package app.homeframe.tv

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

/**
 * The demo house as Home Assistant and the server would answer about it (Demo.kt): the
 * house.json that tools/demo/app_house.py makes at build time from the in-browser demo's
 * capture, so the two demos are one house. No Android in here (the unit tests drive it).
 *
 * Like the web demo (frontend/demo/shim/time.js), the house is on the viewer's own day: the
 * calendar's events at the same hours of the viewer's day, the forecast from today, the sun
 * up from 07:00 to 18:30. A service call changes the house the way Home Assistant would (the
 * rules of demo/house.py `next_state`, as frontend/demo/shim/house.js has them).
 */
class DemoHouse(raw: String, private val zone: ZoneId = ZoneId.systemDefault(), private val imperial: Boolean = false,
                private val clock: () -> Long = { System.currentTimeMillis() }) {
    private val root = json.parseToJsonElement(raw).jsonObject
    private val captured: LocalDate = runCatching {
        OffsetDateTime.parse(root.str("captured_at")).withOffsetSameInstant(ZoneOffset.UTC).toLocalDate()
    }.getOrDefault(LocalDate.now(ZoneOffset.UTC))

    /** The TV's room (the bundle's `tv.room`). */
    val room: String = root.str("room") ?: "living_room"
    /** The wallpapers the house's album has (demo/pictures/ in the app's assets). */
    val pictures: List<String> = root["pictures"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull }.orEmpty()

    private val states = LinkedHashMap<String, Pair<String, JsonObject>>().apply {
        root["states"]?.jsonObject?.forEach { (id, v) ->
            val o = v.jsonObject
            put(id, (o.str("s") ?: "") to (o["a"] as? JsonObject ?: JsonObject(emptyMap())))
        }
    }
    private val changedAt = HashMap<String, Double>()
    private val started = clock() / 1000.0
    private var config: JsonObject = root["bundle"]?.jsonObject?.get("config")?.jsonObject ?: JsonObject(emptyMap())

    @Synchronized fun ids(): Set<String> = states.keys.toSet() + SUN

    /** An entity now: its state and attributes (the sun by the viewer's clock). */
    @Synchronized fun state(id: String): Pair<String, JsonObject>? {
        if (id == SUN) return sun()
        val (s, a) = states[id] ?: return null
        if (a["items"] is JsonArray) return plexSensor(id)
        if (imperial) return inUs(id, s, withPictures(a))
        return s to withPictures(a)
    }

    private fun sun(): Pair<String, JsonObject> {
        val t = Instant.ofEpochMilli(clock()).atZone(zone).toLocalTime()   // ofInstant is API 31
        val up = !t.isBefore(LocalTime.of(7, 0)) && t.isBefore(LocalTime.of(18, 30))
        return (if (up) "above_horizon" else "below_horizon") to buildJsonObject {
            put("friendly_name", "Sun"); put("elevation", if (up) 21.0 else -8.0)
        }
    }

    /** A picture path the house names ("/demo/cover/x") as the in-app hub's address. */
    private fun withPictures(a: JsonObject): JsonObject {
        val pic = (a["entity_picture"] as? JsonPrimitive)?.contentOrNull ?: return a
        if (!pic.startsWith("/")) return a
        return JsonObject(a + ("entity_picture" to JsonPrimitive(Demo.HUB + pic)))
    }

    /** Home Assistant's compressed `subscribe_entities` shape ({s, a, lc}), for [ids] the house has. */
    @Synchronized fun compressed(ids: Collection<String>): JsonObject = buildJsonObject {
        for (id in ids) {
            val (s, a) = state(id) ?: continue
            put(id, buildJsonObject {
                put("s", s); put("a", a)
                // "changed a while ago": the house was like this before the TV looked
                put("lc", changedAt[id] ?: (started - 1800))
            })
        }
    }

    // --- the TV's config --------------------------------------------------------------

    /** The config message the server sends a TV (HubClient: `type: config`), with the house's live parts filled in. */
    @Synchronized fun configMessage(): JsonObject {
        val bundle = root["bundle"]?.jsonObject ?: JsonObject(emptyMap())
        return JsonObject(bundle + mapOf("type" to JsonPrimitive("config"), "config" to config))
    }

    /** A change made on the TV (favorites, layout, theme): merged as the server merges it, kept until the demo ends. */
    @Synchronized fun patchConfig(patch: JsonObject) {
        // the hub's answer to a row order (#315): null is the house's order again
        val house = (config["house_home_rows"] as? JsonArray)
            ?.mapNotNull { (it as? JsonPrimitive)?.content } ?: HomeRows.USUAL
        config = JsonObject(config + HomeRows.echo(patch, house).mapValues { (k, v) ->
            val base = config[k]
            if (v is JsonObject && base is JsonObject) JsonObject(base + v) else v
        })
    }

    // --- service calls ----------------------------------------------------------------

    /** What a call answered (null: no response asked for) and which entities it changed. */
    data class Called(val response: JsonElement?, val changed: List<String>)

    /**
     * A service call, as the hub passes HA one (`ha_call`): the house changes the way Home
     * Assistant would, and the calls that return data (the forecast, Music Assistant's
     * library and search) answer from the house.
     */
    @Synchronized fun call(domain: String, service: String, given: JsonObject, target: JsonObject?): Called {
        // the house is kept in °C underneath: a set point the TV asked for in °F goes back
        val data = if (imperial && domain == "climate") JsonObject(given.mapValues { (k, v) ->
            val n = (v as? JsonPrimitive)?.doubleOrNull
            if (k in CLIMATE_TEMPS && n != null) JsonPrimitive((n - 32) * 5 / 9) else v
        }) else given
        val ids = targets(data, target)
        when ("$domain.$service") {
            "weather.get_forecasts" -> {
                val type = data.str("type") ?: "daily"
                return Called(buildJsonObject {
                    for (id in ids) put(id, buildJsonObject { put("forecast", forecast(type)) })
                }, emptyList())
            }
            "music_assistant.get_library" -> return Called(buildJsonObject { put("items", JsonArray(playlists())) }, emptyList())
            "music_assistant.search" -> {
                val q = (data.str("name") ?: "").trim().lowercase()
                val found = playlists().filter { q.isNotEmpty() && (it.jsonObject.str("name") ?: "").lowercase().contains(q) }
                val songs = tracks().filter { t ->
                    q.isNotEmpty() && listOf("title", "artist", "album").any { (t.jsonObject.str(it) ?: "").lowercase().contains(q) }
                }.map { t ->
                    val o = t.jsonObject
                    buildJsonObject {
                        put("media_type", "track"); put("uri", o.str("uri") ?: ""); put("name", o.str("title") ?: "")
                        put("artists", buildJsonArray { add(buildJsonObject { put("name", o.str("artist") ?: "") }) })
                        put("album", buildJsonObject { put("name", o.str("album") ?: "") })
                        put("image", o.str("image") ?: "")
                    }
                }
                return Called(buildJsonObject { put("playlists", JsonArray(found)); put("tracks", JsonArray(songs)) }, emptyList())
            }
            "music_assistant.play_media" -> {
                val first = tracks().firstOrNull()?.jsonObject
                val changed = ids.filter { it in states }.onEach { id ->
                    val a = states.getValue(id).second
                    set(id, "playing", JsonObject(a + mapOf(
                        "media_title" to JsonPrimitive(first?.str("title") ?: "Morning Light"),
                        "media_artist" to JsonPrimitive(first?.str("artist") ?: ""),
                        "media_album_name" to JsonPrimitive(first?.str("album") ?: ""),
                        "entity_picture" to JsonPrimitive("/demo/cover/quiet-hours"))))
                }
                return Called(null, changed)
            }
            "scene.turn_on" -> return Called(null, ids.flatMap { scene(it) })
        }
        val changed = mutableListOf<String>()
        for (id in ids) {
            val (s, a) = states[id] ?: continue
            val next = nextState(id, s, a, domain, service, data) ?: continue
            set(id, next.first, next.second)
            changed += id
        }
        return Called(null, changed)
    }

    private fun set(id: String, s: String, a: JsonObject) {
        states[id] = s to a
        changedAt[id] = clock() / 1000.0
    }

    /** A scene: Movie night dims the living room and draws its blinds. */
    private fun scene(id: String): List<String> {
        if (!id.contains("movie")) return emptyList()
        val out = mutableListOf<String>()
        for ((eid, sa) in states.toList()) {
            if (!eid.contains(room)) continue
            val next = when {
                eid.startsWith("light.") -> nextState(eid, sa.first, sa.second, "light", "turn_on", buildJsonObject { put("brightness", 40) })
                eid.startsWith("cover.") -> nextState(eid, sa.first, sa.second, "cover", "close_cover", JsonObject(emptyMap()))
                else -> null
            } ?: continue
            set(eid, next.first, next.second); out += eid
        }
        return out
    }

    private fun targets(data: JsonObject, target: JsonObject?): List<String> {
        val e = target?.get("entity_id") ?: data["entity_id"] ?: return emptyList()
        return when (e) {
            is JsonArray -> e.mapNotNull { it.jsonPrimitive.contentOrNull }
            is JsonPrimitive -> listOfNotNull(e.contentOrNull)
            else -> emptyList()
        }
    }

    // --- the calendar and the forecast, on the viewer's day ----------------------------

    /** A captured date, moved to the viewer's: the same number of days from today. */
    private fun day(d: LocalDate): LocalDate = Instant.ofEpochMilli(clock()).atZone(zone).toLocalDate()
        .plusDays(ChronoUnit.DAYS.between(captured, d))

    /**
     * A captured moment, moved to the viewer's day at the hour it was written with: the
     * house's events are at the house's hours ("15:30-05:00", the dentist at 3:30 PM), and
     * reading them in UTC put that dentist at 8:30 PM.
     */
    private fun moment(s: String): ZonedDateTime? = runCatching {
        val t = OffsetDateTime.parse(s)
        day(t.toLocalDate()).atTime(t.toLocalTime()).atZone(zone)
    }.getOrNull()

    /**
     * The events of [calendars] between [start] and [end], as the hub's `ha_calendar` answers
     * (summary, start as an ISO moment or a date for all-day, entity_id).
     */
    @Synchronized fun events(calendars: Collection<String>, start: Instant, end: Instant): JsonArray = buildJsonArray {
        val all = root["events"]?.jsonArray.orEmpty().map { it.jsonObject }
        for (e in all) {
            val cal = e.str("entity_id") ?: continue
            if (calendars.isNotEmpty() && cal !in calendars) continue
            val s = e.str("start") ?: continue
            val en = e.str("end") ?: s
            val (from, to, shown) = if (s.length <= 10) {
                val d0 = day(LocalDate.parse(s)); val d1 = day(LocalDate.parse(en.take(10)))
                Triple(d0.atStartOfDay(zone).toInstant(), d1.atStartOfDay(zone).toInstant(), d0.toString() to d1.toString())
            } else {
                val z0 = moment(s) ?: continue; val z1 = moment(en) ?: z0
                Triple(z0.toInstant(), z1.toInstant(), z0.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME) to z1.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME))
            }
            if (!to.isAfter(start) || !from.isBefore(end)) continue
            add(buildJsonObject { put("summary", e.str("summary") ?: ""); put("start", shown.first); put("end", shown.second); put("entity_id", cal) })
        }
    }

    /** The forecast from today: the captured days on the viewer's days at noon, the hours from this hour. */
    @Synchronized fun forecast(type: String): JsonArray {
        val list = root["forecast"]?.jsonObject?.get(type)?.jsonArray.orEmpty().map { it.jsonObject }
        val now = ZonedDateTime.ofInstant(Instant.ofEpochMilli(clock()), zone)
        return JsonArray(list.mapIndexed { i, f ->
            val at = if (type == "hourly") now.truncatedTo(ChronoUnit.HOURS).plusHours(i.toLong())
                else now.toLocalDate().plusDays(i.toLong()).atTime(12, 0).atZone(zone)
            val day = JsonObject(f + ("datetime" to JsonPrimitive(at.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME))))
            if (imperial) usUnits(day, FORECAST_TEMPS) else day
        })
    }

    // --- Plex and music: the house's made-up libraries ----------------------------------

    private val plex get() = root["plex"]?.jsonObject ?: JsonObject(emptyMap())
    private val music get() = root["music"]?.jsonObject ?: JsonObject(emptyMap())

    /** The hub's Plex feed [name] (`rows` or `new`), as the TV reads it (PlexSource). */
    /**
     * The demo house's live channels (#310, #314), as GET /api/tv/live answers: three made-up
     * antenna stations, then eight made-up channels of the house's own, whose made-up programs
     * run back to back from midnight on the viewer's clock, so there is always something on now
     * and next. The films and shows the demo's Plex has carry its pictures and descriptions.
     * No stream: the demo plays nothing (LiveTvActivity). The web demo
     * (frontend/demo/shim/live.js) has the antenna's three and the first four of these.
     */
    fun liveTv(): String {
        val now = clock()
        fun group(id: String, list: List<DemoChannel>) = buildJsonObject {
            put("id", id); put("configured", true); put("now", now)
            put("channels", buildJsonArray {
                for (c in list) {
                    val (k, at) = onAt(c, now)
                    val show = c.shows[k % c.shows.size]
                    val stop = at + show.minutes * 60_000L
                    val next = c.shows[(k + 1) % c.shows.size]
                    add(buildJsonObject {
                        channelFields(c)
                        put("now", program(show, at, stop, k))
                        put("next", program(next, stop, stop + next.minutes * 60_000L, k + 1))
                    })
                }
            })
        }
        val tunarr = group("tunarr", LIVE_CHANNELS)
        return buildJsonObject {
            put("configured", true); put("channels", tunarr["channels"]!!); put("now", now)
            put("groups", buildJsonArray { add(group("antenna", ANTENNA_CHANNELS)); add(tunarr) })
        }.toString()
    }

    /** The demo channels' guide grid (#310), as GET /api/tv/live/guide answers: [hours] from this half hour. */
    fun liveGuide(hours: Int = LiveTv.GUIDE_HOURS): String {
        val now = clock()
        val start = now - now % 1_800_000L
        val end = start + hours * 3600_000L
        val midnight = java.time.LocalDate.now(zone).atStartOfDay(zone).toInstant().toEpochMilli()
        val channels = buildJsonArray {
            for (c in ANTENNA_CHANNELS + LIVE_CHANNELS) add(buildJsonObject {
                channelFields(c)
                put("programs", buildJsonArray {
                    var at = midnight
                    var k = 0
                    while (at < end) {
                        val show = c.shows[k % c.shows.size]
                        val stop = at + show.minutes * 60_000L
                        if (stop > start) add(program(show, at, stop, k))
                        at = stop; k++
                    }
                })
            })
        }
        return buildJsonObject { put("configured", true); put("channels", channels); put("start", start); put("end", end); put("now", now) }.toString()
    }

    /** Which of [c]'s programs is on at [now] (its count from midnight), and when it began. */
    private fun onAt(c: DemoChannel, now: Long): Pair<Int, Long> {
        var at = java.time.LocalDate.now(zone).atStartOfDay(zone).toInstant().toEpochMilli()
        var k = 0
        while (true) {
            val stop = at + c.shows[k % c.shows.size].minutes * 60_000L
            if (stop > now) return k to at
            at = stop; k++
        }
    }

    private fun kotlinx.serialization.json.JsonObjectBuilder.channelFields(c: DemoChannel) {
        put("id", c.id); put("name", c.name); put("source", c.source)
        if (c.source == LiveTv.ANTENNA) { put("number", c.number); put("affiliate", c.affiliate) }
        else { put("number", c.number.toInt()); put("group", c.group) }
    }

    private fun program(show: DemoShow, start: Long, stop: Long, k: Int) = buildJsonObject {
        put("kind", "content"); put("title", show.title); put("subtitle", show.episode); put("start", start); put("stop", stop)
        if (show.episode.isNotEmpty()) { put("season", 1); put("episode", k % 12 + 1) }
        if (show.summary.isNotEmpty()) put("summary", show.summary)
        if (show.art.isNotEmpty()) put("art", "/plex/image/${show.art}/art")
        if (show.genre.isNotEmpty()) put("genre", show.genre)
    }

    fun plexFeed(name: String): String? = when (name) {
        "rows" -> plex["rows"]?.toString()
        "new" -> plex["details"]?.toString()
        else -> null
    }

    /** New in Plex's entity: its items' `added` made from how many hours ago, so New is always new. */
    @Synchronized private fun plexSensor(id: String): Pair<String, JsonObject>? {
        val (s, a) = states[id] ?: return null
        val now = clock() / 1000.0
        val items = a["items"]?.jsonArray?.map { it.jsonObject }?.map { o ->
            val ago = (o["added_hours_ago"] as? JsonPrimitive)?.doubleOrNull ?: 0.0
            JsonObject(o - "added_hours_ago" + ("added" to JsonPrimitive(now - ago * 3600)))
        } ?: return s to a
        return s to JsonObject(a + mapOf("items" to JsonArray(items),
            "updated" to JsonPrimitive(ZonedDateTime.ofInstant(Instant.ofEpochMilli(clock()), zone)
                .format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")))))
    }

    /** What to paint for a poster, backdrop or cover key: its title, two colors and a motif. */
    data class Art(val title: String, val colors: List<String>, val motif: String)

    fun plexArt(key: String): Art? = art(plex["art"]?.jsonObject?.get(key))
    fun cover(id: String): Art? = art(music["covers"]?.jsonObject?.get(id))?.let { if (it.motif.isEmpty()) it.copy(motif = "circle") else it }

    private fun art(e: JsonElement?): Art? {
        val o = e as? JsonObject ?: return null
        return Art(o.str("title") ?: "", o["colors"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull }.orEmpty(), o.str("motif") ?: "")
    }

    /** Music Assistant's playlists, the pictures as the in-app hub's addresses. */
    fun playlists(): List<JsonElement> = music["playlists"]?.jsonArray.orEmpty().map { p ->
        val o = p.jsonObject
        JsonObject(o + ("image" to JsonPrimitive(Demo.HUB + (o.str("image") ?: ""))))
    }

    fun tracks(): List<JsonElement> = music["tracks"]?.jsonArray.orEmpty().map { t ->
        val o = t.jsonObject
        JsonObject(o + ("image" to JsonPrimitive(Demo.HUB + (o.str("image") ?: ""))))
    }

    /** Music mode's rooms when it is off (demo/house.py's speakers). */
    fun musicRooms(): JsonArray = music["rooms"]?.jsonArray ?: JsonArray(emptyList())

    /**
     * The house as a US Home Assistant reports it (#88): the capture is metric (demo/house.py),
     * and a TV in the US showed "12°" and "Wind 14 km/h". The weather, the thermostat and the
     * temperature sensors in °F, the wind in mph, the pressure in inHg.
     */
    private fun inUs(id: String, s: String, a: JsonObject): Pair<String, JsonObject> = when {
        id.startsWith("weather.") -> s to usUnits(a, WEATHER_TEMPS, weather = true)
        id.startsWith("climate.") -> s to usUnits(a, CLIMATE_TEMPS, climate = true)
        id.startsWith("sensor.") && (a["unit_of_measurement"] as? JsonPrimitive)?.contentOrNull == "°C" ->
            (s.toDoubleOrNull()?.let { fmt(f(it)) } ?: s) to JsonObject(a + ("unit_of_measurement" to JsonPrimitive("°F")))
        else -> s to a
    }

    companion object {
        const val SUN = "sun.sun"

        private val WEATHER_TEMPS = setOf("temperature", "apparent_temperature", "dew_point", "templow")
        private val FORECAST_TEMPS = setOf("temperature", "templow", "apparent_temperature", "dew_point")
        private val CLIMATE_TEMPS = setOf("temperature", "current_temperature", "target_temp_low", "target_temp_high", "min_temp", "max_temp")

        /** Fahrenheit and miles where people read them (frontend core/locale.js's lists); a bare "en" is the US. */
        private val FAHRENHEIT = setOf("US", "LR", "MM", "BS", "BZ", "KY", "PW", "FM", "MH", "PR", "GU", "VI", "AS")
        fun imperial(locale: java.util.Locale): Boolean =
            if (locale.country.isEmpty()) locale.language == "en" else locale.country.uppercase() in FAHRENHEIT

        private fun f(c: Double) = c * 9 / 5 + 32
        private fun fmt(v: Double) = if (v == Math.rint(v)) v.toLong().toString() else String.format(java.util.Locale.ROOT, "%.1f", v)
        private fun round1(v: Double) = Math.round(v * 10) / 10.0

        /** [a] with its [temps] in °F (whole degrees for a thermostat), and a weather's wind and pressure. */
        fun usUnits(a: JsonObject, temps: Set<String>, weather: Boolean = false, climate: Boolean = false): JsonObject {
            val out = a.toMutableMap()
            for (k in temps) {
                val c = (a[k] as? JsonPrimitive)?.doubleOrNull ?: continue
                out[k] = JsonPrimitive(if (climate) Math.round(f(c)).toDouble() else round1(f(c)))
            }
            (a["wind_speed"] as? JsonPrimitive)?.doubleOrNull?.let { out["wind_speed"] = JsonPrimitive(round1(it / 1.609344)) }
            if (weather) {
                out["temperature_unit"] = JsonPrimitive("°F")
                out["wind_speed_unit"] = JsonPrimitive("mph")
                (a["pressure"] as? JsonPrimitive)?.doubleOrNull?.let {
                    out["pressure"] = JsonPrimitive(Math.round(it * 0.02953 * 100) / 100.0); out["pressure_unit"] = JsonPrimitive("inHg")
                }
            }
            if (climate) {
                if (a["target_temp_step"] != null) out["target_temp_step"] = JsonPrimitive(1)
                out["temperature_unit"] = JsonPrimitive("°F")
            }
            return JsonObject(out)
        }

        /**
         * What an entity reports after a call, or null for no change: demo/house.py
         * `next_state` (and frontend/demo/shim/house.js), plus `homeassistant.toggle`, which
         * the TV's quick controls send.
         */
        fun nextState(id: String, state: String, attrs: JsonObject, domain: String, service: String, data: JsonObject): Pair<String, JsonObject>? {
            val kind = id.substringBefore('.')
            val a = attrs.toMutableMap()
            var call = service
            if (call == "toggle" && kind != "cover") call = if (state == "on") "turn_off" else "turn_on"
            if (domain == "homeassistant" && service == "toggle" && kind == "cover") call = if (state == "open") "close_cover" else "open_cover"
            fun num(k: String) = (data[k] as? JsonPrimitive)?.doubleOrNull
            if (kind in setOf("light", "switch", "fan", "input_boolean") && call in setOf("turn_on", "turn_off")) {
                if (kind == "light") {
                    if (call == "turn_on") {
                        val b = num("brightness") ?: (a["brightness"] as? JsonPrimitive)?.doubleOrNull ?: 200.0
                        a["brightness"] = JsonPrimitive(num("brightness_pct")?.let { Math.round(it * 255 / 100).toInt() } ?: b.toInt())
                    } else a.remove("brightness")
                }
                if (kind == "fan") a["percentage"] = JsonPrimitive(if (call == "turn_on") (num("percentage") ?: 50.0).toInt() else 0)
                return (if (call == "turn_on") "on" else "off") to JsonObject(a)
            }
            if (kind == "cover") {
                fun to(p: Int): Pair<String, JsonObject> { a["current_position"] = JsonPrimitive(p); return (if (p > 0) "open" else "closed") to JsonObject(a) }
                return when (call) {
                    "open_cover" -> to(100)
                    "close_cover" -> to(0)
                    "set_cover_position" -> to((num("position") ?: 0.0).toInt().coerceIn(0, 100))
                    else -> null
                }
            }
            if (kind == "lock" && call in setOf("lock", "unlock")) return (if (call == "lock") "locked" else "unlocked") to JsonObject(a)
            if (kind == "media_player") return when (call) {
                "media_play", "media_pause", "media_play_pause" -> {
                    val playing = call == "media_play" || (call == "media_play_pause" && state != "playing")
                    (if (playing) "playing" else "paused") to JsonObject(a)
                }
                "volume_set" -> { a["volume_level"] = JsonPrimitive(num("volume_level") ?: 0.3); state to JsonObject(a) }
                "turn_on", "turn_off" -> (if (call == "turn_on") "on" else "off") to JsonObject(a)
                else -> null
            }
            if (kind == "climate" && call == "set_temperature" && num("temperature") != null) {
                a["temperature"] = JsonPrimitive(num("temperature")); return state to JsonObject(a)
            }
            return null
        }
    }

    private fun JsonObject.str(k: String): String? = (this[k] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.contentOrNull
}

/** A made-up program: [art] is the demo Plex's key for a film or show it has pictures of. */
internal data class DemoShow(val title: String, val episode: String, val minutes: Int, val summary: String = "",
                             val art: String = "", val genre: String = "")

internal data class DemoChannel(val id: String, val number: String, val name: String, val shows: List<DemoShow>,
                                val source: String = LiveTv.TUNARR, val group: String = "", val affiliate: String = "")

/** The demo's own live channels (a Tunarr's), all made up. */
internal val LIVE_CHANNELS: List<DemoChannel> = listOf(
    DemoChannel("demo-1", "1", "Harbor Lights", group = "TV", shows = listOf(
        DemoShow("Northbound", "The Long Siding", 52, "A snowbound night train, a missing conductor and a passenger list that does not add up.", "9203"),
        DemoShow("Northbound", "Signal Lamps", 52, "The line is cut at Halvard Junction, and someone aboard knew it would be.", "9203"),
        DemoShow("Pocket Detectives", "The Missing Mitten", 25, "Two cousins follow a trail of wool across the whole neighborhood."))),
    DemoChannel("demo-2", "2", "Saturday Matinee", group = "Movies", shows = listOf(
        DemoShow("The Orchard at Low Tide", "", 104, "Three siblings return to their grandmother's seaside orchard for one last harvest.", "9101"),
        DemoShow("Paper Comets", "", 96, "A girl who folds paper stars accidentally launches one into orbit, and has a single night to bring it home.", "9102"),
        DemoShow("The Paper Kite", "", 95, "A kite maker and a lighthouse keeper trade letters across a stormy bay."))),
    DemoChannel("demo-3", "3", "Night Owl Theater", group = "Movies", shows = listOf(
        DemoShow("Lanterns over Halden", "", 118, "In a mountain town where lanterns carry messages to the dead, a lamplighter finds one addressed to her.", "9106"),
        DemoShow("Tidewater", "", 99, "A ferry pilot races the tide to reach a stranded island before nightfall.", "9107"),
        DemoShow("The Tinsmith's Lantern", "", 100, "A tinsmith's last lantern lights the way for a village that has forgotten him."))),
    DemoChannel("demo-4", "4", "Comet TV", group = "TV", shows = listOf(
        DemoShow("Maple Street Bakery", "Rising Dough", 22, "The ovens fail on the morning of the big bake sale."),
        DemoShow("Maple Street Bakery", "Second Helpings", 22, "A rival bakery opens across the street, with suspiciously familiar muffins."),
        DemoShow("Captain Pip's Garden", "Snail Mail", 11, "Pip teaches a snail to deliver letters, slowly."))),
    DemoChannel("demo-5", "5", "Garden & Field", group = "TV", shows = listOf(
        DemoShow("Field Notes", "Moths", 44, "The night shift of the natural world, filmed in one back garden.", "9208"),
        DemoShow("Field Notes", "Hedgehogs", 44, "A hedgerow at dusk, and the small traveler who uses it as a road.", "9208"),
        DemoShow("Window Box", "Winter Herbs", 30, "What still grows on a cold sill, and how to keep it going."))),
    DemoChannel("demo-6", "6", "Comedy Corner", group = "TV", shows = listOf(
        DemoShow("The Night Desk", "Lost Property", 22, "The hotel's lost-and-found turns out to be bigger on the inside."),
        DemoShow("The Night Desk", "The Inspector", 22, "Everyone tries to look busy for a guest who might be a critic."),
        DemoShow("Two Left Feet", "The Recital", 25, "A dance teacher with no rhythm has one week to stage a show."))),
    DemoChannel("demo-7", "7", "Sci-Fi Sundays", group = "Movies", shows = listOf(
        DemoShow("Signal Garden", "", 112, "A botanist on a remote research station discovers that her greenhouse is answering back.", "9104"),
        DemoShow("Orbit of Small Things", "", 94, "A repair crew drifts between satellites, fixing what nobody else remembers."))),
    DemoChannel("demo-8", "8", "Family Kitchen", group = "TV", shows = listOf(
        DemoShow("Kitchen Table", "Sunday Bread", 28, "Home cooks share the one recipe their family asks for every week.", "9205"),
        DemoShow("Kitchen Table", "Soup Season", 28, "Three pots, three grandmothers, one argument about barley.", "9205"),
        DemoShow("Supper Club", "Picnic Rules", 32, "A neighborhood potluck with a strict no-repeats rule."))),
)

/** The demo's antenna stations (an HDHomeRun's, #314), made up as the web demo's are. */
internal val ANTENNA_CHANNELS: List<DemoChannel> = listOf(
    DemoChannel("antenna:2.1", "2.1", "KDEM", source = LiveTv.ANTENNA, affiliate = "CBS", shows = listOf(
        DemoShow("Evening News", "", 30, "The day's headlines, weather and the high school scores.", genre = "News"),
        DemoShow("The Quiz Wall", "", 30, "Three players, one wall, and a question nobody has answered in six weeks.", genre = "Game show"),
        DemoShow("Harbor Patrol", "Night Shift", 60, "A fog bank rolls in during the busiest night of the season.", genre = "Drama"))),
    DemoChannel("antenna:4.1", "4.1", "KHFM", source = LiveTv.ANTENNA, affiliate = "NBC", shows = listOf(
        DemoShow("Garden Hour", "Winter Bulbs", 60, "What to plant now for color in March.", genre = "Home"),
        DemoShow("Kitchen Table", "", 30, "Home cooks share the one recipe their family asks for every week.", "9205", "Cooking"))),
    DemoChannel("antenna:9.1", "9.1", "KPUB", source = LiveTv.ANTENNA, affiliate = "PBS", shows = listOf(
        DemoShow("Wild Coasts", "Tide Pools", 60, "Life in the few inches of sea the tide leaves behind.", genre = "Nature"),
        DemoShow("Science Corner", "Ice", 30, "Why no two frost patterns on a window are the same.", genre = "Science"))),
)

