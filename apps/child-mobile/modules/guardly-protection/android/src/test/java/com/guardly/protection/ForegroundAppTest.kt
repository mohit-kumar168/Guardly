package com.guardly.protection

import org.junit.Assert.assertEquals
import org.junit.Test

class ForegroundAppTest {
  @Test fun pausesAndOverlappingPollsKeepTheLastConfirmedForegroundApp() {
    val foreground = ForegroundApp()
    foreground.observe("org.telegram.messenger", 100, resumed = true)
    foreground.observe("org.telegram.messenger", 110, resumed = false)
    assertEquals("org.telegram.messenger", foreground.packageName)

    foreground.observe("com.android.launcher", 120, resumed = true)
    foreground.observe("org.telegram.messenger", 100, resumed = true)
    assertEquals("com.android.launcher", foreground.packageName)

    foreground.observe("org.telegram.messenger", 130, resumed = true)
    foreground.observe("org.telegram.messenger", 140, resumed = false)
    assertEquals("org.telegram.messenger", foreground.packageName)
  }
}
