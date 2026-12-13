package com.spendi.capture

import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.api.client.googleapis.auth.oauth2.GoogleIdTokenVerifier
import com.google.api.client.http.javanet.NetHttpTransport
import com.google.api.client.json.gson.GsonFactory
import java.util.UUID
import expo.modules.kotlin.functions.Coroutine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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
  private var pending: Promise? = null

  private fun consentRequired(promise: Promise) =
    promise.reject("ERR_GMAIL_CONSENT", "Gmail consent is required.", null)

  private fun unavailable(promise: Promise) =
    promise.reject("ERR_GMAIL_AUTH", "Google authorization unavailable.", null)

  private fun finish(result: AuthorizationResult, promise: Promise) {
    val token = result.accessToken
    if (token.isNullOrBlank() || READ_ONLY !in result.grantedScopes) consentRequired(promise)
    else promise.resolve(token)
  }

  override fun definition() = ModuleDefinition {
    Name("SpendiGmail")

    // Local profile only. Never pass the credential or ID token across the JS bridge.
    AsyncFunction("signIn") Coroutine { clientId: String ->
      val activity = requireNotNull(appContext.currentActivity)
      val nonce = UUID.randomUUID().toString()
      val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
      val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
      val result = CredentialManager.create(activity).getCredential(activity, request)
      require(result.credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
      val credential = GoogleIdTokenCredential.createFrom(result.credential.data)
      withContext(Dispatchers.IO) {
        val verifier = GoogleIdTokenVerifier.Builder(NetHttpTransport(), GsonFactory.getDefaultInstance())
          .setAudience(listOf(clientId)).build()
        val claims = requireNotNull(verifier.verify(credential.idToken)).payload
        require(claims.emailVerified == true && claims["nonce"] == nonce)
        mapOf(
          "subject" to requireNotNull(claims.subject),
          "email" to requireNotNull(claims.email),
          "first" to (claims["given_name"] as? String ?: credential.givenName.orEmpty()),
          "last" to (claims["family_name"] as? String ?: credential.familyName.orEmpty())
        )
      }
    }

    AsyncFunction("authorize") { email: String?, interactive: Boolean, promise: Promise ->
      val activity = appContext.currentActivity
      val context = appContext.reactContext
      if (context == null || (interactive && activity == null) || (!interactive && email == null)) {
        unavailable(promise)
        return@AsyncFunction
      }
      val request = AuthorizationRequest.builder()
        .setRequestedScopes(scopes)
        .setOptOutIncludingGrantedScopes(true)
      if (email != null) request.setAccount(Account(email, "com.google"))
      Identity.getAuthorizationClient(context).authorize(request.build())
        .addOnSuccessListener { result ->
          val resolution = result.pendingIntent
          when {
            !result.hasResolution() -> finish(result, promise)
            !interactive || resolution == null -> consentRequired(promise)
            pending != null || activity == null || activity.isFinishing -> unavailable(promise)
            else -> {
              pending = promise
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
    OnActivityResult { activity, result ->
      if (result.requestCode != REQUEST_CODE) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      val data = result.data
      if (result.resultCode != Activity.RESULT_OK || data == null) {
        consentRequired(promise)
      } else {
        try {
          finish(Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data), promise)
        } catch (_: Exception) {
          consentRequired(promise)
        }
      }
    }
    OnDestroy {
      pending?.let { consentRequired(it) }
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
