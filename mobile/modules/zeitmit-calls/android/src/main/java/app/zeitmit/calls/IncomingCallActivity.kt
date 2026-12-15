package app.zeitmit.calls

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.TextUtils
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.lang.ref.WeakReference
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * The incoming video date screen, straight away: opened by the ring's full-screen intent (locked phone), by a tap on
 * its notification, or on top of other apps when that's allowed. Plain Android views without React Native, so Accept
 * and Decline show at once instead of after the app's splash screen. It looks like the app's own ring screens
 * (src/ui/InstantRequest.tsx, src/ui/IncomingRing.tsx), and the notification goes on ringing until it's answered.
 * Accept answers a free-now request right here, then opens the app in the call. Join (the other person is waiting in
 * the call) and "Test ringing" open the app, which takes it from there.
 */
class IncomingCallActivity : Activity() {
  companion object {
    /** Opened by the notification's Answer button: accept straight away. */
    private const val EXTRA_ANSWER = "zeitmit.call.answer"
    private const val NIGHT = 0xFF101012.toInt()
    private const val SUN = 0xFFFFE94D.toInt()
    private const val INK = 0xFF111111.toInt()
    private const val MINT = 0xFF2ED19A.toInt()
    private const val MINT_SOFT = 0x242ED19A
    private const val GREEN_DEEP = 0xFF12704E.toInt()
    private const val LILAC = 0xFFE6DEFF.toInt()
    private const val GRAY300 = 0xFFBDBDBD.toInt()
    private const val GRAY400 = 0xFF8A8A8A.toInt()
    private const val GRAY600 = 0xFF4A4A4A.toInt()
    private const val HAIRLINE = 0x1F111111
    private const val TRACK = 0x24FFFFFF
    private const val OUTLINE = 0xD9FFFFFF.toInt()
    /** A free-now request has 2 minutes: the countdown ring is full at that. */
    private const val REPLY_S = 120.0
    /** "This request has ended" stays this long. */
    private const val ENDED_MS = 2500L

    @Volatile private var current: WeakReference<IncomingCallActivity>? = null

    /** On screen now. (The app counts as open then, but it isn't: incoming video dates still ring here.) */
    @Volatile var inFront = false
      private set

    fun intent(ctx: Context, body: JSONObject, answer: Boolean = false): Intent =
      Intent(ctx, IncomingCallActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        .putExtra(IncomingCalls.EXTRA_CALL, body.toString())
        .putExtra(EXTRA_ANSWER, answer)

    /** Its ringing ended elsewhere (Decline in the notification, called off, shown in the app): the screen goes too. */
    fun close(bookingId: String) {
      val a = current?.get() ?: return
      a.runOnUiThread {
        if (a.bookingId == bookingId && !a.answering && !a.isFinishing) a.finishAndRemoveTask()
      }
    }
  }

  private val main = Handler(Looper.getMainLooper())
  private var body = JSONObject()
  private var bookingId = ""
  private var kind = ""
  private var from = 0L
  private var until = 0L
  /** Accept or Decline was tapped: the screen waits for that, Back included. */
  private var answering = false
  private var leftText = ""
  private var ring: RingView? = null
  private var clock: TextView? = null
  private var note: TextView? = null
  private var no: FrameLayout? = null
  private var yes: FrameLayout? = null
  private var back: Any? = null

  private val tick = object : Runnable {
    override fun run() {
      if (update()) main.postDelayed(this, 500)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    current = WeakReference(this)
    Lock.show(this)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      // Back hides the screen (the notification rings on), except while an answer is on its way.
      val cb = OnBackInvokedCallback { if (!answering) finishAndRemoveTask() }
      onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb)
      back = cb
    }
    // Recreated by the system: not answered again.
    if (!open(intent, answer = savedInstanceState == null)) finishAndRemoveTask()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (!answering) open(intent, answer = true)
  }

  @Deprecated("Back before Android 13, and where the app doesn't use the new back handling")
  @Suppress("DEPRECATION")
  override fun onBackPressed() {
    if (!answering) super.onBackPressed()
  }

  override fun onStart() {
    super.onStart()
    inFront = true
  }

  override fun onStop() {
    inFront = false
    super.onStop()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    if (!answering && until > 0) render()
  }

