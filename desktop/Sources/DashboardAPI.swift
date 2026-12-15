import CryptoKit
import Foundation
import Security

struct DashboardState: Decodable, Sendable {
    struct Session: Decodable, Sendable {
        let task: String
        let status: String
        let endsAt: String

        var deadline: Date? {
            guard status == "active" || status == "break" else { return nil }
            let format = ISO8601DateFormatter()
            format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let parsed = format.date(from: endsAt) { return parsed }
            format.formatOptions = [.withInternetDateTime]
            return format.date(from: endsAt)
        }
    }

    let session: Session
    let workspaceName: String?
    let commandId: String?
    let commandStatus: String?
}

enum DashboardTimer {
    case start(task: String, minutes: Int)
    case pause(minutes: Int)
    case stop

    var request: [String: Any] {
        switch self {
        case let .start(task, minutes): ["type": "start_focus", "payload": ["task": task, "duration": minutes]]
        case let .pause(minutes): ["type": "start_break", "payload": ["duration": minutes]]
        case .stop: ["type": "stop_focus"]
        }
    }
}

struct DashboardAPI: Sendable {
    enum Failure: Error { case response(Int), transport, chromeRejected, chromePending }

    private let network = URLSession(configuration: .ephemeral)
    private static let origin: URL = {
        if let override = ProcessInfo.processInfo.environment["BODI_DASHBOARD_URL"],
           let url = URL(string: override), url.scheme == "http", url.host == "127.0.0.1" {
            return url
        }
        return URL(string: "https://bodi-shipmas.vercel.app")!
    }()

    static func makeLink() -> (secret: String, code: String, url: URL)? {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
        let secret = "bd_" + Data(bytes).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        let challenge = SHA256.hash(data: Data(secret.utf8)).map { String(format: "%02x", $0) }.joined()
        let code = "\(challenge.prefix(4))-\(challenge.dropFirst(4).prefix(4))".uppercased()
        var url = URLComponents(url: origin.appendingPathComponent("desktop-link"), resolvingAgainstBaseURL: false)!
        url.fragment = challenge
        return (secret, code, url.url!)
    }

    func snapshot(secret: String, command: String? = nil) async throws -> DashboardState {
        try JSONDecoder().decode(DashboardState.self, from: await request(secret: secret, command: command))
    }

    func change(_ change: DashboardTimer, secret: String) async throws -> DashboardState {
        let first = try JSONDecoder().decode(DashboardState.self, from: await request(
            secret: secret, method: "POST", body: JSONSerialization.data(withJSONObject: change.request)
        ))
        guard let command = first.commandId else { return first }
        let waitUntil = Date().addingTimeInterval(35)
        while Date() < waitUntil {
            try await Task.sleep(for: .seconds(1.5))
            let state = try await snapshot(secret: secret, command: command)
            if state.commandStatus == "executed" { return state }
            if state.commandStatus == "failed" { throw Failure.chromeRejected }
        }
        throw Failure.chromePending
    }

    func disconnect(secret: String) async throws {
        _ = try await request(secret: secret, method: "DELETE")
    }

    private func request(secret: String, method: String = "GET", body: Data? = nil, command: String? = nil) async throws -> Data {
        var endpoint = URLComponents(url: Self.origin.appendingPathComponent("api/desktop"), resolvingAgainstBaseURL: false)!
        if let command { endpoint.queryItems = [URLQueryItem(name: "command", value: command)] }
        var request = URLRequest(url: endpoint.url!, timeoutInterval: 12)
        request.httpMethod = method
        request.setValue("Bearer \(secret)", forHTTPHeaderField: "Authorization")
        if let body { request.setValue("application/json", forHTTPHeaderField: "Content-Type"); request.httpBody = body }
        let (data, response) = try await network.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw Failure.transport }
        guard (200..<300).contains(http.statusCode) else { throw Failure.response(http.statusCode) }
        return data
    }

    private static var keychainItem: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "app.usebodi.desktop-pet.workspace",
            kSecAttrAccount as String: origin.absoluteString,
        ]
    }

    static func savedSecret() -> String? {
        var query = keychainItem
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func save(_ secret: String) -> Bool {
        let data = Data(secret.utf8)
        let updated = SecItemUpdate(keychainItem as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if updated == errSecSuccess { return true }
        guard updated == errSecItemNotFound else { return false }
        var query = keychainItem
        query[kSecValueData as String] = data
        return SecItemAdd(query as CFDictionary, nil) == errSecSuccess
    }

    static func forget() {
        SecItemDelete(keychainItem as CFDictionary)
    }
}
