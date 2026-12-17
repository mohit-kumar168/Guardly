import DeviceActivity
import FamilyControls
import Foundation
import ManagedSettings

struct IOSPolicy: Decodable {
  let kind: String
  let deviceId: String
  let policyVersion: Int
  let validUntil: String
  let timezone: String
  let timezoneMode: String
  let dayResetTime: String
  let unsupportedRules: [String]
  let payload: Payload

  struct Payload: Decodable {
    let shields: [Shield]
    let dailyLimitMinutes: [String: Int]
    let schedules: [Schedule]
    let web: Web
  }
  struct Shield: Decodable {
    let selectionToken: String
    let action: String
    let dailyLimitMinutes: Int?
  }
  struct Schedule: Decodable {
    let id: String
    let days: [String]
    let start: String
    let end: String
    let enabled: Bool
  }
  struct Web: Decodable {
    let mode: String
    let blockedDomains: [String]
    let allowedDomains: [String]
  }
}

enum ScreenTimePolicy {
  static let group = "group.com.guardly.child"
  static let daily = DeviceActivityName("guardly.daily")
  static let dayNames = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]
  static var defaults: UserDefaults? { UserDefaults(suiteName: group) }
  static let base = ManagedSettingsStore(named: .init("guardly.base"))
  static let limits = ManagedSettingsStore(named: .init("guardly.limits"))
  static let websiteSchedule = ManagedSettingsStore(named: .init("guardly.website-schedule"))

  static func selections() -> [String: FamilyActivitySelection] {
    guard let data = defaults?.data(forKey: "selections") else { return [:] }
    return (try? JSONDecoder().decode([String: FamilyActivitySelection].self, from: data)) ?? [:]
  }

  static func selectedApplications() -> Set<ApplicationToken> {
    Set(selections().values.flatMap(\.applicationTokens))
  }

  static func clock(_ value: String) -> DateComponents {
    let parts = value.split(separator: ":").compactMap { Int($0) }
    return DateComponents(hour: parts.first, minute: parts.dropFirst().first, second: 0)
  }

  static func minutes(_ value: String) -> Int {
    let time = clock(value)
    return (time.hour ?? 0) * 60 + (time.minute ?? 0)
  }

  static func cached() -> IOSPolicy? {
    guard let data = defaults?.data(forKey: "policy"),
          let policy = try? JSONDecoder().decode(IOSPolicy.self, from: data),
          let end = ISO8601DateFormatter().date(from: policy.validUntil) ?? fractionalDate(policy.validUntil),
          Date() < end else { return nil }
    return policy
  }

  static func fractionalDate(_ value: String) -> Date? {
    let format = ISO8601DateFormatter()
    format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return format.date(from: value)
  }

  static func applyWebSchedules(_ policy: IOSPolicy, now: Date = Date()) {
    let calendar = Calendar.current
    let components = calendar.dateComponents([.hour, .minute, .weekday], from: now)
    let minute = (components.hour ?? 0) * 60 + (components.minute ?? 0)
    let weekday = (components.weekday ?? 1) - 1
    let active = policy.payload.schedules.contains { schedule in
      let start = minutes(schedule.start), end = minutes(schedule.end)
      let overnight = end < start
      let day = overnight && minute < end ? (weekday + 6) % 7 : weekday
      return schedule.enabled && schedule.days.contains(dayNames[day]) &&
        (overnight ? minute >= start || minute < end : minute >= start && minute < end)
    }
    websiteSchedule.webContent.blockedByFilter = active ? .all(except: []) : nil
  }

  static func clear() {
    DeviceActivityCenter().stopMonitoring()
    base.clearAllSettings()
    limits.clearAllSettings()
    websiteSchedule.clearAllSettings()
    defaults?.removeObject(forKey: "monitorSettings")
    defaults?.removeObject(forKey: "policy")
  }

  static func configuredExtensionExists() -> Bool {
    guard let directory = Bundle.main.builtInPlugInsURL,
          let contents = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
    else { return false }
    return contents.contains { Bundle(url: $0)?.bundleIdentifier == "com.guardly.child.monitor" }
  }

  static func apply(_ policy: IOSPolicy) -> [String] {
    var reasons = policy.unsupportedRules
    let selections = selections()
    let payload = policy.payload
    let blocked = payload.shields.filter { $0.action == "BLOCK" }
    let allowed = Set(payload.shields.filter { $0.action == "ALLOW" }
      .flatMap { selections[$0.selectionToken]?.applicationTokens ?? [] })
    base.shield.applications = Set(blocked.flatMap { selections[$0.selectionToken]?.applicationTokens ?? [] }).subtracting(allowed)
    if payload.shields.contains(where: { selections[$0.selectionToken]?.applicationTokens.isEmpty != false }) {
      reasons.append("IOS_SELECTION_REQUIRED")
    }

    let web = payload.web
    let allowlist = Set(web.allowedDomains.map { WebDomain(domain: $0) })
    let denylist = Set(web.blockedDomains.filter { !web.allowedDomains.contains($0) }.map { WebDomain(domain: $0) })
    // Use specific domains only. Screen Time's automatic filter would add an Apple-managed list.
    if allowlist.count <= 50 && denylist.count <= 50 {
      base.webContent.blockedByFilter = web.mode == "ALLOWLIST" ? .all(except: allowlist) : .specific(denylist)
    } else {
      reasons.append("IOS_DOMAIN_LIMIT_EXCEEDED")
    }

    let schedules = payload.schedules.filter(\.enabled)
    let perApp = payload.shields.filter { $0.action == "LIMIT" }
    let dailyLimits = payload.dailyLimitMinutes
    guard !schedules.isEmpty || !perApp.isEmpty || !dailyLimits.isEmpty else {
      DeviceActivityCenter().stopMonitoring()
      limits.clearAllSettings()
      websiteSchedule.clearAllSettings()
      defaults?.removeObject(forKey: "monitorSettings")
      return reasons
    }
    guard configuredExtensionExists() else { return reasons + ["IOS_MONITOR_EXTENSION_REQUIRED"] }
    guard policy.timezoneMode == "followDevice" || TimeZone(identifier: policy.timezone) == TimeZone.current else {
      DeviceActivityCenter().stopMonitoring()
      limits.clearAllSettings()
      websiteSchedule.clearAllSettings()
      defaults?.removeObject(forKey: "monitorSettings")
      return reasons + ["IOS_MONITOR_REQUIRES_DEVICE_TIMEZONE"]
    }

    let center = DeviceActivityCenter()
    // Re-registering identical events can reset Screen Time's accumulated thresholds.
    let selectionIDs = selections.keys.sorted().joined(separator: ",")
    let settings = "\(policy.policyVersion):\(selectionIDs):\(TimeZone.current.identifier)"
    if defaults?.string(forKey: "monitorSettings") == settings { return reasons }
    center.stopMonitoring()
    limits.clearAllSettings()
    applyWebSchedules(policy)

    var events: [DeviceActivityEvent.Name: DeviceActivityEvent] = [:]
    let selected = selectedApplications().subtracting(allowed)
    if !dailyLimits.isEmpty && selected.isEmpty { reasons.append("IOS_SELECTION_REQUIRED") }
    for (day, limit) in dailyLimits where !selected.isEmpty && limit > 0 {
      events[DeviceActivityEvent.Name("daily:\(day)")] = DeviceActivityEvent(
        applications: selected, threshold: DateComponents(minute: limit))
    }
    for rule in perApp {
      guard let limit = rule.dailyLimitMinutes,
            let tokens = selections[rule.selectionToken]?.applicationTokens.subtracting(allowed),
            !tokens.isEmpty else { continue }
      events[DeviceActivityEvent.Name("app:\(rule.selectionToken)")] = DeviceActivityEvent(
        applications: tokens, threshold: DateComponents(minute: limit))
    }

    do {
      if !events.isEmpty || dailyLimits.values.contains(0) {
        let endMinute = (minutes(policy.dayResetTime) + 1439) % 1440
        let interval = DeviceActivitySchedule(intervalStart: clock(policy.dayResetTime),
          intervalEnd: DateComponents(hour: endMinute / 60, minute: endMinute % 60, second: 59), repeats: true)
        try center.startMonitoring(daily, during: interval, events: events)
      }
      // Each daily interval refreshes all active weekday schedules at every boundary.
      for (index, schedule) in schedules.enumerated() {
        try center.startMonitoring(DeviceActivityName("guardly.web.\(index)"),
          during: DeviceActivitySchedule(intervalStart: clock(schedule.start),
            intervalEnd: clock(schedule.end), repeats: true))
      }
      defaults?.set(settings, forKey: "monitorSettings")
    } catch {
      center.stopMonitoring()
      limits.clearAllSettings()
      websiteSchedule.clearAllSettings()
      reasons.append("IOS_MONITOR_REGISTRATION_FAILED")
    }
    return reasons
  }
}
