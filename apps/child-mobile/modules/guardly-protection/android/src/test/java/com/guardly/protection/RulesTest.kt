package com.guardly.protection

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.time.Instant

class RulesTest {
  private val policy = JSONObject("""
    {
      "timezone":"UTC","timezoneMode":"fixed","dayResetTime":"04:00",
      "validUntil":"2026-12-20T00:00:00Z",
      "payload":{
        "alwaysAllowed":["com.guardly.child"],"appsMode":"DENYLIST",
        "dailyLimitSeconds":{"DEFAULT":3600,"MON":1800},
        "appRules":[{"pkg":"test.game","action":"LIMIT","limitSeconds":60}],
        "schedules":[{"id":"bed","enabled":true,"days":["MON"],"start":"22:00","end":"02:00",
          "effect":"BLOCK_ALL_EXCEPT_ALLOWED"}],
        "exceptions":[],
        "tamperResponse":{"failMode":"KEEP_LAST"},
        "dns":{"mode":"DENYLIST","blocked":[{"domain":"example.org","includeSubdomains":true}]}
      }
    }
  """.trimIndent())

  private fun rules(now: String) = Rules(policy, Instant.parse(now))

  @Test fun overnightScheduleUsesStartingDayAndPreservesEssentialApp() {
    val mondayNight = rules("2026-12-15T01:30:00Z")
    assertEquals("SCHEDULE", mondayNight.appReason("test.game", 0, 0))
    assertEquals(1800, mondayNight.dailyLimit)
    assertNull(mondayNight.appReason("com.guardly.child", 9999, 9999))
    assertNull(rules("2026-12-15T02:00:00Z").appReason("test.game", 0, 0))
  }

  @Test fun usageLimitsAndTemporaryExtension() {
    val noon = "2026-12-14T12:00:00Z"
    assertEquals("APP_LIMIT", rules(noon).appReason("test.game", 60, 60))
    assertEquals("DAILY_LIMIT", rules(noon).appReason("test.game", 10, 1800))
    policy.getJSONObject("payload").getJSONArray("exceptions").put(JSONObject("""
      {"kind":"EXTEND_APP_LIMIT","app":{"androidPackage":"test.game"},"extraMinutes":1,
      "validFrom":"2026-12-14T11:00:00Z","validUntil":"2026-12-14T13:00:00Z"}
    """.trimIndent()))
    assertNull(rules(noon).appReason("test.game", 60, 60))
    assertEquals("APP_LIMIT", rules("2026-12-14T13:00:00Z").appReason("test.game", 60, 60))
  }

  @Test fun domainRulesOnlyMatchExactNamesOrEnabledSubdomains() {
    val noon = rules("2026-12-14T12:00:00Z")
    assertEquals("DOMAIN_BLOCK", noon.domainReason("example.org"))
    assertEquals("DOMAIN_BLOCK", noon.domainReason("sub.example.org"))
    assertNull(noon.domainReason("notexample.org"))
    assertNull(noon.domainReason("example.com"))
    policy.getJSONObject("payload").getJSONObject("dns").getJSONArray("blocked").remove(0)
    assertNull(rules("2026-12-14T12:00:00Z").domainReason("example.org"))
  }

  @Test fun expiredLeaseKeepsCachedRulesByDefault() {
    val stale = rules("2026-12-21T12:00:00Z")
    assertFalse(stale.valid)
    assertEquals("DOMAIN_BLOCK", stale.domainReason("example.org"))
    assertNull(stale.domainReason("example.com"))
  }
}
