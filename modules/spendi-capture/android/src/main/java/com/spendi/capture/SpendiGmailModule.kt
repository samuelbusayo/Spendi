package com.spendi.capture

import java.net.URL
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import android.accounts.Account
import android.app.Activity
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.auth.api.identity.RevokeAccessRequest
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val READ_ONLY = "https://www.googleapis.com/auth/gmail.readonly"
private const val REQUEST_CODE = 0x5347

class SpendiGmailModule : Module() {
  private val scopes = listOf(Scope(READ_ONLY))
  private data class Pending(val promise: Promise, val profile: Boolean)
  private var pending: Pending? = null

  private fun consentRequired(promise: Promise) =
    promise.reject("ERR_GMAIL_CONSENT", "Gmail consent is required.", null)

  private fun unavailable(promise: Promise) =
    promise.reject("ERR_GMAIL_AUTH", "Google authorization unavailable.", null)

  // Use only a token issued directly by Play services. Never accept a caller-supplied identity.
  private fun finish(result: AuthorizationResult, promise: Promise, profile: Boolean) {
    if (profile && !result.serverAuthCode.isNullOrBlank()) {
      promise.resolve(mapOf("code" to result.serverAuthCode))
      return
    }
    val token = result.accessToken
    if (token.isNullOrBlank()) return consentRequired(promise)
    if (!profile) {
      if (READ_ONLY !in result.grantedScopes) consentRequired(promise) else promise.resolve(token)
      return
    }
    appContext.backgroundCoroutineScope.launch(Dispatchers.IO) {
      try {
        val connection = URL("https://www.googleapis.com/oauth2/v3/userinfo").openConnection() as HttpsURLConnection
        val claims = try {
          connection.instanceFollowRedirects = false
          connection.useCaches = false
          connection.connectTimeout = 15000
          connection.readTimeout = 15000
          connection.setRequestProperty("Authorization", "Bearer $token")
          if (connection.responseCode != 200) {
            consentRequired(promise)
            return@launch
          }
          JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
        } finally {
          connection.disconnect()
        }
        if (!claims.optBoolean("email_verified") || claims.optString("sub").isBlank() || claims.optString("email").isBlank()) {
          promise.reject("ERR_GOOGLE_PROFILE", "Verified Google email required.", null)
          return@launch
        }
        promise.resolve(mapOf(
          "subject" to claims.getString("sub"), "email" to claims.getString("email"),
          "first" to claims.optString("given_name"), "last" to claims.optString("family_name")
        ))
      } catch (_: Exception) {
        promise.reject("ERR_GOOGLE_NETWORK", "Google profile unavailable.", null)
      }
    }
  }

  private fun requestAccess(email: String?, interactive: Boolean, profile: Boolean, promise: Promise, clientId: String? = null) {
    val activity = appContext.currentActivity
    val context = appContext.reactContext
    if (context == null || (interactive && activity == null) || (!interactive && email == null)) {
      unavailable(promise)
      return
    }
    val request = AuthorizationRequest.builder()
      .setRequestedScopes(if (profile) listOf(
        Scope("openid"), Scope("https://www.googleapis.com/auth/userinfo.email"),
        Scope("https://www.googleapis.com/auth/userinfo.profile")
      ) else scopes)
      .setOptOutIncludingGrantedScopes(true)
    if (profile && clientId != null) request.requestOfflineAccess(clientId)
    if (profile) request.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT)
    if (email != null) request.setAccount(Account(email, "com.google"))
    Identity.getAuthorizationClient(context).authorize(request.build())
      .addOnSuccessListener { result ->
        val resolution = result.pendingIntent
        when {
          !result.hasResolution() -> finish(result, promise, profile)
          !interactive || resolution == null -> consentRequired(promise)
          pending != null || activity == null || activity.isFinishing -> unavailable(promise)
          else -> {
            pending = Pending(promise, profile)
            try {
              activity.startIntentSenderForResult(resolution.intentSender, REQUEST_CODE, null, 0, 0, 0)
            } catch (_: Exception) {
              pending = null
              unavailable(promise)
            }
          }
        }
      }
      .addOnFailureListener { unavailable(promise) }
  }

  override fun definition() = ModuleDefinition {
    Name("SpendiGmail")
    AsyncFunction("serverSignIn") { clientId: String, promise: Promise ->
      requestAccess(null, true, true, promise, clientId)
    }
    AsyncFunction("signIn") { promise: Promise ->
      requestAccess(null, true, true, promise)
    }
    AsyncFunction("authorize") { email: String?, interactive: Boolean, promise: Promise ->
      requestAccess(email, interactive, false, promise)
    }
    OnActivityResult { activity, result ->
      if (result.requestCode != REQUEST_CODE) return@OnActivityResult
      val (promise, profile) = pending ?: return@OnActivityResult
      pending = null
      val data = result.data
      if (result.resultCode != Activity.RESULT_OK || data == null) {
        consentRequired(promise)
      } else {
        try {
          finish(Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data), promise, profile)
        } catch (_: Exception) {
          consentRequired(promise)
        }
      }
    }
    OnDestroy {
      pending?.let { consentRequired(it.promise) }
      pending = null
    }
    AsyncFunction("clearToken") { token: String, promise: Promise ->
      Identity.getAuthorizationClient(requireNotNull(appContext.reactContext))
        .clearToken(ClearTokenRequest.builder().setToken(token).build())
        .addOnSuccessListener { promise.resolve() }
        .addOnFailureListener { unavailable(promise) }
    }
    AsyncFunction("revoke") { email: String, promise: Promise ->
      val request = RevokeAccessRequest.builder().setAccount(Account(email, "com.google"))
        .setScopes(scopes).build()
      Identity.getAuthorizationClient(requireNotNull(appContext.reactContext)).revokeAccess(request)
        .addOnSuccessListener { promise.resolve() }
        .addOnFailureListener { unavailable(promise) }
    }
  }
}