  override fun onDestroy() {
    main.removeCallbacksAndMessages(null)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      (back as? OnBackInvokedCallback)?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
    }
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  /** Shows the incoming video date in this intent. False when there's none, or its time is up. */
  private fun open(i: Intent, answer: Boolean): Boolean {
    val data = i.getStringExtra(IncomingCalls.EXTRA_CALL) ?: return false
    val b = try { JSONObject(data) } catch (e: Exception) { return false }
    val u = IncomingCalls.untilOf(b)
    if (u <= IncomingCalls.now()) return false
    body = b
    bookingId = b.optString("bookingId")
    kind = b.optString("kind")
    from = b.optLong("at", IncomingCalls.now())
    until = u
    render()
    main.removeCallbacks(tick)
    main.postDelayed(tick, 500)
    if (answer && i.getBooleanExtra(EXTRA_ANSWER, false)) accept()
    return true
  }

  private fun render() {
    val root = build()
    setContentView(root)
    ViewCompat.requestApplyInsets(root)
    update()
  }

  /** The countdown, twice a second. False once it's over: the screen goes, unless an answer is on its way. */
  private fun update(): Boolean {
    val leftS = until - System.currentTimeMillis() / 1000.0
    if (leftS <= 0) {
      if (!answering) finishAndRemoveTask()
      return false
    }
    val s = ceil(leftS).toLong()
    clock?.text = "${s / 60}:${(s % 60).toString().padStart(2, '0')}"
    clock?.contentDescription = leftText.replace("{n}", "$s")
    if (kind != "ring") {
      val total = if (kind == "instant") REPLY_S else max(1.0, (until - from).toDouble())
      ring?.share = min(1.0, leftS / total).toFloat()
    }
    return true
  }

  private fun accept() {
    if (answering) return
    answering = true
    IncomingCalls.stopRinging(this, bookingId)
    if (kind != "instant") {
      // Join the video date, or "Test ringing" answered: the app takes it from here.
      openApp("accept")
      return
    }
    busy(yes)
    note?.text = Texts.get(this, "screenConnecting")
    val app = applicationContext
    val id = bookingId
    Thread {
      val (code, _) = Http.call(app, "POST", "/companion/bookings/$id/accept", "{}")
      main.post { answered(code) }
    }.start()
  }

  private fun answered(code: Int) {
    when (code) {
      in 200..299 -> openApp("accepted")
      403, 404, 409 -> ended()
      // No connection, or signed out: the app tries again itself and says what's wrong.
      else -> openApp("accept")
    }
  }

  private fun decline() {
    if (answering) return
    answering = true
    IncomingCalls.decline(this, bookingId, kind)
    finishAndRemoveTask()
  }

  /** The app, for this video date (accepted here: straight into the call). */
  private fun openApp(action: String) {
    try {
      startActivity(IncomingCalls.launch(this, body, action))
    } catch (e: Exception) {
      Log.w(TAG, "Couldn't open the app", e)
    }
    finishAndRemoveTask()
  }

  /** Too late to accept, or taken back meanwhile: it says so, then the screen goes. */
  private fun ended() {
    JsEvents.emit("onAction", mapOf("type" to "callOff", "bookingId" to bookingId))
    main.removeCallbacks(tick)
    yes?.let {
      it.getChildAt(1).visibility = View.GONE
      it.getChildAt(0).visibility = View.VISIBLE
      it.alpha = 0.5f
    }
    note?.apply {
      text = Texts.get(this@IncomingCallActivity, "screenEnded")
      setTextColor(SUN)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
    }
    main.postDelayed({ finishAndRemoveTask() }, ENDED_MS)
  }

  /** Answering: both buttons wait, the one tapped shows it's working. */
  private fun busy(tapped: FrameLayout?) {
    for (b in listOf(no, yes)) {
      if (b == null) continue
      b.isEnabled = false
      b.isClickable = false
      if (b === tapped) {
        b.getChildAt(0).visibility = View.INVISIBLE
        b.getChildAt(1).visibility = View.VISIBLE
      } else {
        b.alpha = 0.5f
      }
    }
  }

  // ---------- The screen (like InstantRequest.tsx and IncomingRing.tsx) ----------

