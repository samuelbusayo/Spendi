package com.spendi.capture

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.WindowManager
import android.view.accessibility.AccessibilityManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import androidx.core.content.res.ResourcesCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

/**
 * One card drawn over the Home Screen with "Display over other apps".
 * What to show and when is decided in src/notify/overlay.ts. Taps are saved to preferences,
 * because the JavaScript side is usually asleep by the time the user answers.
 */
@SuppressLint("StaticFieldLeak") // Holds the application context only.
internal object OverlayCard {
  private const val STORE = "spendi_overlay"
  private const val VISIBLE_MS = 45_000
  private val main = Handler(Looper.getMainLooper())
  private var view: View? = null
  private var waiting: JSONObject? = null
  private var receiver: BroadcastReceiver? = null
  private val timeout = Runnable { remove() }

  fun access(context: Context): String = when {
    // Android refuses this permission on low-memory phones from Android 10.
    Build.VERSION.SDK_INT >= 29 &&
      (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).isLowRamDevice -> "unsupported"
    Settings.canDrawOverlays(context) -> "granted"
    else -> "denied"
  }

  fun requestAccess(context: Context) {
    val own = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try { context.startActivity(own) }
    catch (_: Exception) {
      context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }

  /** Main thread only, like everything below that touches the window. */
  fun show(context: Context, card: JSONObject): String {
    if (access(context) != "granted" || System.currentTimeMillis() >= card.getLong("before")) return "skipped"
    if (!unlocked(context)) { waitForUnlock(context, card); return "queued" }
    if (busy(context)) return "skipped"
    return if (attach(context, card)) "shown" else "skipped"
  }

  fun example(context: Context, card: JSONObject) {
    context.startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    main.postDelayed({ if (access(context) == "granted") attach(context, card) }, 900)
  }

  fun hide(context: Context) {
    stopWaiting(context)
    remove()
  }

  fun takeEvents(context: Context): String = synchronized(this) {
    val store = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
    val events = store.getString("events", "[]") ?: "[]"
    store.edit().remove("events").commit()
    events
  }

  private fun record(context: Context, card: JSONObject, type: String) = synchronized(this) {
    val store = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
    val events = try { JSONArray(store.getString("events", "[]")) } catch (_: Exception) { JSONArray() }
    val event = JSONObject().put("type", type).put("at", System.currentTimeMillis())
    for (key in arrayOf("key", "until", "profileId", "target", "transactionId")) if (card.has(key)) event.put(key, card.get(key))
    store.edit().putString("events", events.put(event).toString()).commit()
    Unit
  }

  private fun unlocked(context: Context) =
    (context.getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive &&
      !(context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked

  /** Never interrupt a call, Do Not Disturb, or a full-screen video or game. */
  private fun busy(context: Context): Boolean {
    val quiet = (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).currentInterruptionFilter
    return quiet > NotificationManager.INTERRUPTION_FILTER_ALL ||
      (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).mode != AudioManager.MODE_NORMAL ||
      context.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
  }

  /** Unlocking usually lands on the Home Screen, so a card that arrives while the phone is asleep waits for it. */
  private fun waitForUnlock(context: Context, card: JSONObject) {
    waiting = card
    if (receiver != null) return
    receiver = object : BroadcastReceiver() {
      override fun onReceive(c: Context?, intent: Intent?) {
        val next = waiting
        stopWaiting(context)
        if (next != null) main.postDelayed({ if (!foreground()) show(context, next) }, 800)
      }
    }
    context.registerReceiver(receiver, IntentFilter(Intent.ACTION_USER_PRESENT))
  }

  private fun stopWaiting(context: Context) {
    receiver?.let { try { context.unregisterReceiver(it) } catch (_: Exception) {} }
    receiver = null
    waiting = null
  }

  fun foreground(): Boolean {
    val state = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(state)
    return state.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }

  private fun remove() {
    main.removeCallbacks(timeout)
    val old = view ?: return
    view = null
    try { (old.context.getSystemService(Context.WINDOW_SERVICE) as WindowManager).removeViewImmediate(old) } catch (_: Exception) {}
  }

  private fun attach(context: Context, card: JSONObject): Boolean {
    remove()
    val themed = ContextThemeWrapper(context, android.R.style.Theme_Material_Light_NoActionBar)
    val root = LayoutInflater.from(themed).inflate(R.layout.spendi_overlay, FrameLayout(themed), false)
    val dp = context.resources.displayMetrics.density
    bind(context, root, card, dp)

    val params = WindowManager.LayoutParams(
      minOf(context.resources.displayMetrics.widthPixels, (484 * dp).toInt()), ViewGroup.LayoutParams.WRAP_CONTENT,
      if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
      else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
      PixelFormat.TRANSLUCENT,
    ).apply {
      gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
      y = (104 * dp).toInt() // Leaves the Home Screen dock reachable.
      title = "Spendi"
    }
    try { (context.getSystemService(Context.WINDOW_SERVICE) as WindowManager).addView(root, params) }
    catch (_: Exception) { return false } // Access can be withdrawn between the check and here.
    view = root
    record(context, card, "shown")

    val body = root.findViewById<View>(R.id.overlay_card)
    if (Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled()) {
      body.alpha = 0f
      body.translationY = 40 * dp
      body.animate().alpha(1f).translationY(0f).setDuration(260).start()
    }
    val access = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
    if (!access.isTouchExplorationEnabled) {
      val time = if (Build.VERSION.SDK_INT >= 29) access.getRecommendedTimeoutMillis(VISIBLE_MS,
        AccessibilityManager.FLAG_CONTENT_CONTROLS or AccessibilityManager.FLAG_CONTENT_TEXT) else VISIBLE_MS
      main.postDelayed(timeout, time.toLong())
    }
    return true
  }

  private fun bind(context: Context, root: View, card: JSONObject, dp: Float) {
    val font = context.resources.getIdentifier("xml_manrope", "font", context.packageName)
      .takeIf { it != 0 }?.let { try { ResourcesCompat.getFont(context, it) } catch (_: Exception) { null } }
    fun text(id: Int, value: String, weight: Int) = root.findViewById<TextView>(id).apply {
      text = value
      typeface = when {
        font == null -> typeface
        Build.VERSION.SDK_INT >= 28 -> android.graphics.Typeface.create(font, weight, false)
        else -> font
      }
    }
    val alert = card.optString("tone") == "alert"
    val warning = card.optString("tone") == "warning"
    val accent = Color.parseColor(if (alert) "#FFA9A9" else if (warning) "#FFD18B" else "#E6FF55")

    text(R.id.overlay_label, card.getString("label"), 800).setTextColor(accent)
    text(R.id.overlay_title, card.getString("title"), 700)
    text(R.id.overlay_body, card.getString("body"), 500)
    text(R.id.overlay_action, card.getString("action"), 700)
    text(R.id.overlay_later, "Later", 700)

    val surface = root.findViewById<View>(R.id.overlay_card)
    surface.background = GradientDrawable().apply { setColor(Color.parseColor("#0C231A")); cornerRadius = 28 * dp }
    surface.clipToOutline = true
    if (Build.VERSION.SDK_INT >= 28) root.accessibilityPaneTitle = "Spendi: ${card.getString("title")}"
    root.findViewById<View>(R.id.overlay_scene).background = Landscape()
    root.findViewById<ImageView>(R.id.overlay_icon).setImageResource(when (card.optString("icon")) {
      "budget" -> R.drawable.spendi_overlay_budget
      "daily" -> R.drawable.spendi_overlay_daily
      "plan" -> R.drawable.spendi_overlay_plan
      else -> R.drawable.spendi_overlay_review
    })
    root.findViewById<View>(R.id.overlay_progress).apply {
      visibility = if (card.has("progress")) View.VISIBLE else View.GONE
      if (card.has("progress")) background = Meter(card.getInt("progress"), accent)
    }

    root.findViewById<View>(R.id.overlay_action).setOnClickListener { open(context, card) }
    root.findViewById<View>(R.id.overlay_later).setOnClickListener { record(context, card, "later"); remove() }
    root.findViewById<View>(R.id.overlay_close).setOnClickListener { record(context, card, "dismiss"); remove() }
    (root as SwipeFrame).onSwipe = { record(context, card, "later"); remove() }
  }

  private fun open(context: Context, card: JSONObject) {
    record(context, card, "open")
    // Start first: a visible overlay is what lets Android open the app from here.
    try {
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
        context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    } catch (_: Exception) {}
    main.post { remove() }
  }

  /** Budget progress, 0–100. */
  private class Meter(private val percent: Int, private val color: Int) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    override fun draw(canvas: Canvas) {
      val h = bounds.height().toFloat()
      paint.color = Color.parseColor("#24453A")
      canvas.drawRoundRect(0f, 0f, bounds.width().toFloat(), h, h / 2, h / 2, paint)
      paint.color = color
      canvas.drawRoundRect(0f, 0f, maxOf(h, bounds.width() * percent / 100f), h, h / 2, h / 2, paint)
    }
    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(filter: ColorFilter?) {}
    @Deprecated("Deprecated in Java") override fun getOpacity() = PixelFormat.TRANSLUCENT
  }

  /** The in-app card's hills, trees and lime sun, on a 142 × 64 grid. */
  private class Landscape : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    override fun draw(canvas: Canvas) {
      canvas.save()
      canvas.scale(bounds.width() / 142f, bounds.height() / 64f)
      fill(canvas, "#E6FF55") { addCircle(61f, 28f, 17f, Path.Direction.CW) }
      fill(canvas, "#24453A") { moveTo(0f, 54f); quadTo(40f, 15f, 93f, 37f); lineTo(142f, 22f); lineTo(142f, 54f); close() }
      fill(canvas, "#173427") { moveTo(0f, 54f); quadTo(40f, 55f, 77f, 38f); quadTo(112f, 22f, 142f, 42f); lineTo(142f, 54f); close() }
      fill(canvas, "#B8DCC4") { moveTo(78f, 40f); lineTo(84f, 21f); lineTo(90f, 40f); close(); moveTo(89f, 40f); lineTo(93f, 28f); lineTo(97f, 40f); close() }
      canvas.restore()
    }
    private inline fun fill(canvas: Canvas, color: String, shape: Path.() -> Unit) {
      paint.color = Color.parseColor(color)
      canvas.drawPath(Path().apply(shape), paint)
    }
    override fun setAlpha(alpha: Int) {}
    override fun setColorFilter(filter: ColorFilter?) {}
    @Deprecated("Deprecated in Java") override fun getOpacity() = PixelFormat.TRANSLUCENT
  }
}

/** Lets the card be swiped sideways to put it off. The Later button does the same. */
internal class SwipeFrame(context: Context, attrs: android.util.AttributeSet?) : FrameLayout(context, attrs) {
  var onSwipe: (() -> Unit)? = null
  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private var startX = 0f
  private var startY = 0f

