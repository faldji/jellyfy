package expo.modules.jellyfyplayback

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.audiofx.Equalizer
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.session.MediaSession
import org.json.JSONArray
import org.json.JSONObject
import java.io.InterruptedIOException
import java.util.concurrent.ConcurrentHashMap

/**
 * Process-wide Media3 player. The React Native activity can die without stopping playback.
 * The playlist on [exo] is the play order. JavaScript sends a queue and then follows events.
 */
@OptIn(UnstableApi::class)
internal object PlaybackRuntime {
  private const val TAG = "JellyfyPlayback"
  private const val SKIP_GAP_MS = 280L
  private const val START_BUFFER_MS = 2_500
  private const val END_MARGIN_MS = START_BUFFER_MS + 500L
  private const val NETWORK_RETRY_LIMIT = 3
  private const val READ_TIMEOUT_MS = 90_000

  private val main = Handler(Looper.getMainLooper())
  private val headers = ConcurrentHashMap<String, String>()
  /** Authorization keyed by play session, used when ExoPlayer rewrites the stream URI. */
  private val sessionHeaders = ConcurrentHashMap<String, String>()
  private val entries = LinkedHashMap<String, QueueEntry>()
  private val openLock = Object()
  /** Last play session allowed to open a remote stream. Never cleared back to null while a queue exists. */
  private var openPlaySessionId: String? = null
  /** Stop and release close the gate so a waiting loader fails instead of opening a stream. */
  private var openGateClosed = false

  private var app: Context? = null
  private var exo: ExoPlayer? = null
  private var transport: TransportPlayer? = null
  private var mediaSession: MediaSession? = null
  private var host: PlaybackService? = null
  private var emitter: ((String) -> Unit)? = null

  private var shuffleEnabled = false
  private var generation = 0
  private var revision = 0
  private var error: String? = null
  private var authExpired = false
  private var applying = false
  private var restoringTransitions = 0
  private var lastRemoteSkip = 0L
  private var castHidden = false
  /** True while a transient network failure is being retried. Listener events stay quiet so the UI does not pause. */
  private var recovering = false
  private var networkRetries = 0
  private var retryWallMs = 0L
  private var retryIndex = 0
  private var pendingNetworkError: PlaybackException? = null
  /** In-app gain. The system media volume stays on the phone buttons. */
  private var outputVolume = 1f
  private var eqEnabled = false
  private var eqFrequencies = intArrayOf(31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000)
  private var eqGains = FloatArray(10)
  private var equalizer: Equalizer? = null
  private var boundSessionId = 0
  /** Set for one main-loop turn after a new queue so an in-flight error from the previous source is not retried. */
  private var ignorePlayerError = false
  private val networkRetry = Runnable {
    attemptNetworkRetry(resume = exo?.playWhenReady == true)
  }

  private val reporter = JellyfinReporter(volume = { outputVolume }, onAuthExpired = {
    main.post {
      authExpired = true
      error = "Session expired"
      emit("error")
    }
  })

  private val ticker = object : Runnable {
    override fun run() {
      val player = exo ?: return
      // Keep Jellyfin progress alive while buffering. A stalled read with no ping leaves ffmpeg paused
      // until the HTTP read timeout kills the current song.
      if (!shouldTick(player)) return
      syncOpenSession()
      reporter.onClock(wallMs(), paused = false)
      if (player.isPlaying) emit("position")
      main.postDelayed(this, 250)
    }
  }

  fun setEmitter(callback: ((String) -> Unit)?) {
    emitter = callback
  }

