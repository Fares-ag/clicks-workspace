import Foundation
import Security

/// The customer's sign-in token, shared by the app and the SanadWidgets
/// extension through a Keychain access group (Keychain Sharing capability,
/// group `com.roya.clicksUser.shared`). Readable after the first unlock so
/// Siri and the car widget work while the phone is locked in a pocket.
enum SharedKeychain {
  private static let service = "com.roya.clicksUser.car-session"
  private static let account = "token"

  private static let sharedSuffix = "com.roya.clicksUser.shared"
  private static let lock = NSLock()
  private static var cachedGroup: String?
  private static var didResolve = false

  /// `<TeamID>.com.roya.clicksUser.shared`. Codesign fills that prefix into
  /// the entitlements only, so it is read back from the keychain itself.
  /// Without it the widget keeps its own keychain and never sees the sign-in,
  /// and the CarPlay button cannot send.
  static var accessGroup: String? {
    lock.lock()
    defer { lock.unlock() }
    if !didResolve {
      cachedGroup = resolveGroup()
      didResolve = true
    }
    return cachedGroup
  }

  private static func resolveGroup() -> String? {
    if let prefix = Bundle.main.object(forInfoDictionaryKey: "AppIdentifierPrefix") as? String,
       prefix.hasSuffix("."), !prefix.hasPrefix("$("), prefix.count <= 16 {
      return prefix + sharedSuffix
    }
    guard let fallback = defaultAccessGroup() else { return nil }
    let team = String(fallback.split(separator: ".", maxSplits: 1).first ?? "")
    guard team.count == 10 else { return nil }
    return "\(team).\(sharedSuffix)"
  }

  /// The access group iOS assigns when none is named: the first entry in this
  /// target's keychain-access-groups entitlement, which starts with the team id.
  private static func defaultAccessGroup() -> String? {
    let base: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "com.roya.clicksUser.group-probe",
      kSecAttrAccount as String: "probe",
    ]
    SecItemDelete(base as CFDictionary)
    var add = base
    add[kSecValueData as String] = Data([0])
    add[kSecReturnAttributes as String] = true
    add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    var result: CFTypeRef?
    let status = SecItemAdd(add as CFDictionary, &result)
    SecItemDelete(base as CFDictionary)
    guard status == errSecSuccess, let attrs = result as? [String: Any] else { return nil }
    return attrs[kSecAttrAccessGroup as String] as? String
  }

  private static func baseQuery() -> [String: Any] {
    var q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
    ]
    if let group = accessGroup { q[kSecAttrAccessGroup as String] = group }
    return q
  }

  static func loadToken() -> String? {
    var q = baseQuery()
    q[kSecReturnData as String] = true
    q[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess,
          let data = item as? Data,
          let token = String(data: data, encoding: .utf8), !token.isEmpty
    else {
      return nil
    }
    return token
  }

  static func saveToken(_ token: String?) {
    let q = baseQuery()
    SecItemDelete(q as CFDictionary)
    guard let token, !token.isEmpty else { return }
    var add = q
    add[kSecValueData as String] = Data(token.utf8)
    add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    SecItemAdd(add as CFDictionary, nil)
  }
}