  private fun build(): View {
    val instant = kind == "instant"
    val joining = kind == "ring"
    val dm = resources.displayMetrics
    // Short phones: a smaller ring and clock, and the middle scrolls rather than running into the buttons.
    val short = dm.heightPixels / dm.density < 720
    val who = body.optString("who").ifEmpty { "ZeitMit" }
    leftText = tx("screenLeft")

    val root = column(Gravity.NO_GRAVITY)
    root.setBackgroundColor(NIGHT)
    ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      v.setPadding(px(20) + bars.left, bars.top + px(18), px(20) + bars.right, bars.bottom + px(18))
      WindowInsetsCompat.CONSUMED
    }

    // What it is, and for a free-now request how long there is to answer.
    val top = column(Gravity.CENTER_HORIZONTAL)
    val pill = row(Gravity.CENTER_VERTICAL)
    pill.background = shape(SUN, 999f)
    pill.setPadding(px(16), px(8), px(16), px(8))
    pill.addView(icon(if (joining) R.drawable.zeitmit_ic_video else R.drawable.zeitmit_ic_bell_ring, 16, INK))
    val what = when (kind) {
      "instant" -> tx("screenInstant")
      "test" -> tx("testTitle")
      else -> tx("screenRing")
    }
    pill.addView(label(what, 14f, INK, bold = true), lp(start = 8))
    top.addView(pill, lp())
    if (instant) top.addView(label(tx("screenAnswerIn"), 13f, GRAY300), lp(top = 6))
    root.addView(top, lp(MATCH_PARENT))

    val scroll = ScrollView(this)
    scroll.isFillViewport = true
    scroll.isVerticalScrollBarEnabled = false
    scroll.overScrollMode = View.OVER_SCROLL_NEVER
    val mid = column(Gravity.CENTER)
    mid.setPadding(0, px(10), 0, px(10))
    scroll.addView(mid, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
    root.addView(scroll, lp(MATCH_PARENT, 0, weight = 1f))
    val gap = if (short) 10 else 14

    val letter = initialOf(who)
    val r: RingView
    if (joining) {
      // The other person is waiting: a mint ring around a lilac circle.
      r = RingView(this, letter, LILAC, INK, px(95).toFloat(), px(6).toFloat(), px(84).toFloat(), sp(64f), track = false)
      mid.addView(r, lp(px(196), px(196)))
    } else {
      val rad = if (short) 54 else 74
      val hue = hueOf(who)
      r = RingView(this, letter, oklch(0.92, 0.04, hue), oklch(0.4, 0.08, hue), px(rad).toFloat(), px(6).toFloat(),
        px(rad - 8).toFloat(), sp(if (short) 40f else 52f), track = true)
      mid.addView(r, lp(px(2 * rad + 16), px(2 * rad + 16)))
    }
    r.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    ring = r

    clock = null
    if (!joining) {
      val c = label("", if (short) 34f else 40f, Color.WHITE, bold = true)
      c.fontFeatureSettings = "tnum"
      mid.addView(c, lp(top = gap))
      clock = c
    }

    // A long name takes two lines, its longest word sized to fit.
    val room = dm.widthPixels / dm.density - if (joining) 56 else 40
    val name = label(who, fitSize(who, room, if (joining) 32f else if (short) 26f else 30f, 18f), Color.WHITE, bold = true)
    name.gravity = Gravity.CENTER
    name.maxLines = 2
    name.ellipsize = TextUtils.TruncateAt.END
    mid.addView(name, lp(MATCH_PARENT, top = if (joining) 16 else gap))

    if (instant) {
      // Customers can only book with their ID checked by ZeitMit.
      val badge = row(Gravity.CENTER_VERTICAL)
      badge.background = shape(MINT_SOFT, 999f)
      badge.setPadding(px(10), px(4), px(10), px(4))
      badge.addView(icon(R.drawable.zeitmit_ic_badge_check, 15, MINT))
      badge.addView(label(tx("screenVerified"), 13f, MINT, bold = true), lp(start = 5))
      mid.addView(badge, lp(top = 6))

      val card = column(Gravity.NO_GRAVITY)
      card.background = shape(Color.WHITE, 22f)
      card.setPadding(px(16), px(16), px(16), px(16))
      val length = row(Gravity.CENTER_VERTICAL)
      length.addView(icon(R.drawable.zeitmit_ic_video, 18, INK))
      length.addView(label(tx("screenLength", "length" to Texts.length(this, body.optInt("minutes", 30))), 15f, INK, bold = true), lp(start = 10))
      card.addView(length, lp(MATCH_PARENT))
      val starts = row(Gravity.CENTER_VERTICAL)
      starts.addView(icon(R.drawable.zeitmit_ic_clock, 18, INK))
      starts.addView(label(tx("screenStarts"), 15f, INK), lp(start = 10))
      card.addView(starts, lp(MATCH_PARENT, top = 8))
      card.addView(View(this).apply { setBackgroundColor(HAIRLINE) }, lp(MATCH_PARENT, px(1), top = 12))
      val pay = row(Gravity.BOTTOM)
      val earn = column(Gravity.NO_GRAVITY)
      earn.addView(label(tx("screenEarn"), 13f, GRAY600), lp())
      earn.addView(label(Texts.money(this, body.optLong("earn", 0L)), 34f, GREEN_DEEP, bold = true), lp())
      pay.addView(earn, lp())
      val held = label(tx("screenHeld"), 12f, GRAY600)
      held.gravity = Gravity.END
      pay.addView(held, lp(0, weight = 1f, start = 12))
      card.addView(pay, lp(MATCH_PARENT, top = 12))
      mid.addView(card, lp(MATCH_PARENT, top = gap))
    } else {
      val line = if (joining) tx(if (body.optString("why") == "ping") "screenPinging" else "screenWaiting") else tx("testBody")
      val sub = label(line, 16f, GRAY300)
      sub.gravity = Gravity.CENTER
      sub.setLineSpacing(0f, 1.2f)
      mid.addView(sub, lp(MATCH_PARENT, top = 6))
    }

    val buttons = row(Gravity.CENTER_VERTICAL)
    val n = button(tx(if (joining) "notNow" else "decline"), R.drawable.zeitmit_ic_x, filled = false) { decline() }
    val y = button(tx(if (joining) "join" else "accept"), if (joining) R.drawable.zeitmit_ic_video else R.drawable.zeitmit_ic_check, filled = true) { accept() }
    buttons.addView(n, lp(0, px(62), weight = 1f))
    buttons.addView(y, lp(0, px(62), weight = 1f, start = 12))
    root.addView(buttons, lp(MATCH_PARENT, top = 8))
    no = n
    yes = y

    val foot = label(tx("screenRings"), 12f, GRAY400)
    foot.gravity = Gravity.CENTER
    foot.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    root.addView(foot, lp(MATCH_PARENT, top = 12))
    note = foot
    return root
  }

