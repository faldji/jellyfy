package expo.modules.jellyfyplayback

import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

internal data class QueueEntry(
  val queueItemId: String,
  val sourceIndex: Int,
  val itemId: String,
  val baseUri: String,
  val authorization: String,
  val seekMode: String,
  val title: String,
  val artist: String,
  val album: String,
  val artworkUri: String?,
  val durationMs: Long,
  val playMethod: String,
  val canSeek: Boolean,
  var playSessionId: String,
  var startOffsetMs: Long,
  var visits: Int,
)

internal data class ReportCreds(
  val serverUrl: String,
  val authorization: String,
  val userId: String,
)

internal fun newPlaySessionId(): String = UUID.randomUUID().toString()

internal fun parseCreds(json: String?): ReportCreds? {
  if (json.isNullOrBlank() || json == "null") return null
  val obj = JSONObject(json)
  val serverUrl = obj.optString("serverUrl").trim()
  val authorization = obj.optString("authorization")
  val userId = obj.optString("userId")
  val scheme = Uri.parse(serverUrl).scheme?.lowercase()
  if (serverUrl.isEmpty() || authorization.isEmpty() || (scheme != "https" && scheme != "http")) {
    throw IllegalArgumentException("Invalid playback session")
  }
  return ReportCreds(serverUrl.trimEnd('/'), authorization, userId)
}

internal fun parseEntries(json: String): List<QueueEntry> {
  val array = JSONArray(json)
  val entries = ArrayList<QueueEntry>(array.length())
  for (i in 0 until array.length()) {
    entries.add(parseEntry(array.getJSONObject(i)))
  }
  return entries
}

internal fun parseEntry(obj: JSONObject): QueueEntry {
  val queueItemId = obj.optString("queueItemId").trim()
  val itemId = obj.optString("itemId").trim()
  val baseUri = obj.optString("baseUri").trim()
  if (queueItemId.isEmpty() || itemId.isEmpty() || !allowedUri(baseUri)) {
    throw IllegalArgumentException("Invalid queue item")
  }
  val seekMode = obj.optString("seekMode")
  return QueueEntry(
    queueItemId = queueItemId,
    sourceIndex = obj.optInt("sourceIndex", 0),
    itemId = itemId,
    baseUri = baseUri,
    authorization = obj.optString("authorization"),
    seekMode = if (seekMode == "reopen") "reopen" else "range",
    title = obj.optString("title").ifBlank { "Unknown" },
    artist = obj.optString("artist").ifBlank { "Unknown" },
    album = obj.optString("album"),
    artworkUri = obj.optString("artworkUri").ifBlank { null },
    durationMs = obj.optLong("durationMs", 0L).coerceAtLeast(0L),
    playMethod = if (obj.optString("playMethod") == "Transcode") "Transcode" else "DirectPlay",
    canSeek = obj.optBoolean("canSeek", true),
    playSessionId = newPlaySessionId(),
    startOffsetMs = obj.optLong("startOffsetMs", 0L).coerceAtLeast(0L),
    visits = 0,
  )
}

internal fun allowedUri(uri: String): Boolean {
  val scheme = runCatching { Uri.parse(uri).scheme?.lowercase() }.getOrNull()
  return scheme == "https" || scheme == "http" || scheme == "file" || scheme == "content"
}

/** Remote streams get a play session id. Transcodes also get startTimeTicks when opened mid-track. */
internal fun playbackUri(entry: QueueEntry): String {
  val scheme = Uri.parse(entry.baseUri).scheme?.lowercase()
  if (scheme != "http" && scheme != "https") return entry.baseUri
  var url = putQuery(entry.baseUri, "playSessionId", entry.playSessionId)
  url = if (entry.seekMode == "reopen" && entry.startOffsetMs > 500L) {
    putQuery(url, "startTimeTicks", (entry.startOffsetMs * 10_000L).toString())
  } else {
    putQuery(url, "startTimeTicks", null)
  }
  return url
}

internal fun putQuery(url: String, key: String, value: String?): String {
  val uri = Uri.parse(url)
  val builder = uri.buildUpon().clearQuery()
  var wrote = false
  for (name in uri.queryParameterNames) {
    if (name == key) {
      wrote = true
      if (value != null) builder.appendQueryParameter(name, value)
      continue
    }
    for (existing in uri.getQueryParameters(name)) {
      builder.appendQueryParameter(name, existing)
    }
  }
  if (!wrote && value != null) builder.appendQueryParameter(key, value)
  return builder.build().toString()
}

internal fun repeatName(mode: Int): String {
  return when (mode) {
    androidx.media3.common.Player.REPEAT_MODE_ONE -> "one"
    androidx.media3.common.Player.REPEAT_MODE_ALL -> "all"
    else -> "off"
  }
}

internal fun repeatMode(name: String): Int {
  return when (name) {
    "one" -> androidx.media3.common.Player.REPEAT_MODE_ONE
    "all" -> androidx.media3.common.Player.REPEAT_MODE_ALL
    else -> androidx.media3.common.Player.REPEAT_MODE_OFF
  }
}
