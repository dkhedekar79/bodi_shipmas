import AppKit
import Foundation
import Observation

enum Mood: String {
    case watch, amused, focus, proud, celebrate, sleepy
}

struct Message: Identifiable, Sendable {
    enum Speaker: String, Codable { case you, bodi }
    var id = UUID()
    let speaker: Speaker
    let text: String
}

@MainActor @Observable
final class Companion {
    private(set) var messages = [Message(speaker: .bodi, text: "Hey, I’m Bodi. What are we working on today?")]
    private(set) var thinking = false
    private(set) var mood = Mood.watch
    private(set) var reactionStart = Date.distantPast
    private(set) var deadline: Date?
    private(set) var timerLabel = "Focus"
    private(set) var focusTask: String?
    private(set) var connectionLabel = "Hosted chat"
    private(set) var dashboardLinked = false
    private(set) var dashboardOnline = false
    private(set) var linkCode: String?
    private(set) var workspaceName: String?
    var draft = ""
    var chatOpen = false
    var focusRequest = 0
    @ObservationIgnored var onMessage: ((String) -> Void)?
    @ObservationIgnored private var timer: Task<Void, Never>?
    @ObservationIgnored private var settle: Task<Void, Never>?

    @ObservationIgnored private let hosted = HostedBodi()
    @ObservationIgnored private let dashboard = DashboardAPI()
    @ObservationIgnored private var dashboardSecret: String?
    @ObservationIgnored private var linkTask: Task<Void, Never>?
    @ObservationIgnored private var syncTask: Task<Void, Never>?
    @ObservationIgnored private var timerRevision = 0
    @ObservationIgnored private var changingSharedTimer = false

    var dashboardLabel: String {
        if let linkCode { return "Link code \(linkCode)" }
        if dashboardLinked { return dashboardOnline ? "Dashboard synced" : "Reconnecting…" }
        return "Connect dashboard"
    }

    func react(_ pose: Mood, for seconds: Double = 2.5) {
        settle?.cancel()
        reactionStart = .now
        mood = pose
        settle = Task {
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            mood = thinking ? .focus : .watch
        }
    }

