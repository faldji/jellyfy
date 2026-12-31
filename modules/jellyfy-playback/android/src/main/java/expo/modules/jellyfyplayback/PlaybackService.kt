package expo.modules.jellyfyplayback

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * Foreground media service. Playback continues after the activity is destroyed.
 * Swiping the app away while a queue is loaded does not stop an in-progress album.
 * A force-stop still kills the process. Android does not promise otherwise.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {
  private var adopted = false
  private var dropped = false
  private var stopping = false

  override fun onCreate() {
    super.onCreate()
    // Satisfy the foreground deadline once. Media3 replaces this notification, then starts the
    // service again. Do not call startForeground from onStartCommand or that placeholder wins.
    ensureForeground()
    setShowNotificationForIdlePlayer(SHOW_NOTIFICATION_FOR_IDLE_PLAYER_ALWAYS)
    if (Build.VERSION.SDK_INT >= 31) {
      setListener(object : Listener {
        override fun onForegroundServiceStartNotAllowedException() {
          Log.w("JellyfyPlayback", "Foreground playback was not allowed")
        }
      })
    }
    PlaybackRuntime.initialize(this)
    PlaybackRuntime.bindService(this)
  }

  private fun ensureForeground() {
    val channelId = "default_channel_id"
    if (Build.VERSION.SDK_INT >= 26) {
      // Creating an existing channel only refreshes its name, which follows the system language.
      val manager = getSystemService(NotificationManager::class.java)
      val channel = NotificationChannel(channelId, getString(R.string.jellyfy_playback_channel), NotificationManager.IMPORTANCE_LOW)
      channel.setShowBadge(false)
      channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      manager.createNotificationChannel(channel)
    }
    val notification = if (Build.VERSION.SDK_INT >= 26) {
      Notification.Builder(this, channelId)
        .setSmallIcon(applicationInfo.icon)
        .setContentTitle("Jellyfy")
        .setOngoing(true)
        .setCategory(Notification.CATEGORY_TRANSPORT)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .build()
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
        .setSmallIcon(applicationInfo.icon)
        .setContentTitle("Jellyfy")
        .setOngoing(true)
        .setCategory(Notification.CATEGORY_TRANSPORT)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .build()
    }
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(1001, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(1001, notification)
    }
  }

  fun adopt(session: MediaSession) {
    if (adopted) return
    if (dropped) {
      dropped = false
      try {
        ensureForeground()
      } catch (error: Exception) {
        Log.w("JellyfyPlayback", "Foreground playback was not restored: ${error.javaClass.simpleName}")
      }
    }
    addSession(session)
    adopted = true
  }

  /** Takes the media notification down without releasing the player. */
  fun drop(session: MediaSession) {
    if (adopted) removeSession(session)
    adopted = false
    dropped = true
    if (Build.VERSION.SDK_INT >= 24) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(true)
    }
    getSystemService(NotificationManager::class.java).cancel(1001)
    stopSelf()
  }

  fun requestStop() {
    stopping = true
    stopSelf()
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
    return PlaybackRuntime.sessionOrNull()
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    if (!PlaybackRuntime.hasQueue()) pauseAllPlayersAndStopSelf()
  }

  override fun onDestroy() {
    adopted = false
    if (stopping) PlaybackRuntime.release() else PlaybackRuntime.unbindService(this)
    super.onDestroy()
  }
}
