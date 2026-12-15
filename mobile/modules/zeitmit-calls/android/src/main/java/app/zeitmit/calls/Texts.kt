package app.zeitmit.calls

import android.content.Context
import java.util.Locale

/** Notification texts in the app's language (the app sends them, see setTexts), with English until it has. */
internal object Texts {
  private val DEFAULTS = mapOf(
    "instantTitle" to "Video date request from {who}",
    "instantBody" to "{length} · You earn {earn} · Answer within 2 minutes",
    "ringJoinTitle" to "{who} is waiting in your video date",
    "ringPingTitle" to "{who} is pinging you",
    "ringBody" to "Join your video date now",
    "testTitle" to "Test call from ZeitMit",
    "testBody" to "This is how video date requests ring.",
    // The incoming video date screen (IncomingCallActivity), like the app's own.
    "screenInstant" to "New video date request",
    "screenAnswerIn" to "Answer within 2 minutes",
    "screenVerified" to "ID verified",
    "screenLength" to "Video date · {length}",
    "screenStarts" to "Starts as soon as you accept",
    "screenEarn" to "You earn",
    "screenHeld" to "Already paid and held by ZeitMit",
    "screenRings" to "Rings with sound and vibration until you answer",
    "screenRing" to "Video date",
    "screenWaiting" to "is waiting in your video date",
    "screenPinging" to "is pinging you from your video date",
    "screenConnecting" to "Connecting…",
    "screenEnded" to "This request has ended.",
    "screenLeft" to "{n} seconds left",
    "accept" to "Accept",
    "decline" to "Decline",
    "join" to "Join now",
    "notNow" to "Not now",
    "channelIncoming" to "Incoming video dates",
    "channelOngoing" to "Video date in progress",
    "ongoingTitle" to "Video date with {who}",
    "ongoingBody" to "Tap to go back to the call",
    "hangUp" to "Hang up",
    "min" to "{n} min",
    "hour" to "1 hour",
    "hours" to "{n} hours",
    "halfHours" to "{n}½ hours",
    "hm" to "{h} h {m} min",
  )

  fun get(ctx: Context, key: String, vararg args: Pair<String, String>): String {
    val stored = Store.texts(ctx).optString(key, "")
    var s = if (stored.isNotEmpty()) stored else DEFAULTS[key] ?: key
    for ((k, v) in args) s = s.replace("{$k}", v)
    return s
  }

  /** "45 min", "1 hour", "1½ hours", "1 h 15 min" (like the app's lengthLabel). */
  fun length(ctx: Context, minutes: Int): String {
    val h = minutes / 60
    val m = minutes % 60
    return when {
      h == 0 -> get(ctx, "min", "n" to "$m")
      m == 0 -> if (h == 1) get(ctx, "hour") else get(ctx, "hours", "n" to "$h")
      m == 30 -> get(ctx, "halfHours", "n" to "$h")
      else -> get(ctx, "hm", "h" to "$h", "m" to "$m")
    }
  }

  /** "€25" or "€25.50", in German "25 €" or "25,50 €", like the app (it sends its language with the texts). */
  fun money(ctx: Context, cents: Long): String {
    val n = if (cents % 100 == 0L) "${cents / 100}" else String.format(Locale.US, "%.2f", cents / 100.0)
    return if (Store.texts(ctx).optString("lang") == "de") n.replace('.', ',') + "\u00a0€" else "€$n"
  }
}
