package dev.kyu.karasu

// Hand-written (restore from git after a wiped re-init): the buttons outside the app; step.rs decides what is written.

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.util.Log
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/** The language Rust composed the texts beside it in; a document from before it was named follows the phone. */
fun karasuLocale(o: JSONObject): Locale = o.optString("lang").takeIf { it.isNotEmpty() }?.let(Locale::forLanguageTag) ?: Locale.getDefault()

/** Asks Rust to write, take back or send a step, and keeps the widgets in step with the answer. */
object StepWork {
  const val MARK = "mark"
  const val UNDO = "undo"
  const val LATER = "later"
  const val TICK = "tick"
  private const val TAG = "KarasuStep"

  /** The titles with a press under way, whose buttons show that and take no second one. */
  val busy: MutableSet<Long> = ConcurrentHashMap.newKeySet()

  fun ask(context: Context, request: JSONObject): JSONObject? = try {
    KarasuNative.step(context.applicationContext, request.toString()).takeIf { it.isNotEmpty() }?.let { JSONObject(it) }
  } catch (t: Throwable) {
    Log.w(TAG, "step failed", t)
    null
  }

  /** A button's intent; the address keeps two titles' intents apart, since extras do not count for that. */
  fun intent(context: Context, op: String, user: Long, type: String, id: Long, unit: Long, notice: String? = null): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      0,
      Intent(op, Uri.parse("karasu-step://$op/$user/$type/$id/$unit/${if (notice == null) "widget" else "notice"}"))
        .setClass(context, StepReceiver::class.java)
        .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        .putExtra(EXTRA_USER, user)
        .putExtra(EXTRA_TYPE, type)
        .putExtra(EXTRA_ID, id)
        .putExtra(EXTRA_UNIT, unit)
        .putExtra(EXTRA_NOTICE, notice),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  /** Redraws once Undo has had its moment; the alarm is for a process that ends before the handler runs. */
  fun tickLater(context: Context) {
    val app = context.applicationContext
    Handler(Looper.getMainLooper()).postDelayed({ WidgetRefresher.redraw(app) }, SHOWN_MS)
    try {
      val alarms = app.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      alarms.set(AlarmManager.RTC, System.currentTimeMillis() + SHOWN_MS, intent(app, TICK, 0, "-", 0, 0))
    } catch (t: Throwable) {
      Log.w(TAG, "tick failed", t)
    }
  }

  /** Sends a waiting step as soon as there is a network, so it does not wait for the app to be opened. */
  fun sendWhenOnline(context: Context) {
    try {
      val job = JobInfo.Builder(FLUSH_JOB, ComponentName(context, FlushJobService::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setPersisted(true)
        .build()
      (context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).schedule(job)
    } catch (t: Throwable) {
      Log.w(TAG, "cannot schedule the flush", t)
    }
  }

  fun say(context: Context, text: String) {
    if (text.isEmpty()) return
    val app = context.applicationContext
    Handler(Looper.getMainLooper()).post { Toast.makeText(app, text, Toast.LENGTH_LONG).show() }
  }

  /** The account the button was drawn for, which Rust compares with the one signed in at the press. */
  const val EXTRA_USER = "user"
  const val EXTRA_TYPE = "type"
  const val EXTRA_ID = "id"
  const val EXTRA_UNIT = "unit"
  const val EXTRA_NOTICE = "notice"
  const val SHOWN_MS = 15_200L
  private const val FLUSH_JOB = 46233
}

/** Every button outside the app ends here. */
class StepReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val op = intent.action ?: return
    if (op == StepWork.TICK) {
      WidgetRefresher.redraw(context)
      return
    }
    val user = intent.getLongExtra(StepWork.EXTRA_USER, 0)
    val type = intent.getStringExtra(StepWork.EXTRA_TYPE) ?: "ANIME"
    val id = intent.getLongExtra(StepWork.EXTRA_ID, 0)
    val unit = intent.getLongExtra(StepWork.EXTRA_UNIT, 0)
    val notice = intent.getStringExtra(StepWork.EXTRA_NOTICE)
    if (op == StepWork.LATER) {
      if (notice != null) EpisodeNotice.later(context, notice, id)
      return
    }
    if (!StepWork.busy.add(id)) return
    val pending = goAsync()
    Thread {
      try {
        WidgetRefresher.redraw(context)
        val answer = StepWork.ask(context, JSONObject().put("op", op).put("user", user).put("type", type).put("id", id).put("unit", unit))
        StepWork.busy.remove(id)
        WidgetRefresher.redraw(context)
        val state = answer?.optString("state") ?: "failed"
        if (state == "landed" || state == "queued") StepWork.tickLater(context)
        if (state == "queued") StepWork.sendWhenOnline(context)
        if (state == "repeat") return@Thread
        if (notice != null) EpisodeNotice.answered(context, notice, answer ?: JSONObject().put("state", "failed"))
        else if (state != "landed" && state != "queued") StepWork.say(context, answer?.optString("text") ?: "")
      } catch (t: Throwable) {
        Log.w("KarasuStep", "press failed", t)
      } finally {
        StepWork.busy.remove(id)
        pending.finish()
      }
    }.start()
  }
}

