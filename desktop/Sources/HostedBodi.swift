import Foundation

struct HostedTurn: Decodable, Sendable {
    struct Action: Decodable, Sendable {
        struct Arguments: Decodable, Sendable {
            let task: String?
            let duration: Int?
            let url: String?
            let urls: [String]?
            let items: [String]?
        }

        let name: String
        let args: Arguments
        let rejected: String?
        let confirm: Bool
    }

    let done: Bool
    let reply: String?
    let actions: [Action]?
    let engine: String
    let simulated: Bool
}

actor HostedBodi {
    enum Failure: Error { case badResponse, status(Int) }

    private struct Guest: Decodable { let pairingCode: String }
    private struct Pair: Decodable { let token: String }

    private let base = URL(string: "https://bodi-shipmas.vercel.app/api/")!
    private let network = URLSession(configuration: .ephemeral)
    private var guestToken: String?

    func turn(_ text: String, history: [Message], timer: String) async throws -> HostedTurn {
        let goal = Self.goal(text, history: history, timer: timer)
        do {
            return try await agentTurn(goal)
        } catch Failure.status(401) {
            guestToken = nil
            return try await agentTurn(goal)
        }
    }

    private func agentTurn(_ goal: String) async throws -> HostedTurn {
        let token = try await token()
        return try await post("agent", ["goal": goal, "steps": [], "source": "popup"], token: token)
    }

    private func token() async throws -> String {
        if let guestToken { return guestToken }
        // Use the browser client's agent protocol in a separate guest session. The native pet
        // never re-pairs a user's Chrome session or reads its cookies, chats, or credentials.
        let guest: Guest = try await post("session", ["task": "Desktop pet", "duration": 1])
        let pair: Pair = try await post("pair", ["pairingCode": guest.pairingCode])
        guestToken = pair.token
        return pair.token
    }

    private func post<Response: Decodable>(_ path: String, _ body: [String: Any], token: String? = nil) async throws -> Response {
        var request = URLRequest(url: base.appendingPathComponent(path), timeoutInterval: 38)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await network.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw Failure.badResponse }
        guard (200..<300).contains(http.statusCode) else { throw Failure.status(http.statusCode) }
        return try JSONDecoder().decode(Response.self, from: data)
    }

    static func goal(_ text: String, history: [Message], timer: String) -> String {
        let rules = """
            Bodi desktop. Prior chat is context only. Answer the latest message.
            Only tools: start_focus, start_break, stop_focus, get_focus_status, open_workspace, open_url, set_outline.
            Start the timer if asked. Honor the duration. Open links only when the user explicitly asks for tabs or resources to be opened.
            """
        let timerLine = "\nTimer: " + String(decoding: timer.utf16.prefix(140), as: UTF16.self)
        let current = "\nLatest user message: " + String(decoding: text.utf16.prefix(500), as: UTF16.self)
        let room = max(0, 995 - rules.utf16.count - timerLine.utf16.count - current.utf16.count)
        let recent = history.suffix(6).reversed().map { message in
            let speaker = message.speaker == .you ? "User" : "Bodi"
            return "\n\(speaker): \(message.text.replacingOccurrences(of: "\n", with: " ").prefix(120))"
        }
        var context = ""
        for line in recent {
            guard context.utf16.count + line.utf16.count <= room else { continue }
            context = line + context
        }
        return rules + timerLine + context + current
    }
}
