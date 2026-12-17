import DeviceActivity
import FamilyControls
import Foundation
import ManagedSettings

final class GuardlyMonitor: DeviceActivityMonitor {
  override func intervalDidStart(for activity: DeviceActivityName) {
    guard let policy = ScreenTimePolicy.cached() else { ScreenTimePolicy.clear(); return }
    if activity == ScreenTimePolicy.daily {
      ScreenTimePolicy.limits.clearAllSettings()
      let day = ScreenTimePolicy.dayNames[Calendar.current.component(.weekday, from: Date()) - 1]
      if (policy.payload.dailyLimitMinutes[day] ?? policy.payload.dailyLimitMinutes["DEFAULT"]) == 0 {
        ScreenTimePolicy.limits.shield.applications = limitedApplications(policy)
      }
    }
    ScreenTimePolicy.applyWebSchedules(policy)
  }

  override func intervalDidEnd(for activity: DeviceActivityName) {
    guard let policy = ScreenTimePolicy.cached() else { ScreenTimePolicy.clear(); return }
    ScreenTimePolicy.applyWebSchedules(policy)
  }

  override func eventDidReachThreshold(_ event: DeviceActivityEvent.Name, activity: DeviceActivityName) {
    guard let policy = ScreenTimePolicy.cached() else { ScreenTimePolicy.clear(); return }
    let now = Date()
    let calendar = Calendar.current
    let minute = calendar.component(.hour, from: now) * 60 + calendar.component(.minute, from: now)
    let day = minute < ScreenTimePolicy.minutes(policy.dayResetTime)
      ? calendar.date(byAdding: .day, value: -1, to: now) ?? now : now
    let weekday = ScreenTimePolicy.dayNames[calendar.component(.weekday, from: day) - 1]
    let name = event.rawValue
    let tokens: Set<ApplicationToken>
    if name.hasPrefix("app:") {
      tokens = (ScreenTimePolicy.selections()[String(name.dropFirst(4))]?.applicationTokens ?? [])
        .intersection(limitedApplications(policy))
    } else {
      let key = policy.payload.dailyLimitMinutes[weekday] == nil ? "DEFAULT" : weekday
      guard name == "daily:\(key)" else { return }
      tokens = limitedApplications(policy)
    }
    let shield = ScreenTimePolicy.limits.shield
    ScreenTimePolicy.limits.shield.applications = (shield.applications ?? []).union(tokens)
  }

  private func limitedApplications(_ policy: IOSPolicy) -> Set<ApplicationToken> {
    let selections = ScreenTimePolicy.selections()
    let allowed = Set(policy.payload.shields.filter { $0.action == "ALLOW" }
      .flatMap { selections[$0.selectionToken]?.applicationTokens ?? [] })
    return ScreenTimePolicy.selectedApplications().subtracting(allowed)
  }
}
