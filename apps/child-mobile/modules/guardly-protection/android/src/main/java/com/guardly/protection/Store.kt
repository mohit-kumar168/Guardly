package com.guardly.protection

import android.content.Context
import android.os.SystemClock
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID

internal object Store {
  fun prefs(context: Context) = context.getSharedPreferences("guardly-protection", Context.MODE_PRIVATE)
  fun policy(context: Context) = prefs(context).getString("policy", null)?.let(::JSONObject)

  private fun boot(context: Context) = Settings.Global.getInt(context.contentResolver, "boot_count", -1)

  fun recordServerTime(context: Context, serverTime: String) {
    val now = Instant.parse(serverTime).toEpochMilli()
    prefs(context).edit().putLong("serverTime", now)
      .putLong("serverElapsed", SystemClock.elapsedRealtime())
      .putInt("clockBoot", boot(context)).apply()
  }

  fun time(context: Context): Instant {
    val prefs = prefs(context)
    val elapsed = SystemClock.elapsedRealtime() - prefs.getLong("serverElapsed", Long.MAX_VALUE)
    // A monotonic reference avoids moving schedules when the wall clock is adjusted during a boot.
    return if (elapsed >= 0 && prefs.getInt("clockBoot", -2) == boot(context))
      Instant.ofEpochMilli(prefs.getLong("serverTime", 0) + elapsed) else Instant.now()
  }

  @Synchronized fun append(context: Context, type: String, record: JSONObject) {
    val items = queue(context)
    // Bound retained activity on devices that stay offline for a long time.
    if (items.length() >= 5000) items.remove(0)
    items.put(JSONObject().put("id", UUID.randomUUID().toString()).put("type", type).put("data", record))
    prefs(context).edit().putString("queue", items.toString()).commit()
  }

  @Synchronized fun queue(context: Context) = JSONArray(prefs(context).getString("queue", "[]") ?: "[]")

  @Synchronized fun remove(context: Context, ids: Set<String>) {
    val before = queue(context)
    val remaining = JSONArray()
    for (i in 0 until before.length()) {
      val item = before.getJSONObject(i)
      if (item.getString("id") !in ids) remaining.put(item)
    }
    prefs(context).edit().putString("queue", remaining.toString()).commit()
  }

  fun blocked(context: Context, kind: String, subject: String, reason: String) =
    append(context, "blockedAttempts", JSONObject().put("kind", kind).put("subject", subject)
      .put("reason", reason).put("occurredAt", time(context).toString()))
}