    func sendDraft() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !thinking else { return }
        draft = ""
        send(text)
    }

    func send(_ raw: String) {
        guard !thinking else { return }
        let text = String(raw.prefix(500))
        let context = Array(messages.suffix(8))
        append(.you, text)
        settle?.cancel()
        reactionStart = .now
        thinking = true
        mood = .focus
        let timerContext = deadline.map { end in
            "\(timerLabel), \(remaining(until: end)) seconds left. Task: \(focusTask ?? "Focus session")."
        } ?? "No timer running. Last focus task: \(focusTask ?? "none")."
        Task {
            defer { thinking = false }
            if await command(text) { return }
            do {
                let turn = try await hosted.turn(text, history: context, timer: timerContext)
                connectionLabel = turn.engine == "elevenlabs" && !turn.simulated ? "ElevenLabs"
                    : (turn.simulated ? "Local timers available" : "Hosted backup")
                if await apply(turn, request: text) { return }
                if await startRequestedFocus(text) { return }
                if !turn.simulated, let response = turn.reply, !response.isEmpty {
                    reply(String(response.prefix(900)))
                } else {
                    reply(turn.simulated
                        ? "My chat provider is offline just now. I can still start or stop a timer."
                        : "I couldn’t carry out that request from the desktop pet.", mood: .sleepy)
                }
            } catch {
                connectionLabel = "Offline"
                if await startRequestedFocus(text) { return }
                reply("I couldn’t reach Bodi’s chat service. Timers still work here.", mood: .sleepy)
            }
        }
    }

    private func apply(_ turn: HostedTurn, request: String) async -> Bool {
        guard !turn.simulated, let actions = turn.actions else { return false }
        var updates: [String] = []
        var outline: [String] = []
        var appliedTimerAction = false

        for action in actions where action.rejected == nil && !action.confirm {
            switch action.name {
            case "start_focus" where !appliedTimerAction:
                guard let minutes = action.args.duration, (1...90).contains(minutes) else { continue }
                let task = action.args.task.map { String($0.trimmingCharacters(in: .whitespacesAndNewlines).prefix(120)) }
                updates.append(await changeTimer(.start(task: task.flatMap { $0.isEmpty ? nil : $0 } ?? focusTask ?? "Focus session", minutes: minutes)))
                appliedTimerAction = true
            case "start_break" where !appliedTimerAction:
                guard let minutes = action.args.duration, (1...30).contains(minutes) else { continue }
                updates.append(await changeTimer(.pause(minutes: minutes)))
                appliedTimerAction = true
            case "stop_focus" where !appliedTimerAction:
                updates.append(await changeTimer(.stop))
                appliedTimerAction = true
            case "get_focus_status" where !appliedTimerAction:
                updates.append(timerStatus())
            case "set_outline":
                outline = Array((action.args.items ?? []).prefix(3))
            default:
                continue
            }
        }

        // Opening a browser is a separate side effect. Earlier conversation and model output
        // can supply links, but only a request to open or set up resources authorizes this step.
        if Self.requestsOpening(request) {
            let links = actions.filter { $0.rejected == nil && !$0.confirm }.flatMap { action -> [String] in
                switch action.name {
                case "open_url": action.args.url.map { [$0] } ?? []
                case "open_workspace": action.args.urls ?? []
                default: []
                }
            }
            var tried = Set<URL>()
            var opened = 0
            for link in links {
                guard let url = Self.studyURL(link, request: request), tried.count < 3, tried.insert(url).inserted else { continue }
                let configuration = NSWorkspace.OpenConfiguration()
                configuration.activates = false
                if (try? await NSWorkspace.shared.open(url, configuration: configuration)) != nil { opened += 1 }
            }
            if opened > 0 { updates.append(opened == 1 ? "Opened one study resource." : "Opened \(opened) study resources.") }
        }
        if !outline.isEmpty {
            updates.append(outline.map { "• " + String($0.prefix(100)) }.joined(separator: "\n"))
        }
        guard !updates.isEmpty else { return false }
        reply(updates.joined(separator: "\n"), mood: appliedTimerAction ? .amused : .proud)
        return true
    }

    private static func requestsOpening(_ request: String) -> Bool {
        let text = request.lowercased()
        guard text.firstMatch(of: /\b(?:don't|do not|dont|never|without|how (?:do|can|should) i)\b/) == nil else { return false }
        return text.firstMatch(of: /\b(?:open|pull up|bring up)\b(?!\s+(?:(?:up|a|the|my|new)\s+)*(?:(?:study|focus)\s+)?(?:session|lock[ -]?in|timer)\b)/) != nil
    }

    private static func studyURL(_ raw: String, request: String) -> URL? {
        guard raw.count <= 300, let link = URLComponents(string: raw),
              link.scheme == "https", link.port == nil, link.user == nil, link.password == nil,
              let host = link.host?.lowercased(), host.contains("."), !host.hasSuffix(".new") else { return nil }
        let trusted = ["en.wikipedia.org", "wikipedia.org", "scholar.google.com", "khanacademy.org",
                       "www.khanacademy.org", "www.mathsgenie.co.uk", "mathsgenie.co.uk",
                       "www.physicsandmathstutor.com", "physicsandmathstutor.com"]
        guard trusted.contains(host) || request.contains(raw) else { return nil }
        return link.url
    }

    private func startRequestedFocus(_ text: String) async -> Bool {
        let input = text.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
        guard let match = input.wholeMatch(of: /(?:please |just )?(?:(?:can|could|would) (?:you|u) )?(?:start|begin|set) (?:me |my |a |the |an )*(?:lock[ -]?in|focus(?: block| session| timer)?|study (?:session|sesh)|timer)(?: for| to)? (\d{1,3}) *(?:m|min(?:ute)?s?)?[.?!]?/),
              let minutes = Int(match.1) else { return false }
        guard (1...90).contains(minutes) else {
            reply("Pick a timer between 1 and 90 minutes.")
            return true
        }
        reply(await changeTimer(.start(task: focusTask ?? "Focus session", minutes: minutes)), mood: .amused)
        return true
    }

    private func append(_ speaker: Message.Speaker, _ text: String) {
        messages.append(Message(speaker: speaker, text: text))
        if messages.count > 60 { messages.removeFirst(messages.count - 60) }
    }

    private func reply(_ text: String, mood: Mood = .proud) {
        append(.bodi, text)
        react(mood)
        onMessage?(text)
    }

    private func remaining(until date: Date) -> Int {
        max(0, Int(ceil(date.timeIntervalSinceNow)))
    }

    private func command(_ text: String) async -> Bool {
        let input = text.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
        if let match = input.wholeMatch(of: /(?:focus|break|start a focus timer for) (\d{1,3})(?: min(?:utes?)?)?[.!]?/) {
            let minutes = Int(match.1) ?? 0
            let isBreak = input.hasPrefix("break")
            let maxMinutes = isBreak ? 30 : 90
            guard (1...maxMinutes).contains(minutes) else {
                reply("Pick a timer between 1 and \(maxMinutes) minutes.")
                return true
            }
            let action: DashboardTimer = isBreak ? .pause(minutes: minutes) : .start(task: focusTask ?? "Focus session", minutes: minutes)
            reply(await changeTimer(action), mood: .amused)
            return true
        }

        switch input {
        case "take a break", "break":
            reply(await changeTimer(.pause(minutes: 5)), mood: .amused)
        case "stop timer", "stop the timer", "cancel timer":
            reply(await changeTimer(.stop))
        case "time left", "how long left", "how long left?", "how much time is left?":
            if let secret = dashboardSecret { await refreshDashboard(secret) }
            reply(timerStatus())
        default:
            return false
        }
        return true
    }

    private func timerStatus() -> String {
        guard let deadline else { return "There’s no timer running." }
        let seconds = remaining(until: deadline)
        let time = seconds < 60 ? "\(seconds) seconds" : "\((seconds + 59) / 60) minutes"
        return "\(time) left on your \(timerLabel.lowercased()) timer."
    }

    private func stopTimer() -> String {
        guard deadline != nil else { return "There’s no timer running." }
        timer?.cancel()
        deadline = nil
        return "Timer stopped."
    }

    private func startTimer(minutes: Int, isBreak: Bool, task: String? = nil) -> String {
        timer?.cancel()
        let end = Date().addingTimeInterval(Double(minutes * 60))
        deadline = end
        timerLabel = isBreak ? "Break" : "Focus"
        if !isBreak, let task, !task.isEmpty { focusTask = task }
        timer = Task {
            while !Task.isCancelled && end > .now {
                try? await Task.sleep(for: .seconds(min(1, end.timeIntervalSinceNow)))
            }
            guard !Task.isCancelled else { return }
            deadline = nil
            reply(isBreak ? "Break’s over. Ready to get back to it?" : "Time’s up! Nice work sticking with it.", mood: .celebrate)
        }
        if isBreak { return "Local break · \(minutes) min. I’ll let you know when it’s time to come back." }
        if let focusTask { return "Local lock-in · \(minutes) min · \(focusTask)" }
        return "Local lock-in · \(minutes) min."
    }
}


extension Companion {
    func resumeDashboard() {
        guard dashboardSecret == nil, let secret = DashboardAPI.savedSecret() else { return }
        dashboardSecret = secret
        dashboardLinked = true
        watchDashboard(secret)
    }

    func connectDashboard() {
        guard !dashboardLinked, let link = DashboardAPI.makeLink() else { return }
        linkTask?.cancel()
        linkCode = link.code
        guard NSWorkspace.shared.open(link.url) else {
            linkCode = nil
            reply("I couldn’t open the dashboard. Try connecting again.")
            return
        }

        linkTask = Task {
            let expires = Date().addingTimeInterval(5 * 60)
            while !Task.isCancelled && Date() < expires {
                do {
                    let state = try await dashboard.snapshot(secret: link.secret)
                    guard !Task.isCancelled else { return }
                    let hadLocalTimer = deadline != nil
                    let saved = DashboardAPI.save(link.secret)
                    dashboardSecret = link.secret
                    dashboardLinked = true
                    linkCode = nil
                    sync(state, announceCompletion: false)
                    watchDashboard(link.secret)
                    reply(hadLocalTimer
                        ? "Dashboard linked. Your next lock-in will run on the dashboard."
                        : "Dashboard linked. Your lock-ins will show there automatically.")
                    if !saved { reply("I’ll keep this link until I quit. macOS couldn’t save it to Keychain.") }
                    return
                } catch DashboardAPI.Failure.response(404) {
                    guard !Task.isCancelled else { return }
                    linkCode = nil
                    reply("This version of the dashboard doesn’t support linking yet.")
                    return
                } catch {
                    try? await Task.sleep(for: .seconds(2))
                }
            }
            guard !Task.isCancelled else { return }
            linkCode = nil
            reply("The link request expired. Choose Connect dashboard to try again.")
        }
    }

    func disconnectDashboard() {
        guard let secret = dashboardSecret, !changingSharedTimer else { return }
        Task {
            do {
                try await dashboard.disconnect(secret: secret)
                clearDashboard()
                reply("Dashboard disconnected.")
            } catch DashboardAPI.Failure.response(401) {
                clearDashboard()
                reply("Dashboard disconnected.")
            } catch {
                reply("I couldn’t disconnect the dashboard. Try again when you’re online.", mood: .sleepy)
            }
        }
    }

    private func clearDashboard() {
        syncTask?.cancel()
        dashboardSecret = nil
        dashboardLinked = false
        dashboardOnline = false
        workspaceName = nil
        deadline = nil
        focusTask = nil
        DashboardAPI.forget()
    }

    private func watchDashboard(_ secret: String) {
        syncTask?.cancel()
        syncTask = Task {
            while !Task.isCancelled {
                await refreshDashboard(secret)
                try? await Task.sleep(for: .seconds(4))
            }
        }
    }

    private func refreshDashboard(_ secret: String) async {
        guard !changingSharedTimer else { return }
        let revision = timerRevision
        do {
            let state = try await dashboard.snapshot(secret: secret)
            guard dashboardSecret == secret, revision == timerRevision, !Task.isCancelled else { return }
            sync(state)
        } catch DashboardAPI.Failure.response(401) {
            guard dashboardSecret == secret, !Task.isCancelled else { return }
            clearDashboard()
            reply("The dashboard link expired. Choose Connect dashboard to reconnect.")
        } catch {
            if dashboardSecret == secret { dashboardOnline = false }
        }
    }

    private func sync(_ state: DashboardState, announceCompletion: Bool = true) {
        let completed = announceCompletion && deadline != nil && state.session.status == "completed"
        let wasBreak = timerLabel == "Break"
        timer?.cancel()
        deadline = state.session.deadline
        timerLabel = state.session.status == "break" ? "Break" : "Focus"
        focusTask = state.session.task == "Getting started" ? nil : state.session.task
        workspaceName = state.workspaceName
        dashboardOnline = true
        if completed {
            reply(wasBreak ? "Break’s over. Ready to get back to it?" : "Time’s up! Nice work sticking with it.", mood: .celebrate)
        }
    }

    private func changeTimer(_ action: DashboardTimer) async -> String {
        guard let secret = dashboardSecret else {
            switch action {
            case let .start(task, minutes): return startTimer(minutes: minutes, isBreak: false, task: task)
            case let .pause(minutes): return startTimer(minutes: minutes, isBreak: true)
            case .stop: return stopTimer()
            }
        }

        changingSharedTimer = true
        timerRevision += 1
        defer { changingSharedTimer = false }
        do {
            let state = try await dashboard.change(action, secret: secret)
            guard dashboardSecret == secret else { return "The dashboard link changed before I could confirm the timer." }
            sync(state, announceCompletion: false)
            switch action {
            case let .start(_, minutes):
                guard state.session.status == "active" else { return "The dashboard didn’t confirm a new lock-in." }
                return "Locked in for \(minutes) min · \(state.session.task). It’s on your dashboard."
            case .pause:
                return state.session.status == "break" ? "Break started on your dashboard." : "The dashboard didn’t confirm a break."
            case .stop:
                return deadline == nil ? "Stopped the dashboard timer." : "The dashboard still shows a timer."
            }
        } catch DashboardAPI.Failure.chromePending {
            return "Chrome hasn’t confirmed the request yet. The dashboard will update when it does."
        } catch DashboardAPI.Failure.chromeRejected {
            return "Chrome couldn’t make that timer change."
        } catch DashboardAPI.Failure.response(401) {
            clearDashboard()
            return "Your dashboard link expired. Reconnect it to change the shared timer."
        } catch {
            dashboardOnline = false
            return "I couldn’t confirm that change on your dashboard. Check the connection and try again."
        }
    }
}
