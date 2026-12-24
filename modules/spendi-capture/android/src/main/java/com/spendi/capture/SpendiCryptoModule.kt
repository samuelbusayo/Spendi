package com.spendi.capture

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * PBKDF2-HMAC-SHA256 for PINs, passwords and recovery codes.
 *
 * The JavaScript version takes about 15 s for 60,000 rounds on budget phones and blocks the UI.
 * This runs the same algorithm natively on a background thread. Bytes cross the bridge as hex so
 * the result is identical to @noble/hashes, which the JavaScript side checks before relying on it.
 */
class SpendiCryptoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SpendiCrypto")
    AsyncFunction("pbkdf2Sha256") { passwordHex: String, saltHex: String, iterations: Int, length: Int ->
      require(iterations in 1..10_000_000) { "Invalid iteration count" }
      require(length in 1..64) { "Invalid key length" }
      toHex(pbkdf2Sha256(fromHex(passwordHex), fromHex(saltHex), iterations, length))
    }
  }
}

internal fun pbkdf2Sha256(password: ByteArray, salt: ByteArray, iterations: Int, length: Int): ByteArray {
  // SecretKeySpec rejects empty keys; the JavaScript side never sends an empty password here.
  require(password.isNotEmpty()) { "Empty password" }
  val mac = Mac.getInstance("HmacSHA256")
  mac.init(SecretKeySpec(password, "HmacSHA256"))
  val out = ByteArray(length)
  var block = 1
  var filled = 0
  while (filled < length) {
    mac.update(salt)
    mac.update(byteArrayOf((block ushr 24).toByte(), (block ushr 16).toByte(), (block ushr 8).toByte(), block.toByte()))
    var u = mac.doFinal()
    val t = u.copyOf()
    for (round in 1 until iterations) {
      u = mac.doFinal(u)
      for (i in t.indices) t[i] = (t[i].toInt() xor u[i].toInt()).toByte()
    }
    val n = minOf(t.size, length - filled)
    System.arraycopy(t, 0, out, filled, n)
    filled += n
    block++
  }
  return out
}

private fun fromHex(hex: String): ByteArray {
  require(hex.length % 2 == 0 && hex.all { it in '0'..'9' || it in 'a'..'f' }) { "Invalid hex" }
  return ByteArray(hex.length / 2) { ((Character.digit(hex[it * 2], 16) shl 4) or Character.digit(hex[it * 2 + 1], 16)).toByte() }
}

private fun toHex(bytes: ByteArray): String {
  val digits = "0123456789abcdef"
  val out = StringBuilder(bytes.size * 2)
  for (b in bytes) out.append(digits[(b.toInt() shr 4) and 15]).append(digits[b.toInt() and 15])
  return out.toString()
}