  private fun button(text: String, iconRes: Int, filled: Boolean, tap: () -> Unit): FrameLayout {
    val fg = if (filled) INK else Color.WHITE
    val box = FrameLayout(this)
    val face = if (filled) shape(MINT, 16f) else shape(Color.TRANSPARENT, 16f, 2, OUTLINE)
    box.background = RippleDrawable(ColorStateList.valueOf(if (filled) 0x29000000 else 0x33FFFFFF), face, shape(Color.WHITE, 16f))
    box.contentDescription = text
    box.isFocusable = true
    box.setOnClickListener { tap() }
    val content = row(Gravity.CENTER)
    content.setPadding(px(8), 0, px(8), 0)
    content.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    content.addView(icon(iconRes, 20, fg))
    val t = label(text, 17f, fg, bold = true)
    // A button of fixed height: very large text settings are capped, so the word still fits.
    t.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 17f * min(resources.configuration.fontScale, 1.3f))
    t.maxLines = 1
    t.ellipsize = TextUtils.TruncateAt.END
    content.addView(t, lp(start = 8))
    box.addView(content, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    val spin = ProgressBar(this)
    spin.isIndeterminate = true
    spin.indeterminateTintList = ColorStateList.valueOf(fg)
    spin.visibility = View.GONE
    box.addView(spin, FrameLayout.LayoutParams(px(26), px(26), Gravity.CENTER))
    return box
  }

  private fun tx(key: String, vararg args: Pair<String, String>) = Texts.get(this, key, *args)

  private fun px(dp: Number): Int = (dp.toFloat() * resources.displayMetrics.density).roundToInt()

