package expo.modules.jellyfyplayback

import android.util.Log
import androidx.core.os.bundleOf
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class JellyfyPlaybackModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("JellyfyPlayback")
    Events("onPlayback")

    OnCreate {
      appContext.reactContext?.applicationContext?.let { context ->
        PlaybackRuntime.initialize(context)
      }
    }

    OnStartObserving {
      PlaybackRuntime.setEmitter { json ->
        sendEvent("onPlayback", bundleOf("json" to json))
      }
      PlaybackRuntime.post {
        sendEvent("onPlayback", bundleOf("json" to PlaybackRuntime.snapshotJson("session", false)))
      }
    }

    OnStopObserving {
      PlaybackRuntime.setEmitter(null)
    }

    OnDestroy {
      PlaybackRuntime.setEmitter(null)
    }

    AsyncFunction("command") Coroutine { name: String, payload: String ->
      withContext(Dispatchers.Main) {
        try {
          dispatch(name, payload)
        } catch (error: IllegalArgumentException) {
          throw error
        } catch (error: Exception) {
          val where = error.stackTrace.take(4).joinToString(" <- ") { frame ->
            "${frame.className.substringAfterLast('.')}.${frame.methodName}:${frame.lineNumber}"
          }
          Log.w("JellyfyPlayback", "Command failed: ${error.javaClass.simpleName} $where")
          throw IllegalStateException("Playback command failed")
        }
      }
    }

    AsyncFunction("getSnapshot") Coroutine { ->
      withContext(Dispatchers.Main) {
        PlaybackRuntime.snapshotJson("session", false)
      }
    }
  }

  private fun dispatch(name: String, payload: String) {
    val context = appContext.reactContext?.applicationContext
      ?: throw IllegalStateException("Playback is not initialized")
    if (name == "initialize") {
      PlaybackRuntime.initialize(context)
      return
    }
    when (name) {
      "setSession" -> PlaybackRuntime.setSession(payload)
      "setQueue" -> PlaybackRuntime.setQueue(payload)
      "append" -> PlaybackRuntime.append(payload)
      "insert" -> PlaybackRuntime.insert(payload)
      "remove" -> PlaybackRuntime.remove(payload)
      "move" -> PlaybackRuntime.move(payload)
      "replace" -> PlaybackRuntime.replace(payload)
      "play" -> PlaybackRuntime.play()
      "pause" -> PlaybackRuntime.pause()
      "stop" -> PlaybackRuntime.stop()
      "seek" -> PlaybackRuntime.seek(payload)
      "skipNext" -> PlaybackRuntime.skipNext()
      "skipPrevious" -> PlaybackRuntime.skipPrevious()
      "skipTo" -> PlaybackRuntime.skipTo(payload)
      "shuffle" -> PlaybackRuntime.setShuffle(payload)
      "repeat" -> PlaybackRuntime.setRepeat(payload)
      "speed" -> PlaybackRuntime.setSpeed(payload)
      "volume" -> PlaybackRuntime.setVolume(payload)
      "eq" -> PlaybackRuntime.setEq(payload)
      "reload" -> PlaybackRuntime.reloadCurrent(payload)
      "casting" -> PlaybackRuntime.setCasting(payload == "1")
      else -> throw IllegalArgumentException("Unknown playback command")
    }
  }
}
