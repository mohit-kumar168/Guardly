import CryptoKit
import ExpoModulesCore
import FamilyControls
import SwiftUI

public class GuardlyProtectionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GuardlyProtection")
    AsyncFunction("authorize") {
      try await AuthorizationCenter.shared.requestAuthorization(for: .child)
    }
    AsyncFunction("selectApps") {
      guard AuthorizationCenter.shared.authorizationStatus == .approved,
            let presenter = self.appContext?.utilities?.currentViewController() else {
        throw self.failure("Approve Screen Time before choosing apps.")
      }
      presenter.present(UIHostingController(rootView: SelectionView()), animated: true)
    }.runOnQueue(.main)
    AsyncFunction("status") {
      let authorized = AuthorizationCenter.shared.authorizationStatus == .approved
      let policy = ScreenTimePolicy.cached()
      var reasons: [String] = []
      if authorized, let policy { reasons = ScreenTimePolicy.apply(policy) }
      else if policy == nil && ScreenTimePolicy.defaults?.data(forKey: "policy") != nil { ScreenTimePolicy.clear() }
      let data = ScreenTimePolicy.defaults?.data(forKey: "policy")
      return [
        "authorized": authorized,
        "monitorAvailable": ScreenTimePolicy.configuredExtensionExists(),
        "selectionIDs": ScreenTimePolicy.selections().keys.sorted(),
        "policy": data.flatMap { String(data: $0, encoding: .utf8) } ?? "",
        "policyValid": policy != nil,
        "reasons": reasons
      ] as [String: Any]
    }.runOnQueue(.main)
    AsyncFunction("apply") { (jws: String, keys: String, deviceID: String) in
      let parts = jws.split(separator: ".", omittingEmptySubsequences: false)
      guard parts.count == 3, let headerData = self.decode(parts[0]),
            let body = self.decode(parts[1]), let signature = self.decode(parts[2]),
            let header = try JSONSerialization.jsonObject(with: headerData) as? [String: String],
            header["alg"] == "EdDSA",
            let keySet = try JSONSerialization.jsonObject(with: Data(keys.utf8)) as? [String: [[String: String]]],
            let key = keySet["keys"]?.first(where: { $0["kid"] == header["kid"] && $0["alg"] == "EdDSA" }),
            let encoded = key["publicKey"], let spki = Data(base64Encoded: encoded),
            spki.count == 44, spki.prefix(12) == Data([0x30,0x2a,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x03,0x21,0x00])
      else { throw self.failure("Invalid signed policy.") }
      let publicKey = try Curve25519.Signing.PublicKey(rawRepresentation: spki.suffix(32))
      guard publicKey.isValidSignature(signature, for: Data("\(parts[0]).\(parts[1])".utf8)) else {
        throw self.failure("Policy signature could not be verified.")
      }
      let policy = try JSONDecoder().decode(IOSPolicy.self, from: body)
      guard policy.kind == "ios", policy.deviceId == deviceID,
            policy.policyVersion >= (ScreenTimePolicy.cached()?.policyVersion ?? 0),
            let expiry = ScreenTimePolicy.fractionalDate(policy.validUntil) ?? ISO8601DateFormatter().date(from: policy.validUntil),
            expiry > Date(), FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: ScreenTimePolicy.group) != nil
      else { throw self.failure("Invalid policy or missing App Group entitlement.") }
      ScreenTimePolicy.defaults?.set(body, forKey: "policy")
    }.runOnQueue(.main)
    AsyncFunction("clear") {
      ScreenTimePolicy.clear()
      ScreenTimePolicy.defaults?.removeObject(forKey: "selections")
    }.runOnQueue(.main)
  }

  private func decode(_ part: Substring) -> Data? {
    var value = part.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    value += String(repeating: "=", count: (4 - value.count % 4) % 4)
    return Data(base64Encoded: value)
  }

  private func failure(_ message: String) -> NSError {
    NSError(domain: "GuardlyProtection", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
  }
}

private struct SelectionView: View {
  @Environment(\.dismiss) private var dismiss
  @State private var selection = FamilyActivitySelection()
  var body: some View {
    VStack {
      FamilyActivityPicker(selection: $selection)
      Button("Save selected apps") {
        var stored = ScreenTimePolicy.selections()
        stored[UUID().uuidString.lowercased()] = selection
        if let data = try? JSONEncoder().encode(stored) {
          ScreenTimePolicy.defaults?.set(data, forKey: "selections")
        }
        dismiss()
      }.disabled(selection.applicationTokens.isEmpty)
    }
  }
}
