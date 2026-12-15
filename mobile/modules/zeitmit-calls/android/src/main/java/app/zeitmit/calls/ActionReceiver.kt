package app.zeitmit.calls

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Buttons on the notifications (Decline / Not now, Hang up), and the Free now check-in alarm. */
class ActionReceiver : BroadcastReceiver() {
  companion object {
    const val DECLINE = "app.zeitmit.calls.DECLINE"
    const val HANG_UP = "app.zeitmit.calls.HANG_UP"
    const val CHECK_IN = "app.zeitmit.calls.CHECK_IN"
  }

  override fun onReceive(ctx: Context, intent: Intent) {
    when (intent.action) {
      DECLINE -> {
        val id = intent.getStringExtra("bookingId") ?: return
        val pending = goAsync()
        IncomingCalls.decline(ctx, id, intent.getStringExtra("kind") ?: "") { pending.finish() }
      }
      HANG_UP -> {
        JsEvents.emit("onAction", mapOf("type" to "hangUp", "bookingId" to (intent.getStringExtra("bookingId") ?: "")))
        CallService.stop(ctx)
      }
      CHECK_IN -> {
        val pending = goAsync()
        FreeNow.checkIn(ctx) { pending.finish() }
      }
    }
  }
}
