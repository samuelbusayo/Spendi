package com.spendi.capture

import android.Manifest
import android.content.ContentResolver
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Telephony.Sms
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SpendiSmsModule : Module() {
  private var observing: ContentResolver? = null
  private val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
    override fun onChange(selfChange: Boolean) {
      if (observing != null && hasAccess()) sendEvent("onInboxChanged")
    }
  }

  private fun hasAccess() = appContext.reactContext?.checkSelfPermission(
    Manifest.permission.READ_SMS
  ) == PackageManager.PERMISSION_GRANTED

  private fun stopObserving() {
    observing?.unregisterContentObserver(observer)
    observing = null
  }

  override fun definition() = ModuleDefinition {
    Name("SpendiSms")
    Events("onInboxChanged")
    Function("hasReadPermission") { hasAccess() }

    // Watch the provider, so the notification arrives after the message was written.
    OnStartObserving {
      if (hasAccess() && observing == null) {
        try {
          val resolver = appContext.reactContext?.contentResolver
          resolver?.registerContentObserver(Sms.CONTENT_URI, true, observer)
          observing = resolver
        } catch (_: SecurityException) {
          sendEvent("onInboxChanged")
        }
      }
    }
    OnStopObserving { stopObserving() }
    OnDestroy { stopObserving() }

    AsyncFunction("readInbox") { after: Double, since: Double, limit: Int, senders: List<String>, promise: Promise ->
      try {
        if (!hasAccess()) throw SecurityException()
        val resolver = requireNotNull(appContext.reactContext).contentResolver
        val rows = mutableListOf<Map<String, Any>>()
        val allowed = senders.toSet()
        val punctuation = Regex("[^a-z0-9]")
        val cursor = resolver.query(
          Sms.Inbox.CONTENT_URI, arrayOf(Sms._ID, Sms.ADDRESS, Sms.DATE, Sms.BODY),
          "${Sms._ID} > ? AND ${Sms.DATE} >= ?",
          arrayOf(after.toLong().toString(), since.toLong().toString()), "${Sms._ID} ASC"
        ) ?: throw IllegalStateException()
        cursor.use {
          while (rows.size < limit.coerceIn(1, 500) && it.moveToNext()) {
            val address = it.getString(1).orEmpty()
            val trusted = address.lowercase().replace(punctuation, "") in allowed
            // Non-bank rows advance the high-water mark without crossing the bridge with private data.
            rows.add(mapOf(
              "id" to it.getLong(0).toDouble(), "date" to it.getLong(2).toDouble(),
              "address" to if (trusted) address else "",
              "body" to if (trusted) it.getString(3).orEmpty() else ""
            ))
          }
        }
        promise.resolve(rows)
      } catch (_: SecurityException) {
        promise.reject("ERR_SMS_PERMISSION", "SMS access is off.", null)
      } catch (_: Exception) {
        promise.reject("ERR_SMS_INBOX", "Could not read the SMS inbox.", null)
      }
    }
  }
}
