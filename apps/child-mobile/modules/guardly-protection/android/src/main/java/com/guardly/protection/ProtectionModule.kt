package com.guardly.protection

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.net.VpnService
import android.provider.Settings
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec

class ProtectionModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("GuardlyProtection")
    AsyncFunction("status") {
      val policy = Store.policy(context)
      val rules = policy?.let { Rules(it, Store.time(context)) }
      val prefs = Store.prefs(context)
      val usage = if (prefs.getString("day", "") == rules?.dayKey)
        JSONObject(prefs.getString("usage", "{}") ?: "{}") else JSONObject()
      val excluded = rules?.payload?.strings("alwaysAllowed").orEmpty()
      val total = usage.keys().asSequence().filter { it !in excluded }.sumOf { usage.optLong(it) } / 1000
      val managed = ManagedAppBlocking(context)
      mapOf("deviceOwner" to managed.isOwner,
        "managedWarnings" to prefs.getStringSet("managed_warnings", emptySet()).orEmpty().sorted(),
        "usage" to hasUsage(context), "overlay" to Settings.canDrawOverlays(context),
        "usageRunning" to UsageService.active, "vpnRunning" to DnsService.active,
        "policy" to policy?.toString(), "policyValid" to (rules?.valid ?: false),
        "usageByApp" to usage.toString(), "remainingSeconds" to rules?.dailyLimit?.let { (it - total).coerceAtLeast(0) },
        "activeSchedules" to rules?.schedules.orEmpty().map { it.optString("name") })
    }
    AsyncFunction("openPermission") { key: String ->
      // Recheck Android's current state in case the app screen has not refreshed yet.
      val intent = when (key) {
        "usage" -> if (hasUsage(context)) null else Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
        "overlay" -> if (Settings.canDrawOverlays(context)) null else {
          Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
        }
        else -> error("Unknown permission")
      }
      if (intent != null) context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
    AsyncFunction("startUsage") {
      check(!ManagedAppBlocking(context).isOwner) { "Managed mode uses Android app suspension" }
      check(hasUsage(context)) { "Grant usage access first" }
      context.startForegroundService(Intent(context, UsageService::class.java))
    }
    AsyncFunction("startVpn") {
      val activity = requireNotNull(appContext.currentActivity)
      val permission = VpnService.prepare(activity)
      if (permission == null) startVpnService()
      else activity.startActivityForResult(permission, 6210)
    }
    OnActivityResult { _, result ->
      if (result.requestCode == 6210 && result.resultCode == Activity.RESULT_OK) startVpnService()
    }
    AsyncFunction("recordServerTime") { time: String -> Store.recordServerTime(context, time) }
    AsyncFunction("apply") { jws: String, keys: String, deviceId: String ->
      val parts = jws.split('.')
      require(parts.size == 3 && jws.length <= 4_000_000)
      fun decode(value: String) = Base64.decode(value, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
      val header = JSONObject(decode(parts[0]).decodeToString())
      require(header.getString("alg") == "EdDSA" && header.getString("typ") == "JWS")
      val key = JSONObject(keys).objects("keys").single {
        it.optString("kid") == header.getString("kid") && it.optString("alg") == "EdDSA"
      }
      val publicKey = KeyFactory.getInstance("Ed25519").generatePublic(X509EncodedKeySpec(Base64.decode(key.getString("publicKey"), Base64.DEFAULT)))
      val verifier = Signature.getInstance("Ed25519")
      verifier.initVerify(publicKey)
      verifier.update("${parts[0]}.${parts[1]}".encodeToByteArray())
      require(verifier.verify(decode(parts[2]))) { "Policy signature could not be verified" }
      val policy = JSONObject(decode(parts[1]).decodeToString())
      require(policy.getString("deviceId") == deviceId && policy.getString("kind") == "android")
      require(Rules(policy, Store.time(context)).valid) { "Policy lease expired" }
      synchronized(Store) {
        val prior = Store.policy(context)
        require(prior == null || (prior.getString("deviceId") == deviceId &&
          policy.getInt("policyVersion") >= prior.getInt("policyVersion"))) { "Older policy rejected" }
        val managed = ManagedAppBlocking(context)
        val warnings = if (policy.optString("tier") == "DEVICE_OWNER" && managed.isOwner) {
          context.stopService(Intent(context, UsageService::class.java))
          managed.apply(policy)
        } else {
          check(managed.release()) { "Android did not release all managed app blocks" }
          if (policy.optString("tier") == "DEVICE_OWNER") listOf("MANAGED_ENROLLMENT_REQUIRED") else emptyList()
        }
        check(Store.prefs(context).edit().putString("policy", policy.toString())
          .putStringSet("managed_warnings", warnings.toSet()).commit())
      }
    }
    AsyncFunction("clear") {
      synchronized(Store) {
        check(ManagedAppBlocking(context).release()) { "Android did not release all managed app blocks" }
        Store.prefs(context).edit().clear().commit()
        context.stopService(Intent(context, UsageService::class.java))
        context.stopService(Intent(context, DnsService::class.java))
      }
    }
    AsyncFunction("activity") { Store.queue(context).toString() }
    AsyncFunction("batchId") { ids: List<String> -> java.util.UUID.nameUUIDFromBytes(ids.joinToString(",").encodeToByteArray()).toString() }
    AsyncFunction("removeActivity") { ids: List<String> -> Store.remove(context, ids.toSet()) }
  }

  private fun startVpnService() {
    context.startForegroundService(Intent(context, DnsService::class.java))
  }
}
