package com.guardly.protection

import android.app.*
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.*
import android.provider.Settings
import android.util.Log
import android.view.*
import android.widget.*
import org.json.JSONObject
import java.time.Instant

internal fun hasUsage(context: Context): Boolean {
  val ops = context.getSystemService(AppOpsManager::class.java)
  return ops.checkOpNoThrow("android:get_usage_stats", android.os.Process.myUid(), context.packageName) == AppOpsManager.MODE_ALLOWED
}

internal fun Service.protectionNotification(id: Int, title: String) {
  val manager = getSystemService(NotificationManager::class.java)
  manager.createNotificationChannel(NotificationChannel("guardly", "Guardly protection", NotificationManager.IMPORTANCE_LOW))
  val launch = packageManager.getLaunchIntentForPackage(packageName)
  val notification = Notification.Builder(this, "guardly").setContentTitle(title)
    .setSmallIcon(android.R.drawable.ic_lock_lock).setOngoing(true)
  if (launch != null) notification.setContentIntent(PendingIntent.getActivity(this, id, launch, PendingIntent.FLAG_IMMUTABLE))
  startForeground(id, notification.build())
}

class UsageService : Service() {
  companion object { @Volatile var active = false }
  private val handler = Handler(Looper.getMainLooper())
  private val foreground = ForegroundApp()
  private var current: String? = null
  private var sampledAt = 0L
  private var countedMs = 0L
  private var usage = JSONObject()
  private var dayKey = ""
  private var barrier: TextView? = null
  private var blocked: String? = null
  private var lastSampleError = 0L
  private val tick = object : Runnable {
    override fun run() {
      try {
        sample()
      } catch (error: Exception) {
        // A failed poll provides no evidence that the blocked app left the foreground.
        val now = SystemClock.elapsedRealtime()
        if (lastSampleError == 0L || now - lastSampleError >= 30_000) {
          Log.w("GuardlyUsage", "Screen-time sample failed: ${error.javaClass.simpleName}")
          lastSampleError = now
        }
      }
      handler.postDelayed(this, 400)
    }
  }

  override fun onBind(intent: Intent?) = null
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    protectionNotification(81, "Guardly screen-time protection")
    if (!active) {
      val prefs = Store.prefs(this)
      usage = JSONObject(prefs.getString("usage", "{}") ?: "{}")
      dayKey = prefs.getString("day", "").orEmpty()
      sampledAt = System.currentTimeMillis()
      active = true
      handler.post(tick)
    }
    return START_NOT_STICKY
  }

  private fun sample() {
    val now = System.currentTimeMillis()
    val policy = Store.policy(this)
    if (!hasUsage(this) || policy == null) {
      current = null
      foreground.reset()
      countedMs = 0
      sampledAt = now
      clearBarrier()
      return
    }
    val rules = Rules(policy, Store.time(this))
    if (dayKey != rules.dayKey) {
      flush(now)
      usage = JSONObject()
      dayKey = rules.dayKey
    }
    val manager = getSystemService(UsageStatsManager::class.java)
    // Android can publish events after their recorded time. Overlap polls so a late
    // resume is still picked up. The tracker disregards events older than its last resume.
    val events = manager.queryEvents(now - if (current == null) 30_000 else 5_000, now)
    val event = UsageEvents.Event()
    val displayActive = getSystemService(PowerManager::class.java).isInteractive &&
      !getSystemService(KeyguardManager::class.java).isKeyguardLocked
    while (events != null && events.hasNextEvent()) {
      events.getNextEvent(event)
      foreground.observe(event.packageName, event.timeStamp, event.eventType == UsageEvents.Event.ACTIVITY_RESUMED)
    }
    if (current != foreground.packageName) {
      flush(foreground.resumedAt)
      current = foreground.packageName
      sampledAt = now
    }
    val pkg = current
    if (pkg == null || !displayActive || pkg == packageName || pkg == "com.android.settings" || pkg == "com.android.systemui" ||
      pkg in homePackages) {
      flush(now)
      sampledAt = now
      clearBarrier()
      return
    }
    if (blocked == null) {
      // A suspended poll cannot establish which app the child used during the gap.
      val elapsed = (now - sampledAt).coerceIn(0, 2000)
      countedMs += elapsed
      usage.put(pkg, usage.optLong(pkg) + elapsed)
    }
    sampledAt = now
    if (countedMs >= 60_000) flush(now)
    Store.prefs(this).edit().putString("usage", usage.toString()).putString("day", dayKey).apply()
    val total = usage.keys().asSequence().filter { it !in rules.payload.strings("alwaysAllowed") }.sumOf { usage.optLong(it) }
    val reason = rules.appReason(pkg, (usage.optLong(pkg) / 1000).toInt(), (total / 1000).toInt())
    if (reason == null || !Settings.canDrawOverlays(this)) clearBarrier()
    else showBarrier(pkg, reason)
  }

  private val homePackages by lazy {
    packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)
      .map { it.activityInfo.packageName }.toSet()
  }

  private fun flush(end: Long) {
    val pkg = current
    val seconds = (countedMs / 1000).toInt()
    val correctedEnd = Store.time(this).toEpochMilli() + (end - System.currentTimeMillis())
    if (pkg != null && seconds > 0 && pkg.matches(Regex("[a-zA-Z0-9_.-]{1,255}"))) {
      Store.append(this, "sessions", JSONObject().put("appKey", pkg)
        .put("startedAt", Instant.ofEpochMilli(correctedEnd - seconds * 1000L).toString())
        .put("endedAt", Instant.ofEpochMilli(correctedEnd).toString()).put("durationSec", seconds))
    }
    countedMs = 0
  }

  private fun showBarrier(pkg: String, reason: String) {
    val key = "$pkg:$reason"
    if (blocked == key) return
    clearBarrier()
    val text = TextView(this).apply {
      text = "Guardly restricted this app\n${reason.replace('_', ' ').lowercase()}\n\nTap to return home"
      setTextColor(android.graphics.Color.WHITE)
      setBackgroundColor(android.graphics.Color.rgb(31, 41, 55))
      gravity = Gravity.CENTER
      textSize = 22f
      setOnClickListener { startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
    getSystemService(WindowManager::class.java).addView(text, WindowManager.LayoutParams(
      WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
      PixelFormat.OPAQUE))
    barrier = text
    blocked = key
    val kind = if (reason == "SCHEDULE") "SCHEDULE" else if (reason.endsWith("LIMIT")) "LIMIT" else "APP"
    Store.blocked(this, kind, pkg, reason)
  }

  private fun clearBarrier() {
    barrier?.let { getSystemService(WindowManager::class.java).removeViewImmediate(it) }
    barrier = null
    blocked = null
  }

  override fun onDestroy() {
    handler.removeCallbacks(tick)
    if (Store.policy(this) != null) flush(System.currentTimeMillis())
    clearBarrier()
    active = false
    super.onDestroy()
  }
}
