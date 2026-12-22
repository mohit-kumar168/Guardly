package com.guardly.protection

internal class ForegroundApp {
  var packageName: String? = null
    private set
  var resumedAt = Long.MIN_VALUE
    private set

  fun observe(pkg: String?, at: Long, resumed: Boolean) {
    // Switching activities, finishing a task or showing system UI can pause an activity
    // while the same app still owns the screen. Wait for a confirmed foreground app.
    if (!resumed || pkg.isNullOrBlank() || at < resumedAt) return
    packageName = pkg
    resumedAt = at
  }

  fun reset() {
    packageName = null
    resumedAt = Long.MIN_VALUE
  }
}