  override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_DOWN) { startX = event.rawX; startY = event.rawY }
    val dx = abs(event.rawX - startX)
    return event.actionMasked == MotionEvent.ACTION_MOVE && dx > slop && dx > abs(event.rawY - startY)
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    val card = getChildAt(0)
    val dx = event.rawX - startX
    when (event.actionMasked) {
      MotionEvent.ACTION_MOVE -> { card.translationX = dx; card.alpha = 1f - minOf(.7f, abs(dx) / width) }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
        if (event.actionMasked == MotionEvent.ACTION_UP && abs(dx) > width / 3f) onSwipe?.invoke()
        else card.animate().translationX(0f).alpha(1f).setDuration(160).start()
    }
    return true
  }
}

class SpendiOverlayModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private val context: Context? get() = appContext.reactContext?.applicationContext

  override fun definition() = ModuleDefinition {
    Name("SpendiOverlay")

    Function("access") { context?.let(OverlayCard::access) ?: "unsupported" }
    Function("takeEvents") { context?.let(OverlayCard::takeEvents) ?: "[]" }

    AsyncFunction("requestAccess") { promise: Promise ->
      onMain(promise) { OverlayCard.requestAccess(it); null }
    }
    AsyncFunction("hide") { promise: Promise ->
      onMain(promise) { OverlayCard.hide(it); null }
    }
    AsyncFunction("show") { json: String, promise: Promise ->
      onMain(promise) {
        val card = JSONObject(json)
        when {
          card.optBoolean("goHome") -> { OverlayCard.example(it, card); "shown" }
          OverlayCard.foreground() -> "skipped" // The in-app card covers this.
          else -> OverlayCard.show(it, card)
        }
      }
    }
  }

  private fun onMain(promise: Promise, work: (Context) -> Any?) {
    val target = context ?: return promise.reject("ERR_OVERLAY", "Spendi is not ready.", null)
    main.post {
      try { promise.resolve(work(target)) }
      catch (error: Exception) { promise.reject("ERR_OVERLAY", "Could not show the Home Screen card.", error) }
    }
  }
}