/** Sends what waits for a network, once there is one. */
class FlushJobService : JobService() {
  override fun onStartJob(params: JobParameters?): Boolean {
    Thread {
      val left = StepWork.ask(this, JSONObject().put("op", "flush"))?.optInt("waiting") ?: 1
      WidgetRefresher.redraw(this)
      jobFinished(params, left > 0)
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters?): Boolean = true
}

/** Brings a postponed episode back in the evening, unless it has been watched since. */
class LaterJobService : JobService() {
  override fun onStartJob(params: JobParameters?): Boolean {
    val notice = params?.extras?.getString(StepWork.EXTRA_NOTICE) ?: return false
    Thread {
      try {
        val body = JSONObject(notice)
        val old = body.getJSONObject("step")
        val step = StepWork.ask(this, JSONObject().put("op", "still").put("user", old.optLong("user")).put("id", old.getLong("id")).put("unit", old.getLong("unit")))
          ?.optJSONObject("step")
        if (step != null) EpisodeNotice.post(this, body.put("step", step).toString())
      } catch (t: Throwable) {
        Log.w("KarasuStep", "reminder failed", t)
      }
      jobFinished(params, false)
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters?): Boolean = true
}

/** The notification about one new episode, with its buttons; called from Rust over JNI by name as well. */
object EpisodeNotice {
  private const val NOTIF_ID = 46234
  private const val LATER_JOB = 1_000_000
  /** The channel the notification plugin made for the running app, so the user's choice for it still holds. */
  private const val APP_CHANNEL = "default"
  private const val JOB_CHANNEL = "karasu.site"
  private const val EVENING = 20

  private fun tag(id: Long) = "episode:$id"

  private fun channel(context: Context): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return JOB_CHANNEL // no channels there, and the id is ignored
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (nm.getNotificationChannel(APP_CHANNEL) != null) return APP_CHANNEL
    nm.createNotificationChannel(NotificationChannel(JOB_CHANNEL, "AniList", NotificationManager.IMPORTANCE_DEFAULT))
    return JOB_CHANNEL
  }