  fun post(task: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) task() else main.post(task)
  }

  fun initialize(context: Context) {
    ensure(context.applicationContext)
  }

  fun bindService(service: PlaybackService) {
    host = service
    if (!castHidden) mediaSession?.let { session -> service.adopt(session) }
  }

  fun unbindService(service: PlaybackService) {
    if (host === service) host = null
  }

  fun setSession(payload: String) {
    reporter.setCreds(parseCreds(payload))
    emit("session")
  }

  fun setQueue(payload: String) {
    val obj = JSONObject(payload)
    val gen = obj.optInt("generation", 0)
    if (gen < generation) return
    generation = gen
    val parsed = parseEntries(obj.getJSONArray("items").toString())
    val start = obj.optInt("startIndex", 0).coerceIn(0, (parsed.size - 1).coerceAtLeast(0))
    val requestedWall = obj.optLong("startPositionMs", 0L)
    val play = obj.optBoolean("play", true)
    shuffleEnabled = obj.optBoolean("shuffle", false)
    val repeat = repeatMode(obj.optString("repeat", "off"))
    val speed = obj.optDouble("speed", 1.0).toFloat()
    val player = ensurePlayer()
    abandonRecovery()
    ignorePlayerError = true
    main.post { ignorePlayerError = false }
    reporter.leave(failed = false)
    entries.clear()
    clearStreamHeaders()
    for (entry in parsed) entries[entry.queueItemId] = entry
    val startEntry = parsed.getOrNull(start)
    val wall = startablePosition(requestedWall, startEntry?.durationMs ?: 0L)
    val mediaPosition = if (startEntry?.seekMode == "reopen") 0L else wall
    error = null
    authExpired = false
    // An empty queue has nothing left to open. A replacement queue keeps the old loaders blocked
    // on the previous session until Media3 interrupts them, then allows the new current item.
    if (startEntry == null) closeOpenGate() else allowSession(startEntry.playSessionId)
    applying = true
    try {
      if (parsed.isEmpty()) {
        player.stop()
        player.clearMediaItems()
      } else {
        player.setMediaItems(parsed.map { mediaItem(it) }, start, mediaPosition)
        player.repeatMode = repeat
        player.shuffleModeEnabled = false
        player.setPlaybackSpeed(speed.coerceIn(0.5f, 2f))
        // setMediaItems leaves the player IDLE. play() only sets playWhenReady.
        player.prepare()
        if (play) player.play() else player.pause()
      }
    } finally {
      applying = false
    }
    startEntry?.let { entry ->
      entry.visits = 1
      reporter.arm(entry, itemIds(), repeatName(repeat), shuffleEnabled, wall)
      if (play) {
        showHost()
        startHost()
        reporter.onClock(wallMs(), paused = false)
      }
    }
    syncTicker()
    emit("queue")
  }

  fun append(payload: String) {
    val player = exo ?: return
    val parsed = parseEntries(payload)
    if (parsed.isEmpty()) return
    val wasEnded = player.playbackState == Player.STATE_ENDED
    val resume = player.playWhenReady
    for (entry in parsed) entries[entry.queueItemId] = entry
    player.addMediaItems(parsed.map { mediaItem(it) })
    if (wasEnded && resume && player.mediaItemCount > 0) {
      val next = (player.currentMediaItemIndex + 1).coerceAtMost(player.mediaItemCount - 1)
      player.seekToDefaultPosition(next)
      player.play()
      startHost()
    }
    reporter.updateQueue(itemIds(), repeatName(player.repeatMode), shuffleEnabled, wallMs(), paused = !player.playWhenReady)
    emit("queue")
  }

  fun insert(payload: String) {
    val obj = JSONObject(payload)
    val entry = parseEntry(obj.getJSONObject("item"))
    val player = exo ?: return
    val index = obj.optInt("index", player.mediaItemCount).coerceIn(0, player.mediaItemCount)
    entries[entry.queueItemId] = entry
    player.addMediaItem(index, mediaItem(entry))
    reporter.updateQueue(itemIds(), repeatName(player.repeatMode), shuffleEnabled, wallMs(), paused = !player.playWhenReady)
    emit("queue")
  }

  fun remove(payload: String) {
    val index = JSONObject(payload).optInt("index", -1)
    val player = exo ?: return
    if (index < 0 || index >= player.mediaItemCount) return
    val id = player.getMediaItemAt(index).mediaId
    val removingCurrent = index == player.currentMediaItemIndex
    if (removingCurrent) reporter.leave(failed = false)
    entries.remove(id)
    player.removeMediaItem(index)
    if (player.mediaItemCount == 0) {
      player.pause()
      emit("queue")
      return
    }
    if (!removingCurrent) emit("queue")
  }

  fun move(payload: String) {
    val obj = JSONObject(payload)
    val from = obj.optInt("from", -1)
    val to = obj.optInt("to", -1)
    val player = exo ?: return
    if (from == to || from < 0 || to < 0 || from >= player.mediaItemCount || to >= player.mediaItemCount) return
    player.moveMediaItem(from, to)
    emit("queue")
  }

  fun replace(payload: String) {
    val entry = parseEntry(JSONObject(payload))
    val player = exo ?: return
    val index = indexOf(entry.queueItemId)
    if (index < 0 || index == player.currentMediaItemIndex) return
    val previous = entries[entry.queueItemId]
    val stored = entry.copy(
      playSessionId = previous?.playSessionId ?: entry.playSessionId,
      visits = previous?.visits ?: 0,
      startOffsetMs = 0,
    )
    entries[entry.queueItemId] = stored
    player.replaceMediaItem(index, mediaItem(stored))
  }

  fun play() {
    val player = exo ?: return
    if (player.mediaItemCount == 0) return
    if (recovering || player.playerError != null) {
      cancelNetworkRetry()
      if (networkRetries == 0) captureRetryPosition(player)
      recovering = true
      error = null
      authExpired = false
      attemptNetworkRetry(resume = true)
      syncTicker()
      emit("state")
      return
    }
    if (player.playbackState == Player.STATE_ENDED) {
      player.seekToDefaultPosition(player.currentMediaItemIndex.coerceAtLeast(0))
    } else if (player.playbackState == Player.STATE_IDLE) {
      player.prepare()
    }
    player.play()
    showHost()
    startHost()
    reporter.onClock(wallMs(), paused = false)
    syncTicker()
    emit("state")
  }

  fun pause() {
    val player = exo ?: return
    val retryAtWall = recovering && player.playerError != null && player.mediaItemCount > 0
    cancelNetworkRetry()
    recovering = false
    networkRetries = 0
    pendingNetworkError = null
    if (retryAtWall) attemptNetworkRetry(resume = false)
    player.pause()
    reporter.onClock(wallMs(), paused = true)
    syncTicker()
    emit("state")
  }

  fun stop() {
    abandonRecovery()
    main.removeCallbacks(ticker)
    closeOpenGate()
    reporter.shutdown()
    val player = exo
    applying = true
    try {
      player?.pause()
      player?.clearMediaItems()
    } finally {
      applying = false
    }
    entries.clear()
    clearStreamHeaders()
    shuffleEnabled = false
    error = null
    authExpired = false
    syncTicker()
    emit("queue")
    val service = host
    if (service != null) service.requestStop() else release()
  }

  fun seek(payload: String) {
    seekToWall(JSONObject(payload).optLong("positionMs", 0L))
  }

  fun skipNext() {
    val player = exo ?: return
    if (player.mediaItemCount == 0) return
    val current = player.currentMediaItemIndex
    val next = when {
      current + 1 < player.mediaItemCount -> current + 1
      player.repeatMode == Player.REPEAT_MODE_ALL -> 0
      else -> -1
    }
    if (next < 0) {
      player.pause()
      emit("ended", naturalEnd = false)
      return
    }
    player.seekToDefaultPosition(next)
    player.play()
    startHost()
  }

  fun skipPrevious() {
    val player = exo ?: return
    if (player.mediaItemCount == 0) return
    if (wallMs() > 3_000L) {
      seekToWall(0)
      return
    }
    val current = player.currentMediaItemIndex
    val previous = when {
      current > 0 -> current - 1
      player.repeatMode == Player.REPEAT_MODE_ALL -> player.mediaItemCount - 1
      else -> -1
    }
    if (previous < 0) {
      seekToWall(0)
      return
    }
    player.seekToDefaultPosition(previous)
    player.play()
    startHost()
  }

  fun skipTo(payload: String) {
    val index = JSONObject(payload).optInt("index", -1)
    val player = exo ?: return
    if (index < 0 || index >= player.mediaItemCount || index == player.currentMediaItemIndex) return
    player.seekToDefaultPosition(index)
    player.play()
    startHost()
  }

  fun setShuffle(payload: String) {
    setShuffle(JSONObject(payload).optBoolean("enabled", false))
  }

  fun setRepeat(payload: String) {
    setRepeatMode(repeatMode(JSONObject(payload).optString("mode", "off")))
  }

  fun setSpeed(payload: String) {
    setSpeed(JSONObject(payload).optDouble("speed", 1.0).toFloat())
  }

  fun setVolume(payload: String) {
    val parsed = JSONObject(payload).optDouble("volume", outputVolume.toDouble()).toFloat()
    val previous = outputVolume
    outputVolume = parsed.coerceIn(0f, 1f)
    val player = exo ?: return
    player.volume = outputVolume
    if (outputVolume != previous) reporter.onClock(wallMs(), paused = !player.playWhenReady, force = true)
  }

  fun setEq(payload: String) {
    val json = JSONObject(payload)
    eqEnabled = json.optBoolean("enabled", false)
    val hz = json.optJSONArray("hz")
    val db = json.optJSONArray("db")
    if (hz != null && db != null) {
      val count = minOf(hz.length(), db.length())
      val frequencies = IntArray(count)
      val gains = FloatArray(count)
      for (index in 0 until count) {
        frequencies[index] = hz.optInt(index, 0)
        gains[index] = db.optDouble(index, 0.0).toFloat().coerceIn(-12f, 12f)
      }
      eqFrequencies = frequencies
      eqGains = gains
    }
    applyEqualizer()
  }

  fun reloadCurrent(payload: String = "") {
    val player = exo ?: return
    val current = currentEntry() ?: return
    val play = player.playWhenReady
    val override = if (payload.isNotBlank() && payload != "null") parseEntry(JSONObject(payload)) else null
    val base = if (override != null && override.queueItemId == current.queueItemId) {
      current.copy(
        baseUri = override.baseUri,
        authorization = override.authorization,
        seekMode = override.seekMode,
        title = override.title,
        artist = override.artist,
        album = override.album,
        artworkUri = override.artworkUri,
        durationMs = override.durationMs,
        playMethod = override.playMethod,
        canSeek = override.canSeek,
      )
    } else {
      current
    }
    val wall = startablePosition(wallMs(), base.durationMs)
    val refreshed = base.copy(
      playSessionId = newPlaySessionId(),
      visits = 1,
      startOffsetMs = if (base.seekMode == "reopen") wall else 0L,
    )
    entries[refreshed.queueItemId] = refreshed
    val index = player.currentMediaItemIndex
    abandonRecovery()
    allowSession(refreshed.playSessionId)
    applying = true
    try {
      player.replaceMediaItem(index, mediaItem(refreshed))
      player.seekTo(index, if (refreshed.seekMode == "reopen") 0L else wall)
      if (play) player.play() else player.pause()
    } finally {
      applying = false
    }
    reporter.arm(refreshed, itemIds(), repeatName(player.repeatMode), shuffleEnabled, wall)
    if (play) {
      startHost()
      reporter.onClock(wallMs(), paused = false)
    }
    emit("track", naturalEnd = false)
  }

  fun snapshotJson(reason: String, naturalEnd: Boolean): String {
    return snapshot(reason, naturalEnd).toString()
  }

  fun hasQueue(): Boolean = (exo?.mediaItemCount ?: 0) > 0

  fun sessionOrNull(): MediaSession? = mediaSession

  fun isAudible(): Boolean {
    val player = exo ?: return false
    return player.playWhenReady && player.playbackState != Player.STATE_ENDED && player.playbackState != Player.STATE_IDLE
  }

  fun release() {
    abandonRecovery()
    closeOpenGate()
    releaseEqualizer()
    main.removeCallbacks(ticker)
    reporter.shutdown()
    val session = mediaSession
    mediaSession = null
    exo = null
    transport = null
    entries.clear()
    clearStreamHeaders()
    try {
      session?.player?.release()
    } catch (_: Exception) {
      // Already released with the service.
    }
    try {
      session?.release()
    } catch (_: Exception) {
      // The service may have released it while leaving the foreground.
    }
  }

  private fun setShuffle(enabled: Boolean) {
    val player = exo ?: return
    if (player.mediaItemCount == 0) {
      shuffleEnabled = enabled
      emit("state")
      return
    }
    if (shuffleEnabled == enabled) {
      emit("state")
      return
    }
    val items = (0 until player.mediaItemCount).map { player.getMediaItemAt(it) }
    val ordered = if (enabled) {
      val current = player.currentMediaItemIndex.coerceIn(0, items.lastIndex)
      val head = items[current]
      listOf(head) + items.filterIndexed { index, _ -> index != current }.shuffled()
    } else {
      items.sortedBy { entries[it.mediaId]?.sourceIndex ?: 0 }
    }
    applying = true
    try {
      // setMediaItems builds new sources and rebuffers the current item.
      // Moves keep that source and the playhead.
      moveIntoOrder(player, ordered)
      player.shuffleModeEnabled = false
      shuffleEnabled = enabled
    } finally {
      applying = false
    }
    reporter.updateQueue(itemIds(), repeatName(player.repeatMode), shuffleEnabled, wallMs(), paused = !player.playWhenReady)
    emit("queue")
  }

  /**
   * Places [ordered] by moving items already in the playlist.
   * [Player.moveMediaItem] removes the item, then inserts it at the new index,
   * so a single-item move lands on that index. The current source is not replaced.
   */
  private fun moveIntoOrder(player: Player, ordered: List<MediaItem>) {
    val live = ArrayList<String>(player.mediaItemCount)
    for (index in 0 until player.mediaItemCount) {
      live.add(player.getMediaItemAt(index).mediaId)
    }
    if (live.size != ordered.size) return
    for (targetIndex in ordered.indices) {
      val wanted = ordered[targetIndex].mediaId
      var from = targetIndex
      while (from < live.size && live[from] != wanted) from += 1
      if (from == live.size || from == targetIndex) continue
      player.moveMediaItem(from, targetIndex)
      live.add(targetIndex, live.removeAt(from))
    }
  }

  private fun setRepeatMode(mode: Int) {
    val player = exo ?: return
    player.repeatMode = mode
    reporter.updateQueue(itemIds(), repeatName(mode), shuffleEnabled, wallMs(), paused = !player.playWhenReady)
    emit("state")
  }

  private fun setSpeed(speed: Float) {
    val player = exo ?: return
    player.setPlaybackSpeed(speed.coerceIn(0.5f, 2f))
    emit("state")
  }

  private fun gainForCenter(centerHz: Int): Float {
    val frequencies = eqFrequencies
    val gains = eqGains
    if (frequencies.isEmpty() || centerHz <= 0) return 0f
    var best = 0
    var bestDistance = Double.POSITIVE_INFINITY
    val center = kotlin.math.ln(centerHz.toDouble())
    for (index in frequencies.indices) {
      val hz = frequencies[index]
      if (hz <= 0) continue
      val distance = kotlin.math.abs(center - kotlin.math.ln(hz.toDouble()))
      if (distance < bestDistance) {
        bestDistance = distance
        best = index
      }
    }
    return gains.getOrElse(best) { 0f }
  }

  private fun ensureEqualizer(sessionId: Int): Equalizer? {
    val current = equalizer
    if (current != null && boundSessionId == sessionId) return current
    releaseEqualizer()
    val created = Equalizer(0, sessionId)
    equalizer = created
    boundSessionId = sessionId
    return created
  }

  private fun applyEqualizer() {
    val player = exo ?: return
    val sessionId = player.audioSessionId
    if (sessionId == 0) return
    try {
      val effect = ensureEqualizer(sessionId) ?: return
      if (!eqEnabled) {
        effect.enabled = false
        return
      }
      val range = effect.bandLevelRange
      val minLevel = range[0].toInt()
      val maxLevel = range[1].toInt()
      val bands = effect.numberOfBands.toInt()
      for (band in 0 until bands) {
        val centerHz = effect.getCenterFreq(band.toShort()) / 1000
        val millibels = (gainForCenter(centerHz) * 100f).toInt().coerceIn(minLevel, maxLevel)
        effect.setBandLevel(band.toShort(), millibels.toShort())
      }
      effect.enabled = true
    } catch (error: Exception) {
      Log.w(TAG, "Equalizer was not applied: ${error.javaClass.simpleName}")
      releaseEqualizer()
    }
  }

  private fun releaseEqualizer() {
    val effect = equalizer ?: return
    equalizer = null
    boundSessionId = 0
    try {
      effect.enabled = false
      effect.release()
    } catch (_: Exception) {
      // The session may already be gone.
    }
  }

  /**
   * Only the current item's stream may open (see [GatedDataSource]), so the next one is never
   * preloaded. Starting closer to the end than the start buffer would then buffer forever.
   */
  private fun startablePosition(targetMs: Long, durationMs: Long): Long =
    if (durationMs > 0L) targetMs.coerceIn(0L, (durationMs - END_MARGIN_MS).coerceAtLeast(0L))
    else targetMs.coerceAtLeast(0L)

  private fun seekToWall(targetMs: Long) {
    val player = exo ?: return
    val entry = currentEntry() ?: return
    val target = startablePosition(targetMs, entry.durationMs)
    if (entry.seekMode != "reopen") {
      entry.startOffsetMs = 0
      player.seekTo(target)
    } else {
      val updated = entry.copy(startOffsetMs = target)
      entries[updated.queueItemId] = updated
      val index = player.currentMediaItemIndex
      allowSession(updated.playSessionId)
      applying = true
      try {
        player.replaceMediaItem(index, mediaItem(updated))
        player.seekTo(index, 0)
      } finally {
        applying = false
      }
    }
    reporter.onSeek(wallMs(), paused = !player.playWhenReady)
    emit("seek")
  }

  private fun remoteSkip(next: Boolean) {
    val now = SystemClock.elapsedRealtime()
    if (now - lastRemoteSkip < SKIP_GAP_MS) return
    lastRemoteSkip = now
    if (castHidden) return emitCastKey(if (next) "next" else "previous")
    if (next) skipNext() else skipPrevious()
    emitUserPlay()
  }

  private fun emitUserPlay() {
    emitter?.invoke(JSONObject().put("reason", "userPlay").toString())
  }

  /**
   * While another device plays for us, this player only holds the queue: hide its notification
   * and hand any media key that still reaches the session to JS, which controls the target.
   */
  fun setCasting(casting: Boolean) {
    if (!casting) {
      // The notification returns when playback starts here again.
      castHidden = false
      return
    }
    castHidden = true
    mediaSession?.let { session -> host?.drop(session) }
  }

  private fun showHost() {
    castHidden = false
    host?.let { service -> mediaSession?.let { session -> service.adopt(session) } }
  }

  private fun emitCastKey(key: String) {
    emitter?.invoke(JSONObject().put("reason", "castKey").put("key", key).toString())
  }

  private fun castKey(): Boolean {
    if (castHidden) emitCastKey("toggle")
    return castHidden
  }

  private fun ensure(context: Context) {
    app = context.applicationContext
    // OnCreate can run on the native-modules thread. ExoPlayer binds to that
    // looper, and later main-thread commands then fail. Create it on main only.
    if (Looper.myLooper() != Looper.getMainLooper()) return
    if (exo == null || mediaSession == null) createPlayer(app ?: return)
    if (castHidden) return
    host?.let { service -> mediaSession?.let { session -> service.adopt(session) } }
  }

  private fun ensurePlayer(): ExoPlayer {
    val context = app ?: throw IllegalStateException("Playback is not initialized")
    ensure(context)
    return exo ?: throw IllegalStateException("Playback is not initialized")
  }

  private fun createPlayer(context: Context) {
    val http = DefaultHttpDataSource.Factory()
      .setUserAgent("Jellyfy/1.0.0")
      .setAllowCrossProtocolRedirects(true)
      .setConnectTimeoutMs(15_000)
      .setReadTimeoutMs(READ_TIMEOUT_MS)
    val upstream = DefaultDataSource.Factory(context, http)
    val resolving = ResolvingDataSource.Factory(upstream) { spec: DataSpec ->
      val session = spec.uri.getQueryParameter("playSessionId")
      val header = headers[spec.uri.toString()] ?: session?.let { sessionHeaders[it] }
      if (header.isNullOrEmpty()) {
        spec
      } else {
        val merged = HashMap(spec.httpRequestHeaders)
        merged["Authorization"] = header
        spec.buildUpon().setHttpRequestHeaders(merged).build()
      }
    }
    val loadControl = DefaultLoadControl.Builder()
      .setBufferDurationsMs(30_000, 600_000, START_BUFFER_MS, 5_000)
      .build()
    val audio = AudioAttributes.Builder()
      .setUsage(C.USAGE_MEDIA)
      .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
      .build()
    val sources = DefaultMediaSourceFactory(GatedDataSourceFactory(resolving)).setLoadErrorHandlingPolicy(RetryPolicy())
    val player = ExoPlayer.Builder(context)
      .setLooper(Looper.getMainLooper())
      .setMediaSourceFactory(sources)
      .setLoadControl(loadControl)
      .setAudioAttributes(audio, /* handleAudioFocus = */ true)
      .setHandleAudioBecomingNoisy(true)
      .setWakeMode(C.WAKE_MODE_NETWORK)
      .setSeekBackIncrementMs(10_000)
      .setSeekForwardIncrementMs(10_000)
      .build()
    player.shuffleModeEnabled = false
    player.repeatMode = Player.REPEAT_MODE_OFF
    player.addListener(playerListener)
    player.setPlaybackSpeed(1f)
    player.volume = outputVolume
    val forwarded = TransportPlayer(player)
    val session = MediaSession.Builder(context, forwarded)
      .setId("jellyfy")
      .setSessionActivity(launchIntent(context))
      .build()
    exo = player
    transport = forwarded
    mediaSession = session
    applyEqualizer()
  }

  private fun launchIntent(context: Context): PendingIntent {
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent()
    launch.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    return PendingIntent.getActivity(
      context,
      1,
      launch,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }

  private fun startHost() {
    val context = app ?: return
    try {
      ContextCompat.startForegroundService(context, Intent(context, PlaybackService::class.java))
    } catch (error: Exception) {
      Log.w(TAG, "Foreground service was not started: ${error.javaClass.simpleName}")
      this.error = "Playback cannot continue in the background"
      emit("error")
    }
  }

  private fun mediaItem(entry: QueueEntry): MediaItem {
    val uri = playbackUri(entry)
    if (entry.authorization.isNotEmpty()) {
      headers[uri] = entry.authorization
      sessionHeaders[entry.playSessionId] = entry.authorization
    }
    val metadata = MediaMetadata.Builder()
      .setTitle(entry.title)
      .setArtist(entry.artist)
      .setAlbumTitle(entry.album)
      .setIsPlayable(true)
    if (entry.durationMs > 0) metadata.setDurationMs(entry.durationMs)
    entry.artworkUri?.let { artwork ->
      runCatching { metadata.setArtworkUri(Uri.parse(artwork)) }
    }
    return MediaItem.Builder()
      .setMediaId(entry.queueItemId)
      .setUri(uri)
      .setMediaMetadata(metadata.build())
      .build()
  }

  private fun currentEntry(): QueueEntry? {
    val id = exo?.currentMediaItem?.mediaId ?: return null
    return entries[id]
  }

  private fun itemIds(): List<String> = playOrder().map { it.itemId }

  private fun playOrder(): List<QueueEntry> {
    val player = exo ?: return emptyList()
    val list = ArrayList<QueueEntry>(player.mediaItemCount)
    for (index in 0 until player.mediaItemCount) {
      entries[player.getMediaItemAt(index).mediaId]?.let { list.add(it) }
    }
    return list
  }

  private fun indexOf(id: String): Int {
    val player = exo ?: return -1
    for (index in 0 until player.mediaItemCount) {
      if (player.getMediaItemAt(index).mediaId == id) return index
    }
    return -1
  }

  private fun wallMs(): Long {
    val player = exo ?: return 0L
    val offset = currentEntry()?.startOffsetMs ?: 0L
    val duration = currentEntry()?.durationMs ?: 0L
    val wall = offset + player.currentPosition.coerceAtLeast(0L)
    return if (duration > 0L) wall.coerceAtMost(duration) else wall
  }

  private fun syncTicker() {
    main.removeCallbacks(ticker)
    val player = exo
    if (player != null && shouldTick(player)) main.post(ticker)
  }

  private fun shouldTick(player: Player): Boolean {
    return player.playWhenReady &&
      player.playbackState != Player.STATE_IDLE &&
      player.playbackState != Player.STATE_ENDED &&
      player.playerError == null
  }

  private fun noteTransition(reason: Int) {
    abandonRecovery()
    val player = exo ?: return
    val entry = currentEntry() ?: return
    if (entry.visits > 0) {
      val revisited = entry.copy(playSessionId = newPlaySessionId(), startOffsetMs = 0L, visits = entry.visits + 1)
      entries[revisited.queueItemId] = revisited
      allowSession(revisited.playSessionId)
      applying = true
      try {
        val index = player.currentMediaItemIndex
        player.replaceMediaItem(index, mediaItem(revisited))
        // Replacing the current item can leave the masked state at ENDED, or on another item:
        // removing the last item makes Media3 fall back to the first one. Restart the new item.
        if (player.playbackState == Player.STATE_ENDED || player.currentMediaItemIndex != index) {
          if (player.currentMediaItemIndex != index) restoringTransitions += 1
          player.seekTo(index, 0L)
        }
      } finally {
        applying = false
      }
      reporter.arm(revisited, itemIds(), repeatName(player.repeatMode), shuffleEnabled, 0L)
    } else {
      entry.visits = 1
      allowSession(entry.playSessionId)
      reporter.arm(entry, itemIds(), repeatName(player.repeatMode), shuffleEnabled, wallMs())
    }
    val natural = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO
    emit("track", naturalEnd = natural)
    if (player.playWhenReady) reporter.onClock(wallMs(), paused = false)
  }

  private fun publicError(failure: PlaybackException): String {
    val http = generateSequence<Throwable>(failure) { it.cause }
      .filterIsInstance<HttpDataSource.InvalidResponseCodeException>()
      .firstOrNull()
    if (http?.responseCode == 401 || http?.responseCode == 403) {
      authExpired = true
      return "Session expired"
    }
    return when (failure.errorCode) {
      PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
      PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
      -> "Network connection lost"
      PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED,
      PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
      PlaybackException.ERROR_CODE_DECODER_INIT_FAILED,
      -> "This audio format is not supported"
      else -> "Playback failed"
    }
  }

  private fun snapshot(reason: String, naturalEnd: Boolean): JSONObject {
    val player = exo
    val ids = JSONArray()
    val metas = JSONArray()
    val includeMeta = reason != "position"
    for (entry in playOrder()) {
      ids.put(entry.queueItemId)
      if (!includeMeta) continue
      metas.put(
        JSONObject()
          .put("queueItemId", entry.queueItemId)
          .put("sourceIndex", entry.sourceIndex)
          .put("itemId", entry.itemId)
          .put("title", entry.title)
          .put("artist", entry.artist)
          .put("album", entry.album)
          .put("artworkUri", entry.artworkUri ?: "")
          .put("durationMs", entry.durationMs),
      )
    }
    val count = player?.mediaItemCount ?: 0
    val index = if (count == 0 || player == null) -1 else player.currentMediaItemIndex
    val playing = player != null &&
      count > 0 &&
      player.playWhenReady &&
      player.playbackState != Player.STATE_ENDED &&
      player.playerError == null
    val body = JSONObject()
      .put("queueItemIds", ids)
      .put("index", index)
      .put("positionMs", if (count == 0) 0 else wallMs())
      .put("durationMs", currentEntry()?.durationMs ?: 0)
      .put("bufferedPositionMs", if (player == null) 0 else (currentEntry()?.startOffsetMs ?: 0) + player.bufferedPosition.coerceAtLeast(0))
      .put("bufferedStartMs", currentEntry()?.startOffsetMs ?: 0)
      .put("playing", playing)
      .put("buffering", player?.playbackState == Player.STATE_BUFFERING)
      .put("shuffle", shuffleEnabled)
      .put("repeat", repeatName(player?.repeatMode ?: Player.REPEAT_MODE_OFF))
      .put("speed", player?.playbackParameters?.speed?.toDouble() ?: 1.0)
      .put("error", error ?: JSONObject.NULL)
      .put("authExpired", authExpired)
      .put("playSessionId", currentEntry()?.playSessionId ?: JSONObject.NULL)
      .put("itemId", currentEntry()?.itemId ?: JSONObject.NULL)
      .put("ended", player?.playbackState == Player.STATE_ENDED)
      .put("generation", generation)
      .put("reason", reason)
      .put("naturalEnd", naturalEnd)
      .put("revision", revision)
    if (includeMeta) body.put("items", metas)
    return body
  }

  private fun emit(reason: String, naturalEnd: Boolean = false) {
    revision += 1
    val json = snapshot(reason, naturalEnd).toString()
    emitter?.invoke(json)
  }

  private val playerListener = object : Player.Listener {
    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      if (applying || mediaItem == null) return
      if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED) return
      if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK && restoringTransitions > 0) {
        // The seek that put a revisited item back on its own index. Already armed by noteTransition.
        restoringTransitions -= 1
        return
      }
      noteTransition(reason)
    }

    override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
      if (applying) return
      val sameItem = oldPosition.mediaItemIndex == newPosition.mediaItemIndex
      val repeatOne = exo?.repeatMode == Player.REPEAT_MODE_ONE
      val wrapped = reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION &&
        sameItem &&
        repeatOne &&
        newPosition.positionMs < 1_500 &&
        oldPosition.positionMs > 2_000
      if (!wrapped) return
      reporter.onSeek(0, paused = false)
      emit("replay", naturalEnd = true)
    }

    override fun onPlaybackStateChanged(playbackState: Int) {
      if (playbackState == Player.STATE_READY) {
        recovering = false
        networkRetries = 0
        pendingNetworkError = null
        error = null
        authExpired = false
      } else if (recovering) {
        syncTicker()
        return
      }
      if (playbackState == Player.STATE_ENDED && !applying && exo?.playbackState == Player.STATE_ENDED) {
        reporter.onClock(wallMs(), paused = true)
        emit("ended", naturalEnd = true)
      } else if (!applying) {
        emit("state")
      }
      syncTicker()
    }

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      if (applying) return
      if (recovering) {
        if (playWhenReady) return
        // Lock-screen pause does not go through pause(). Finish the reopen quietly and stay paused.
        cancelNetworkRetry()
        recovering = false
        networkRetries = 0
        pendingNetworkError = null
        val player = exo
        if (player != null && player.playerError != null && player.mediaItemCount > 0) {
          main.post { attemptNetworkRetry(resume = false) }
        }
      }
      reporter.onClock(wallMs(), paused = !playWhenReady)
      emit("state")
      syncTicker()
      if (playWhenReady) startHost()
    }

    override fun onIsLoadingChanged(isLoading: Boolean) {
      if (!applying && !recovering) emit("state")
    }

    override fun onAudioSessionIdChanged(audioSessionId: Int) {
      applyEqualizer()
    }

    override fun onPlayerError(playbackError: PlaybackException) {
      if (ignorePlayerError) return
      val player = exo
      if (player == null || player.mediaItemCount == 0 || isOpenGateClosed()) {
        abandonRecovery()
        return
      }
      val transient = playbackError.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
        playbackError.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
      if (transient && networkRetries < NETWORK_RETRY_LIMIT) {
        if (networkRetries == 0) captureRetryPosition(player)
        networkRetries += 1
        recovering = true
        pendingNetworkError = playbackError
        Log.w(TAG, "Playback network error ${playbackError.errorCodeName}; retry $networkRetries")
        main.removeCallbacks(networkRetry)
        main.postDelayed(networkRetry, 700L * networkRetries)
        return
      }
      finishPlaybackError(playbackError)
    }
  }

  /**
   * Restarts the current item after a dropped Jellyfin socket.
   * Direct streams resume with a range request. Transcodes need a new play session because
   * Stopped is what kills the old ffmpeg job, and the old job is already dead.
   * [setMediaItems] carries the wall position: after an error, prepare() alone resolves a placeholder timeline at 0.
   */
  private fun attemptNetworkRetry(resume: Boolean) {
    val player = exo ?: return
    val failure = pendingNetworkError
    if (isOpenGateClosed() || player.mediaItemCount == 0) return
    val index = retryIndex.coerceIn(0, player.mediaItemCount - 1)
    val entry = entries[player.getMediaItemAt(index).mediaId]
    if (entry == null) {
      if (failure != null) finishPlaybackError(failure)
      return
    }
    val items = ArrayList<MediaItem>(player.mediaItemCount)
    for (i in 0 until player.mediaItemCount) items.add(player.getMediaItemAt(i))
    val resumeAt = startablePosition(retryWallMs, entry.durationMs)
    applying = true
    try {
      if (entry.seekMode == "reopen") {
        val refreshed = entry.copy(
          playSessionId = newPlaySessionId(),
          visits = entry.visits.coerceAtLeast(1),
          startOffsetMs = resumeAt,
        )
        entries[refreshed.queueItemId] = refreshed
        allowSession(refreshed.playSessionId)
        items[index] = mediaItem(refreshed)
        player.setMediaItems(items, index, 0L)
        player.prepare()
        if (resume) player.play()
        reporter.arm(refreshed, itemIds(), repeatName(player.repeatMode), shuffleEnabled, resumeAt)
      } else {
        allowSession(entry.playSessionId)
        player.setMediaItems(items, index, resumeAt)
        player.prepare()
        if (resume) player.play()
      }
    } finally {
      applying = false
    }
    if (resume) {
      startHost()
      reporter.onClock(wallMs(), paused = false)
    }
  }

  private fun finishPlaybackError(playbackError: PlaybackException) {
    recovering = false
    networkRetries = 0
    pendingNetworkError = null
    cancelNetworkRetry()
    error = publicError(playbackError)
    Log.w(TAG, "Playback error ${playbackError.errorCodeName}")
    reporter.leave(failed = true)
    emit("error")
    syncTicker()
  }

  private fun captureRetryPosition(player: ExoPlayer) {
    val duration = currentEntry()?.durationMs ?: 0L
    var wall = wallMs()
    if (duration > 1_000L) wall = wall.coerceAtMost((duration - 150L).coerceAtLeast(0L))
    retryWallMs = wall
    retryIndex = player.currentMediaItemIndex.coerceAtLeast(0)
  }

  private fun abandonRecovery() {
    cancelNetworkRetry()
    recovering = false
    networkRetries = 0
    pendingNetworkError = null
  }

  private fun cancelNetworkRetry() {
    main.removeCallbacks(networkRetry)
  }

  private fun clearStreamHeaders() {
    headers.clear()
    sessionHeaders.clear()
  }

  private fun isOpenGateClosed(): Boolean = synchronized(openLock) { openGateClosed }

  private fun allowSession(session: String?) {
    if (session.isNullOrEmpty()) return
    synchronized(openLock) {
      val changed = openGateClosed || openPlaySessionId != session
      openGateClosed = false
      openPlaySessionId = session
      if (changed) openLock.notifyAll()
    }
  }

  private fun closeOpenGate() {
    synchronized(openLock) {
      openGateClosed = true
      openLock.notifyAll()
    }
  }

  private fun syncOpenSession() {
    if (isOpenGateClosed()) return
    val session = currentEntry()?.playSessionId ?: return
    allowSession(session)
  }

  /**
   * Blocks a remote open until [session] is the current item.
   * Media3 opens the next playlist item once the current file is buffered. With SR that next item
   * is always another Jellyfin stream, and opening it resets the stream that is still playing.
   * The main looper must not wait: a loader blocked here is woken by [allowSession] or interrupted on release.
   */
  private fun awaitStreamOpen(uri: Uri) {
    if (Looper.myLooper() == Looper.getMainLooper()) return
    val scheme = uri.scheme?.lowercase()
    if (scheme != "http" && scheme != "https") return
    val session = uri.getQueryParameter("playSessionId")
    if (session.isNullOrEmpty()) return
    synchronized(openLock) {
      while (!openGateClosed && openPlaySessionId != null && session != openPlaySessionId) {
        if (Thread.currentThread().isInterrupted) throw InterruptedIOException("stream open interrupted")
        try {
          openLock.wait(200L)
        } catch (interrupted: InterruptedException) {
          Thread.currentThread().interrupt()
          throw InterruptedIOException("stream open interrupted")
        }
      }
      if (openGateClosed || Thread.currentThread().isInterrupted) {
        throw InterruptedIOException("stream open interrupted")
      }
    }
  }

  private class TransportPlayer(player: Player) : ForwardingPlayer(player) {
    // Only the notification, lock screen and media keys come through here. The app and remote
    // controllers call the runtime directly.
    override fun play() {
      if (PlaybackRuntime.castKey()) return
      super.play()
      PlaybackRuntime.emitUserPlay()
    }

    override fun pause() {
      if (!PlaybackRuntime.castKey()) super.pause()
    }

    override fun setPlayWhenReady(playWhenReady: Boolean) {
      if (PlaybackRuntime.castKey()) return
      super.setPlayWhenReady(playWhenReady)
      if (playWhenReady) PlaybackRuntime.emitUserPlay()
    }

    override fun seekToNext() = PlaybackRuntime.remoteSkip(true)
    override fun seekToNextMediaItem() = PlaybackRuntime.remoteSkip(true)
    override fun seekToPrevious() = PlaybackRuntime.remoteSkip(false)
    override fun seekToPreviousMediaItem() = PlaybackRuntime.remoteSkip(false)

    override fun seekTo(positionMs: Long) {
      PlaybackRuntime.seekToWall(positionMs)
    }

    override fun setShuffleModeEnabled(shuffleModeEnabled: Boolean) {
      PlaybackRuntime.setShuffle(shuffleModeEnabled)
    }

    override fun getShuffleModeEnabled(): Boolean = PlaybackRuntime.shuffleEnabled

    override fun setRepeatMode(repeatMode: Int) {
      PlaybackRuntime.setRepeatMode(repeatMode)
    }

    override fun setPlaybackSpeed(speed: Float) {
      PlaybackRuntime.setSpeed(speed)
    }

    override fun getCurrentPosition(): Long = PlaybackRuntime.wallMs()

    override fun getBufferedPosition(): Long {
      val offset = PlaybackRuntime.currentEntry()?.startOffsetMs ?: 0L
      return offset + wrappedPlayer.bufferedPosition.coerceAtLeast(0L)
    }

    override fun getDuration(): Long {
      val meta = PlaybackRuntime.currentEntry()?.durationMs ?: 0L
      if (meta > 0L) return meta
      val raw = wrappedPlayer.duration
      return if (raw > 0L) raw else C.TIME_UNSET
    }

    override fun getAvailableCommands(): Player.Commands {
      return wrappedPlayer.availableCommands.buildUpon()
        .add(Player.COMMAND_PLAY_PAUSE)
        .add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        .add(Player.COMMAND_SEEK_TO_NEXT)
        .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
        .add(Player.COMMAND_SEEK_TO_PREVIOUS)
        .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
        .add(Player.COMMAND_SET_SHUFFLE_MODE)
        .add(Player.COMMAND_SET_REPEAT_MODE)
        .add(Player.COMMAND_SET_SPEED_AND_PITCH)
        .build()
    }
  }

  private class RetryPolicy : DefaultLoadErrorHandlingPolicy() {
    override fun getMinimumLoadableRetryCount(dataType: Int): Int = 6

    override fun getRetryDelayMsFor(loadErrorInfo: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
      val failure = loadErrorInfo.exception
      if (failure is HttpDataSource.InvalidResponseCodeException) {
        val code = failure.responseCode
        if (code == 401 || code == 403 || code == 404) return C.TIME_UNSET
      }
      if (loadErrorInfo.errorCount <= 5 && failure is java.io.IOException) {
        return (1_000L * loadErrorInfo.errorCount).coerceAtMost(5_000L)
      }
      return C.TIME_UNSET
    }
  }

  private class GatedDataSourceFactory(
    private val upstream: DataSource.Factory,
  ) : DataSource.Factory {
    override fun createDataSource(): DataSource = GatedDataSource(upstream.createDataSource())
  }

  private class GatedDataSource(
    private val upstream: DataSource,
  ) : DataSource {
    override fun addTransferListener(transferListener: TransferListener) {
      upstream.addTransferListener(transferListener)
    }

    override fun open(dataSpec: DataSpec): Long {
      awaitStreamOpen(dataSpec.uri)
      return upstream.open(dataSpec)
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
      return upstream.read(buffer, offset, length)
    }

    override fun getUri(): Uri? = upstream.uri

    override fun getResponseHeaders(): Map<String, List<String>> = upstream.responseHeaders

    override fun close() {
      upstream.close()
    }
  }
}
