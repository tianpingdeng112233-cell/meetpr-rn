package com.meetpr.resttimer

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RestTimerNotificationModule : Module() {
  private var openRequested: Map<String, String>? = null
  private val context get() = requireNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("RestTimerNotification")
    Events("onOpenTraining")

    // Loading JS on a cold launch never restores an old in-page rest.
    OnCreate { RestTimerNotifications.enterForeground(context) }
    OnActivityEntersForeground { RestTimerNotifications.enterForeground(context) }
    OnActivityEntersBackground { RestTimerNotifications.leaveForeground() }
    OnNewIntent { intent ->
      takeOpenRequest(intent)?.let { origin ->
        openRequested = origin
        sendEvent("onOpenTraining")
      }
    }
    Function("consumeOpenRequest") {
      val fromLaunch = takeOpenRequest(appContext.currentActivity?.intent)
      val requested = openRequested ?: fromLaunch
      openRequested = null
      requested
    }
    Function("isPermissionGranted") { RestTimerNotifications.isPermissionGranted(context) }
    Function("show") { endAtEpochMs: Double, body: String, labels: Map<String, String>, alerts: Map<String, Boolean> ->
      RestTimerNotifications.show(context, endAtEpochMs.toLong(), body, labels, alerts)
    }
    Function("playCompletionSound") { RestTimerNotifications.playCompletionSound(context) }
    Function("hide") { origin: Map<String, String> -> RestTimerNotifications.hide(context, origin) }
    Function("consumeState") { origin: Map<String, String> -> RestTimerNotifications.consumeState(context, origin) }
  }

  private fun takeOpenRequest(intent: Intent?): Map<String, String>? {
    if (intent?.getBooleanExtra(RestTimerNotifications.OPEN_TRAINING, false) != true) return null
    intent.removeExtra(RestTimerNotifications.OPEN_TRAINING)
    return RestTimerNotifications.originKeys.associateWith { key ->
      intent.getStringExtra("${RestTimerNotifications.OPEN_TRAINING}.$key") ?: ""
    }
  }
}