  private fun builder(context: Context, id: Long, title: String, text: String): NotificationCompat.Builder {
    val open = PendingIntent.getActivity(
      context,
      0,
      Intent(Intent.ACTION_VIEW, Uri.parse("https://anilist.co/anime/$id"))
        .setClass(context, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    return NotificationCompat.Builder(context, channel(context))
      .setSmallIcon(R.drawable.ic_stat_karasu)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setContentIntent(open)
      .setAutoCancel(true)
  }

  private fun show(context: Context, id: Long, n: NotificationCompat.Builder) {
    val nm = NotificationManagerCompat.from(context)
    if (!nm.areNotificationsEnabled()) return
    try {
      nm.notify(tag(id), NOTIF_ID, n.build())
    } catch (t: SecurityException) {
      Log.w("KarasuStep", "notify refused", t)
    }
  }

  @JvmStatic
  fun post(context: Context, json: String) {
    val body = JSONObject(json)
    val step = body.getJSONObject("step")
    val id = step.getLong("id")
    val unit = step.getLong("unit")
    val user = step.optLong("user")
    show(
      context,
      id,
      builder(context, id, body.optString("title"), body.optString("body"))
        .addAction(0, step.optString("watched"), StepWork.intent(context, StepWork.MARK, user, "ANIME", id, unit, json))
        .addAction(0, step.optString("later"), StepWork.intent(context, StepWork.LATER, user, "ANIME", id, unit, json)),
    )
  }

  /** What a press did, in the same place: written with Undo for a moment, or the reason it was not. */
  fun answered(context: Context, json: String, answer: JSONObject) {
    val step = JSONObject(json).getJSONObject("step")
    val id = step.getLong("id")
    val user = step.optLong("user")
    val name = step.optString("name")
    val state = answer.optString("state")
    if (state == "undone") {
      NotificationManagerCompat.from(context).cancel(tag(id), NOTIF_ID)
      StepWork.say(context, answer.optString("text"))
      return
    }
    val written = state == "landed" || state == "queued"
    val note = answer.optString("note")
    val text = if (written) listOf(name, note).filter { it.isNotEmpty() }.joinToString(" · ") else name
    val n = builder(context, id, answer.optString("text").ifEmpty { JSONObject(json).optString("title") }, text).setSilent(true)
    if (written) {
      cancelLater(context, id)
      n.addAction(0, step.optString("undo"), StepWork.intent(context, StepWork.UNDO, user, "ANIME", id, step.getLong("unit"), json))
        .setTimeoutAfter(StepWork.SHOWN_MS)
    } else if (state == "failed") {
      n.addAction(0, step.optString("watched"), StepWork.intent(context, StepWork.MARK, user, "ANIME", id, step.getLong("unit"), json))
    }
    show(context, id, n)
  }

  /** The evening it comes back: today's while that is two hours off or more, else tomorrow's. */
  private fun evening(now: Long): Calendar = Calendar.getInstance().apply {
    timeInMillis = now
    set(Calendar.HOUR_OF_DAY, EVENING)
    set(Calendar.MINUTE, 0)
    set(Calendar.SECOND, 0)
    if (timeInMillis - now < 2 * 60 * 60 * 1000L) add(Calendar.DAY_OF_YEAR, 1)
  }

  fun later(context: Context, json: String, id: Long) {
    val now = System.currentTimeMillis()
    val at = evening(now)
    val job = JobInfo.Builder(LATER_JOB + id.toInt(), ComponentName(context, LaterJobService::class.java))
      .setMinimumLatency(at.timeInMillis - now)
      .setOverrideDeadline(at.timeInMillis - now + 30 * 60 * 1000L)
      .setPersisted(true)
      .setExtras(PersistableBundle().apply { putString(StepWork.EXTRA_NOTICE, json) })
      .build()
    try {
      (context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).schedule(job)
    } catch (t: Throwable) {
      // Without a reminder the notification stays, or the episode would be forgotten on the user's behalf.
      Log.w("KarasuStep", "cannot schedule the reminder", t)
      return
    }
    NotificationManagerCompat.from(context).cancel(tag(id), NOTIF_ID)
    val sameDay = Calendar.getInstance().get(Calendar.DAY_OF_YEAR) == at.get(Calendar.DAY_OF_YEAR)
    val step = JSONObject(json).getJSONObject("step")
    val time = SimpleDateFormat(if (sameDay) "HH:mm" else "EEE HH:mm", karasuLocale(step)).format(at.time)
    StepWork.say(context, step.optString("laterAt").replace("{{time}}", time))
  }

  private fun cancelLater(context: Context, id: Long) {
    (context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).cancel(LATER_JOB + id.toInt())
  }
}
