package expo.modules.jellyfyplayback

import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Posts Jellyfin session reports from the playback process.
 * A track change sends Stopped for the visit that ended, then Playing for the new visit.
 * A seek or a repeat-one restart stays on the same play session.
 * Tokens and stream URLs are never logged.
 */
internal class JellyfinReporter(
  private val onAuthExpired: () -> Unit,
  private val volume: () -> Float,
) {
  private data class Visit(
    val entry: QueueEntry,
    var itemIds: List<String>,
    var repeat: String,
    var shuffle: Boolean,
    var positionMs: Long,
    var started: Boolean,
  )

  private val io = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "jellyfy-report").apply { isDaemon = true }
  }
  private var creds: ReportCreds? = null
  private var visit: Visit? = null
  private var lastPostAt = 0L
  private var lastPaused: Boolean? = null
  /** The queue Jellyfin holds for this session. */
  private var publishedQueue: List<String>? = null

  fun setCreds(next: ReportCreds?) {
    if (next == null) leave(failed = false)
    if (next?.authorization != creds?.authorization) publishedQueue = null
    creds = next
  }

  fun arm(entry: QueueEntry, itemIds: List<String>, repeat: String, shuffle: Boolean, positionMs: Long) {
    val current = visit
    if (current != null && current.entry.playSessionId == entry.playSessionId) {
      current.itemIds = itemIds
      current.repeat = repeat
      current.shuffle = shuffle
      current.positionMs = positionMs
      return
    }
    if (current != null) postStop(current, failed = false)
    visit = Visit(entry, itemIds, repeat, shuffle, positionMs, started = false)
    lastPaused = null
    lastPostAt = 0L
  }

  fun updateQueue(itemIds: List<String>, repeat: String, shuffle: Boolean, positionMs: Long, paused: Boolean) {
    val current = visit ?: return
    val queueChanged = current.itemIds != itemIds || current.shuffle != shuffle
    // Reported at once, so a controller sees the new mode.
    val repeatChanged = current.repeat != repeat
    current.itemIds = itemIds
    current.repeat = repeat
    current.shuffle = shuffle
    current.positionMs = positionMs
    if (current.started && (queueChanged || repeatChanged)) {
      onClock(positionMs, paused, includeQueue = queueChanged, force = repeatChanged)
    }
  }

  fun onClock(positionMs: Long, paused: Boolean, includeQueue: Boolean = false, force: Boolean = false) {
    val current = visit ?: return
    current.positionMs = positionMs
    if (!current.started) {
      if (paused) return
      current.started = true
      lastPaused = false
      lastPostAt = SystemClock.elapsedRealtime()
      post(current, "/Sessions/Playing", includeQueue = true, paused = false)
      return
    }
    val pauseChanged = lastPaused != paused
    val due = SystemClock.elapsedRealtime() - lastPostAt >= 8_000L
    if (!includeQueue && !force && !pauseChanged && !due) return
    lastPaused = paused
    lastPostAt = SystemClock.elapsedRealtime()
    post(current, "/Sessions/Playing/Progress", includeQueue, paused)
  }

  fun onSeek(positionMs: Long, paused: Boolean) {
    val current = visit ?: return
    current.positionMs = positionMs
    if (!current.started) return
    lastPaused = paused
    lastPostAt = SystemClock.elapsedRealtime()
    post(current, "/Sessions/Playing/Progress", includeQueue = false, paused = paused)
  }

  fun leave(failed: Boolean) {
    val current = visit ?: return
    visit = null
    postStop(current, failed)
  }

  fun shutdown() {
    leave(failed = false)
    creds = null
  }

  private fun postStop(current: Visit, failed: Boolean) {
    val body = baseBody(current, current.positionMs, paused = true, includeQueue = true)
    if (failed) body.put("failed", true)
    send("/Sessions/Playing/Stopped", body)
    publishedQueue = current.itemIds
  }

  private fun post(current: Visit, path: String, includeQueue: Boolean, paused: Boolean) {
    if (includeQueue) publishQueue(current.itemIds)
    send(path, baseBody(current, current.positionMs, paused, includeQueue))
  }

  /**
   * Jellyfin stores a session's queue only from a stopped report, so a live queue change is
   * published as one. Without an item or play session it touches no user data or transcode,
   * and the playing or progress report that follows restores "now playing".
   */
  private fun publishQueue(itemIds: List<String>) {
    if (itemIds == publishedQueue) return
    publishedQueue = itemIds
    send("/Sessions/Playing/Stopped", JSONObject().put("failed", true).put("nowPlayingQueue", queueJson(itemIds)))
  }

  private fun queueJson(itemIds: List<String>): JSONArray {
    val queue = JSONArray()
    for (id in itemIds) queue.put(JSONObject().put("id", id))
    return queue
  }

  private fun baseBody(current: Visit, positionMs: Long, paused: Boolean, includeQueue: Boolean): JSONObject {
    val body = JSONObject()
    body.put("itemId", current.entry.itemId)
    body.put("playSessionId", current.entry.playSessionId)
    body.put("isPaused", paused)
    val level = volume()
    body.put("isMuted", level <= 0.001f)
    body.put("volumeLevel", Math.round(level * 100))
    body.put("canSeek", current.entry.canSeek)
    body.put("positionTicks", positionMs.coerceAtLeast(0L) * 10_000L)
    body.put("playMethod", current.entry.playMethod)
    body.put("repeatMode", jellyfinRepeat(current.repeat))
    body.put("playbackOrder", if (current.shuffle) "Shuffle" else "Default")
    if (includeQueue) body.put("nowPlayingQueue", queueJson(current.itemIds))
    return body
  }

  private fun jellyfinRepeat(mode: String): String {
    return when (mode) {
      "one" -> "RepeatOne"
      "all" -> "RepeatAll"
      else -> "RepeatNone"
    }
  }

  private fun send(path: String, body: JSONObject) {
    val creds = creds ?: return
    val payload = body.toString()
    io.execute {
      var connection: HttpURLConnection? = null
      try {
        connection = (URL(creds.serverUrl + path).openConnection() as HttpURLConnection).apply {
          requestMethod = "POST"
          instanceFollowRedirects = true
          connectTimeout = 15_000
          readTimeout = 15_000
          doOutput = true
          setRequestProperty("Authorization", creds.authorization)
          setRequestProperty("Accept", "application/json; profile=\"CamelCase\"")
          setRequestProperty("Content-Type", "application/json")
          setRequestProperty("Connection", "close")
        }
        connection.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
        val code = connection.responseCode
        if (code == 401) onAuthExpired()
      } catch (_: Exception) {
        // Reporting is best-effort. Playback continues when Jellyfin is unreachable.
      } finally {
        connection?.disconnect()
      }
    }
  }
}
