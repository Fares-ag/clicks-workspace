import Foundation
import Security

/// The customer's sign-in as handed from the phone app to the watch
/// (API.md 5.1). An empty token means signed out.
struct WatchSession: Equatable {
  var token: String
  var baseURL: String
  var language: String

  static let signedOut = WatchSession(token: "", baseURL: "", language: "")

  var isSignedIn: Bool { !token.isEmpty && !baseURL.isEmpty }
}

/// Keeps [WatchSession] in the Keychain of whichever device runs it.
/// Readable after the first unlock so the phone can relay with the app
/// closed and the watch can send with its screen off.
enum SessionKeychain {
  private static let service = "com.roya.clicksUser.watch-session"
  private static let account = "session"

  static func load() -> WatchSession {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
          let data = item as? Data,
          let map = try? JSONSerialization.jsonObject(with: data) as? [String: String]
    else {
      return .signedOut
    }
    return WatchSession(
      token: map["token"] ?? "",
      baseURL: map["base_url"] ?? "",
      language: map["language"] ?? ""
    )
  }

  static func save(_ session: WatchSession) {
    let base: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
    ]
    SecItemDelete(base as CFDictionary)
    guard !session.token.isEmpty || !session.language.isEmpty else { return }
    let map = [
      "token": session.token,
      "base_url": session.baseURL,
      "language": session.language,
    ]
    guard let data = try? JSONSerialization.data(withJSONObject: map) else { return }
    var add = base
    add[kSecValueData as String] = data
    add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    SecItemAdd(add as CFDictionary, nil)
  }
}
