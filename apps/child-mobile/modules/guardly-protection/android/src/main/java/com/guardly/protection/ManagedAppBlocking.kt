package com.guardly.protection

import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.provider.Settings
import org.json.JSONObject

class GuardlyDeviceAdminReceiver : DeviceAdminReceiver()

internal class ManagedAppBlocking(private val context: Context) {
  private val manager = context.getSystemService(DevicePolicyManager::class.java)
  private val admin = ComponentName(context, GuardlyDeviceAdminReceiver::class.java)
  val isOwner: Boolean get() = manager.isDeviceOwnerApp(context.packageName)

  fun apply(policy: JSONObject): List<String> {
    val payload = policy.getJSONObject("payload")
    val rules = payload.objects("appRules")
    val exceptions = payload.objects("exceptions")
    val exempt = payload.strings("alwaysAllowed").toSet() + context.packageName
    val overrides = exceptions.filter { it.optString("kind") == "UNBLOCK_APP" }
      .mapNotNull { it.optJSONObject("app")?.optString("androidPackage") }.toSet()
    val requested = rules.filter { it.optString("action") == "BLOCK" && it.strings("schedules").isEmpty() }
      .map { it.getString("pkg") }.toSet()
    val eligible = requested.filter { it !in exempt && it !in overrides && isEligible(it) }.toSet()
    val warnings = mutableListOf<String>()
    if ((requested - eligible - overrides).isNotEmpty()) warnings += "MANAGED_PACKAGE_INELIGIBLE"
    if (payload.optString("appsMode") != "DENYLIST" ||
      rules.any { it.optString("action") == "LIMIT" || it.strings("schedules").isNotEmpty() } ||
      payload.objects("categoryLimits").isNotEmpty() || payload.objects("schedules").isNotEmpty() ||
      exceptions.isNotEmpty() || (payload.optJSONObject("dailyLimitSeconds")?.length() ?: 0) > 0 ||
      payload.optJSONObject("emergency")?.optBoolean("lock") == true ||
      payload.optJSONObject("tamperResponse")?.optString("onPermissionLoss") == "NOTIFY_AND_LOCK") {
      warnings += "MANAGED_POLICY_FEATURE_UNSUPPORTED"
    }
    if (!reconcile(eligible)) warnings += "MANAGED_PACKAGE_UPDATE_REJECTED"
    return warnings
  }

  fun release(): Boolean = !isOwner || reconcile(emptySet())

  private fun reconcile(desired: Set<String>): Boolean {
    val prefs = Store.prefs(context)
    val owned = prefs.getStringSet("managed_suspended_packages", emptySet()).orEmpty().toMutableSet()
    var accepted = true
    for (pkg in owned - desired) {
      try {
        if (!context.packageManager.isPackageSuspended(pkg) ||
          manager.setPackagesSuspended(admin, arrayOf(pkg), false).isEmpty()) owned.remove(pkg)
        else accepted = false
      } catch (_: PackageManager.NameNotFoundException) {
        owned.remove(pkg)
      }
    }
    for (pkg in desired) {
      // Leave a package suspended by another controller outside Guardly's ownership.
      if (context.packageManager.isPackageSuspended(pkg)) continue
      // Journal ownership before suspension so a process interruption can still release it.
      owned.add(pkg)
      check(prefs.edit().putStringSet("managed_suspended_packages", owned.toSet()).commit())
      if (manager.setPackagesSuspended(admin, arrayOf(pkg), true).isNotEmpty()) {
        owned.remove(pkg)
        accepted = false
      }
    }
    check(prefs.edit().putStringSet("managed_suspended_packages", owned.toSet()).commit())
    return accepted
  }

  private fun isEligible(pkg: String): Boolean {
    val pm = context.packageManager
    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    if (pm.queryIntentActivities(home, 0).any { it.activityInfo.packageName == pkg }) return false
    val keyboard = Settings.Secure.getString(context.contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)
    if (keyboard?.substringBefore('/') == pkg) return false
    if (context.getSystemService(android.telecom.TelecomManager::class.java)?.defaultDialerPackage == pkg) return false
    return try {
      val app = pm.getApplicationInfo(pkg, PackageManager.ApplicationInfoFlags.of(0))
      app.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0 &&
        pm.getLaunchIntentForPackage(pkg) != null
    } catch (_: PackageManager.NameNotFoundException) {
      false
    }
  }
}
