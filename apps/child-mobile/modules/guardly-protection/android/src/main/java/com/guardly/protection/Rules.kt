package com.guardly.protection

import org.json.JSONObject
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.util.Locale

internal class Rules(private val policy: JSONObject, private val now: Instant = Instant.now()) {
  val payload = policy.getJSONObject("payload")
  val zone: ZoneId = if (policy.optString("timezoneMode") == "followDevice") ZoneId.systemDefault()
    else ZoneId.of(policy.getString("timezone"))
  private val local = now.atZone(zone)
  private val reset = LocalTime.parse(policy.getString("dayResetTime"))
  private val todayReset = local.toLocalDate().atTime(reset).atZone(zone)
  private val day = if (local.isBefore(todayReset)) todayReset.minusDays(1) else todayReset
  val dayKey = day.toLocalDate().toString()
  val valid = now.isBefore(Instant.parse(policy.getString("validUntil")))
  private val staleAllowlist = !valid &&
    payload.getJSONObject("tamperResponse").optString("failMode") == "RESTRICT_AFTER_DAYS"
  private fun weekday(date: java.time.ZonedDateTime) = date.dayOfWeek.name.take(3)
  private val exceptions = payload.objects("exceptions").filter {
    !now.isBefore(Instant.parse(it.getString("validFrom"))) &&
      now.isBefore(Instant.parse(it.getString("validUntil")))
  }
  val schedules = payload.objects("schedules").filter { schedule ->
    val start = LocalTime.parse(schedule.getString("start"))
    val end = LocalTime.parse(schedule.getString("end"))
    val time = local.toLocalTime()
    val midnight = end < start
    // The after-midnight portion belongs to the weekday when the schedule started.
    val startingDay = if (midnight && time < end) local.minusDays(1) else local
    schedule.optBoolean("enabled", true) &&
      schedule.strings("days").contains(weekday(startingDay)) &&
      (if (midnight) time >= start || time < end else time >= start && time < end) &&
      exceptions.none { it.optString("kind") == "LIFT_SCHEDULE" &&
        it.optString("scheduleId") == schedule.getString("id") }
  }
  val dailyLimit: Int? = payload.getJSONObject("dailyLimitSeconds").let {
    val key = weekday(day)
    when {
      it.has(key) -> it.getInt(key)
      it.has("DEFAULT") -> it.getInt("DEFAULT")
      else -> null
    }
  }?.plus(exceptions.filter { it.optString("kind") == "EXTEND_DAILY_LIMIT" }
    .sumOf { it.optInt("extraMinutes") * 60 })
  fun appReason(pkg: String, seconds: Int, total: Int): String? {
    if (pkg in payload.strings("alwaysAllowed")) return null
    if (staleAllowlist) return "STALE_POLICY"
    val emergency = payload.optJSONObject("emergency")
    if (emergency?.optBoolean("lock") == true &&
      (!emergency.has("until") || now.isBefore(Instant.parse(emergency.getString("until"))))) return "EMERGENCY_LOCK"
    if (schedules.any {
      when (it.optString("effect")) {
        "BLOCK_ALL_EXCEPT_ALLOWED" -> true
        "BLOCK_APPS" -> it.objects("targets").any { target -> target.optString("androidPackage") == pkg }
        "LIMIT_APPS_TO_ALLOWLIST" -> it.objects("targets").none { target -> target.optString("androidPackage") == pkg }
        else -> false
      }
    }) return "SCHEDULE"
    if (dailyLimit?.let { total >= it } == true) return "DAILY_LIMIT"
    if (exceptions.any { it.optString("kind") == "UNBLOCK_APP" && it.appPackage() == pkg }) return null
    val rules = payload.objects("appRules").filter { it.optString("pkg") == pkg }.filter { rule ->
      val scoped = rule.strings("schedules")
      scoped.isEmpty() || schedules.any { it.optString("id") in scoped }
    }
    if (rules.any { it.optString("action") == "BLOCK" }) return "APP_BLOCK"
    val categories = payload.objects("categoryLimits").filter { pkg in it.strings("packages") }
    if (rules.none { it.optString("action") == "ALLOW" } && categories.any { it.optString("action") == "BLOCK" }) return "CATEGORY_BLOCK"
    if (payload.optString("appsMode") == "ALLOWLIST" && rules.none { it.optString("action") in listOf("ALLOW", "LIMIT") }) return "APP_ALLOWLIST"
    val extra = exceptions.filter { it.optString("kind") == "EXTEND_APP_LIMIT" && it.appPackage() == pkg }
      .sumOf { it.optInt("extraMinutes") * 60 }
    if ((rules + categories).any { it.optString("action") == "LIMIT" && seconds >= it.getInt("limitSeconds") + extra }) return "APP_LIMIT"
    return null
  }
  fun domainReason(domain: String): String? {
    if (schedules.any { it.optString("effect") == "BLOCK_WEB" }) return "SCHEDULE"
    if (exceptions.any { it.optString("kind") == "UNBLOCK_DOMAIN" && it.optString("domain") == domain }) return null
    val dns = payload.getJSONObject("dns")
    fun matches(rule: JSONObject): Boolean {
      val root = rule.getString("domain")
      return root == domain || rule.optBoolean("includeSubdomains") && domain.endsWith(".$root")
    }
    if (dns.objects("allowed").any(::matches)) return null
    if (staleAllowlist) return "STALE_POLICY"
    if (dns.objects("blocked").any(::matches)) return "DOMAIN_BLOCK"
    return if (dns.optString("mode").uppercase(Locale.ROOT) == "ALLOWLIST") "DOMAIN_ALLOWLIST" else null
  }
  private fun JSONObject.appPackage() = optJSONObject("app")?.optString("androidPackage")
}

internal fun JSONObject.objects(key: String): List<JSONObject> =
  optJSONArray(key)?.let { array -> (0 until array.length()).mapNotNull(array::optJSONObject) }.orEmpty()

internal fun JSONObject.strings(key: String): List<String> =
  optJSONArray(key)?.let { array -> (0 until array.length()).map { array.getString(it) } }.orEmpty()