  private fun sp(v: Float): Float = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, v, resources.displayMetrics)

  /** Sizes in px (or MATCH_PARENT / WRAP_CONTENT), margins in dp. */
  private fun lp(w: Int = WRAP_CONTENT, h: Int = WRAP_CONTENT, weight: Float = 0f, start: Int = 0, top: Int = 0) =
    LinearLayout.LayoutParams(w, h, weight).apply { setMargins(px(start), px(top), 0, 0) }

  private fun column(g: Int) = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    gravity = g
  }

  private fun row(g: Int) = LinearLayout(this).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = g
  }

  private fun label(s: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
    text = s
    setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
    setTextColor(color)
    typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
  }

  private fun icon(res: Int, size: Int, color: Int) = ImageView(this).apply {
    setImageResource(res)
    imageTintList = ColorStateList.valueOf(color)
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    layoutParams = LinearLayout.LayoutParams(px(size), px(size))
  }

  private fun shape(color: Int, radius: Float, stroke: Int = 0, strokeColor: Int = 0) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = px(radius).toFloat()
    if (stroke > 0) setStroke(px(stroke), strokeColor)
  }

  private fun initialOf(s: String): String {
    val t = s.trim()
    if (t.isEmpty()) return "?"
    return t.substring(0, t.offsetByCodePoints(0, 1)).uppercase()
  }

  /** Like the app's fitSize(): the longest word fits the room (dp), between lo and hi. */
  private fun fitSize(s: String, room: Float, hi: Float, lo: Float): Float {
    val longest = s.trim().split(Regex("\\s+")).maxOf { it.length }.coerceAtLeast(1)
    return max(lo, min(hi, floor(room / (longest * 0.58f))))
  }

  /** Like the app's hueOf(): a colour for a name. */
  private fun hueOf(s: String): Int = s.fold(7) { a, ch -> (a * 31 + ch.code) % 360 }

  /** Like the app's oklch() (src/lib/oklch.ts), as an sRGB colour. */
  private fun oklch(l: Double, c: Double, h: Int): Int {
    val hr = Math.toRadians(h.toDouble())
    val a = c * cos(hr)
    val b = c * sin(hr)
    val l3 = (l + 0.3963377774 * a + 0.2158037573 * b).pow(3)
    val m3 = (l - 0.1055613458 * a - 0.0638541728 * b).pow(3)
    val s3 = (l - 0.0894841775 * a - 1.291485548 * b).pow(3)
    val lin = doubleArrayOf(
      4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
      -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
      -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
    )
    val rgb = lin.map { v ->
      val x = if (v <= 0.0031308) 12.92 * v else 1.055 * max(v, 0.0).pow(1 / 2.4) - 0.055
      (min(1.0, max(0.0, x)) * 255).roundToInt()
    }
    return Color.rgb(rgb[0], rgb[1], rgb[2])
  }

  /** The caller's initial in a tinted circle, with the countdown ring around it (full and still while joining). */
  private class RingView(
    ctx: Context, private val letter: String, bg: Int, fg: Int,
    private val radius: Float, stroke: Float, private val inner: Float, letterPx: Float, private val track: Boolean,
  ) : View(ctx) {
    var share = 1f
      set(v) {
        if (field != v) {
          field = v
          invalidate()
        }
      }
    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = stroke
      color = TRACK
    }
    private val arcPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = stroke
      color = MINT
      strokeCap = Paint.Cap.ROUND
    }
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = bg }
    private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = fg
      textSize = letterPx
      typeface = Typeface.DEFAULT_BOLD
      textAlign = Paint.Align.CENTER
    }
    private val oval = RectF()

    override fun onDraw(c: Canvas) {
      val cx = width / 2f
      val cy = height / 2f
      if (track) c.drawCircle(cx, cy, radius, trackPaint)
      if (share >= 1f) {
        c.drawCircle(cx, cy, radius, arcPaint)
      } else if (share > 0f) {
        oval.set(cx - radius, cy - radius, cx + radius, cy + radius)
        c.drawArc(oval, -90f, 360f * share, false, arcPaint)
      }
      c.drawCircle(cx, cy, inner, fill)
      c.drawText(letter, cx, cy - (text.descent() + text.ascent()) / 2f, text)
    }
  }
}
