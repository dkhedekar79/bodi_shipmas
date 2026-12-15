import AppKit
import SwiftUI

private let ink = Color(red: 0.065, green: 0.087, blue: 0.14)
private let cream = Color(red: 1, green: 0.84, blue: 0.62)
private let muted = Color(red: 0.65, green: 0.70, blue: 0.79)
private let petArt = Dictionary(uniqueKeysWithValues: ["watch", "amused", "focus", "proud", "celebrate", "sleepy"].compactMap { name in
    Bundle.main.url(forResource: name, withExtension: "png")
        .flatMap { NSImage(contentsOf: $0) }.map { (name, $0) }
})

private struct Portrait: View {
    let mood: Mood

    var body: some View {
        if let image = petArt[mood.rawValue] {
            Image(nsImage: image).resizable().scaledToFit().accessibilityHidden(true)
        }
    }
}

struct PetView: View {
    let companion: Companion
    let toggleChat: () -> Void
    let drag: (CGSize, Bool) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var hovering = false
    @State private var dragged = false

    var body: some View {
        VStack(spacing: 5) {
            TimelineView(.animation(minimumInterval: 1.0 / 30, paused: reduceMotion)) { timeline in
                mascot(at: timeline.date)
            }
            .frame(width: 126, height: 105)

            HStack(spacing: 5) {
                Image(systemName: companion.chatOpen ? "chevron.down" : "bubble.left")
                    .font(.system(size: 10, weight: .semibold))
                if let end = companion.deadline {
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        let seconds = max(0, Int(ceil(end.timeIntervalSince(context.date))))
                        Text(String(format: "%d:%02d", seconds / 60, seconds % 60)).monospacedDigit()
                            .accessibilityLabel("\(seconds / 60) minutes \(seconds % 60) seconds left")
                    }
                } else {
                    Text(companion.chatOpen ? "Close" : "Chat")
                }
            }
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(hovering ? cream : .white.opacity(0.9))
            .padding(.horizontal, 11).frame(height: 25)
            .background(ink.opacity(0.96), in: Capsule())
            .overlay { Capsule().strokeBorder(.white.opacity(hovering ? 0.29 : 0.14)) }
        }
        .padding(.vertical, 4)
        .frame(width: 136, height: 146)
        .contentShape(Rectangle())
        .onHover { hovering = $0 }
        .gesture(DragGesture(minimumDistance: 0, coordinateSpace: .global)
            .onChanged { value in
                if !dragged && hypot(value.translation.width, value.translation.height) > 5 { dragged = true }
                if dragged { drag(value.translation, false) }
            }
            .onEnded { value in
                if dragged || hypot(value.translation.width, value.translation.height) > 5 {
                    drag(value.translation, true)
                } else {
                    toggleChat()
                }
                dragged = false
            })
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(companion.chatOpen ? "Close Bodi chat" : "Chat with Bodi")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, toggleChat)
    }

    private func mascot(at date: Date) -> some View {
        let time = date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 86400)
        let phase = date.timeIntervalSince(companion.reactionStart)
        let animationTime = 0.70
        let pulse = reduceMotion || !(0..<animationTime).contains(phase) ? 0 :
            sin(.pi * phase / animationTime) * exp(-1.2 * phase)
        let floating = reduceMotion ? 0 : sin(time * 2.3) * (companion.thinking ? 2.8 : 1.8)
        let hoveringPose = hovering && companion.mood == .watch ? Mood.amused : companion.mood
        return ZStack(alignment: .bottom) {
            Ellipse()
                .fill(.black.opacity(0.42 - pulse * 0.2))
                .frame(width: 65 - pulse * 13, height: 8)
                .blur(radius: 4)
                .offset(y: 1)

            Portrait(mood: hoveringPose)
                .frame(width: 107, height: 107)
                .shadow(color: .black.opacity(0.36), radius: 6, x: 0, y: 4)
                .id(hoveringPose)
                .transition(.opacity)
                .scaleEffect(x: 1 - 0.045 * pulse, y: 1 + 0.12 * pulse, anchor: .bottom)
                .rotationEffect(.degrees(reduceMotion ? 0 : sin(time * 1.35) * 1.65 + (hovering ? -3 : 0) + pulse * 7), anchor: .bottom)
                .offset(y: floating - pulse * 14)

            if pulse > 0 && (companion.mood == .proud || companion.mood == .celebrate) {
                ForEach(0..<3) { index in
                    let side = index == 1 ? -1.0 : 1.0
                    Image(systemName: "sparkle")
                        .font(.system(size: 11 - Double(index) * 1.5))
                        .foregroundStyle(index == 1 ? Color.cyan : cream)
                        .scaleEffect(0.4 + pulse)
                        .opacity(min(1, pulse * 2))
                        .offset(x: side * (29 + pulse * 24), y: -65 - Double(index) * 7 - pulse * 14)
                }
            }
        }
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: hoveringPose)
    }
}

private struct PanelBackground: View {
    let radius: CGFloat

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        shape.fill(ink.opacity(0.98))
            .overlay {
                shape.fill(.linearGradient(colors: [Color(red: 0.18, green: 0.24, blue: 0.36).opacity(0.57), .clear],
                                           startPoint: .topLeading, endPoint: .bottomTrailing))
            }
            .overlay { shape.strokeBorder(.white.opacity(0.14)) }
    }
}

struct ChatView: View {
    @Bindable var companion: Companion
    let close: () -> Void
    @FocusState private var composerFocused: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 0) {
            header
            Rectangle().fill(.white.opacity(0.08)).frame(height: 1)
            transcript
            if companion.messages.count == 1 {
                HStack(spacing: 6) {
                    suggestion("10 min focus", icon: "timer", message: "Focus 10")
                    suggestion("Plan my next step", icon: "sparkle", message: "Help me plan my next step")
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 13).padding(.bottom, 9)
            }
            composer
        }
        .frame(width: 332, height: 315)
        .background(PanelBackground(radius: 23))
        .padding(10)
        .environment(\.colorScheme, .dark)
        .task(id: companion.focusRequest) {
            guard companion.chatOpen else { return }
            composerFocused = true
        }
        .onExitCommand(perform: close)
    }

    private var header: some View {
        HStack(spacing: 8) {
            Portrait(mood: companion.thinking ? .focus : .watch)
                .frame(width: 34, height: 34)
                .background(.white.opacity(0.045), in: RoundedRectangle(cornerRadius: 11))
            VStack(alignment: .leading, spacing: 2) {
                Text("Bodi").font(.system(size: 15, weight: .semibold)).foregroundStyle(.white)
                HStack(spacing: 5) {
                    Circle().fill(companion.connectionLabel == "Offline" ? muted : cream).frame(width: 4, height: 4)
                    Text(companion.connectionLabel)
                        .font(.system(size: 10, weight: .medium)).foregroundStyle(muted)
                }
            }
            Spacer()
            if companion.dashboardLinked {
                Label(companion.dashboardLabel, systemImage: companion.dashboardOnline ? "link" : "arrow.clockwise")
                    .font(.system(size: 9, weight: .medium)).foregroundStyle(muted)
                    .help(companion.workspaceName ?? companion.dashboardLabel)
            } else {
                Button(action: companion.connectDashboard) {
                    Text(companion.dashboardLabel).font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(cream).padding(.horizontal, 8).padding(.vertical, 5)
                        .background(cream.opacity(0.09), in: Capsule())
                }
                .buttonStyle(.plain)
            }
            Button(action: close) {
                Image(systemName: "xmark").font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(muted)
                    .frame(width: 26, height: 26).background(.white.opacity(0.065), in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Close chat")
        }
        .padding(.horizontal, 13).padding(.vertical, 10)
    }

    private var transcript: some View {
        ScrollViewReader { scroll in
            ScrollView {
                VStack(alignment: .leading, spacing: 9) {
                    ForEach(companion.messages) { message in
                        row(message)
                    }
                    if companion.thinking {
                        HStack(spacing: 4) {
                            ForEach(0..<3) { index in
                                Circle().fill(cream).frame(width: 4, height: 4)
                                    .phaseAnimator(reduceMotion ? [0.7] : [0.4, 1]) { dot, phase in
                                        dot.opacity(phase).offset(y: -2 * phase)
                                    } animation: { _ in
                                        .easeInOut(duration: 0.55).delay(Double(index) * 0.13)
                                    }
                            }
                        }
                        .padding(.vertical, 8).padding(.leading, 9)
                        .accessibilityLabel("Bodi is thinking")
                    }
                    Color.clear.frame(height: 1).id("latest")
                }
                .padding(.horizontal, 13).padding(.vertical, 10)
            }
            .defaultScrollAnchor(.bottom)
            .defaultScrollAnchor(.top, for: .alignment)
            .onChange(of: companion.messages.last?.id) { _, _ in scrollToLatest(scroll) }
            .onChange(of: companion.thinking) { _, _ in scrollToLatest(scroll) }
        }
    }

    private func scrollToLatest(_ scroll: ScrollViewProxy) {
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.22)) { scroll.scrollTo("latest", anchor: .bottom) }
    }

    private func row(_ message: Message) -> some View {
        let mine = message.speaker == .you
        return Text(message.text)
            .font(.system(size: 13))
            .foregroundStyle(mine ? ink : .white.opacity(0.94))
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 10).padding(.vertical, 8)
            .background(mine ? cream : .white.opacity(0.075), in: RoundedRectangle(cornerRadius: 12))
            .frame(maxWidth: 268, alignment: mine ? .trailing : .leading)
            .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
            .accessibilityLabel("\(mine ? "You" : "Bodi"): \(message.text)")
    }

    private func suggestion(_ title: String, icon: String, message: String) -> some View {
        Button {
            companion.send(message)
        } label: {
            Label(title, systemImage: icon)
                .font(.system(size: 10, weight: .semibold)).foregroundStyle(cream)
                .padding(.horizontal, 8).padding(.vertical, 6)
                .background(cream.opacity(0.07), in: Capsule())
                .overlay { Capsule().strokeBorder(cream.opacity(0.16)) }
        }
        .buttonStyle(.plain).disabled(companion.thinking)
    }

    private var composer: some View {
        HStack(spacing: 7) {
            TextField("Message Bodi…", text: $companion.draft)
                .textFieldStyle(.plain).font(.system(size: 13)).foregroundStyle(.white)
                .focused($composerFocused)
                .onSubmit(companion.sendDraft)
                .accessibilityLabel("Message Bodi")
            Button(action: companion.sendDraft) {
                Image(systemName: "arrow.up")
                    .font(.system(size: 12, weight: .bold))
                    .frame(width: 27, height: 27)
                    .foregroundStyle(ink)
                    .background(cream.opacity(canSend ? 1 : 0.4), in: Circle())
            }
            .buttonStyle(.plain).disabled(!canSend).accessibilityLabel("Send message")
        }
        .padding(.leading, 11).padding(.trailing, 5).padding(.vertical, 5)
        .background(.black.opacity(0.24), in: Capsule())
        .overlay { Capsule().strokeBorder(.white.opacity(composerFocused ? 0.22 : 0.12)) }
        .padding(.horizontal, 12).padding(.bottom, 12)
    }

    private var canSend: Bool {
        !companion.thinking && !companion.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

struct NoteView: View {
    let message: String
    let openChat: () -> Void

    var body: some View {
        Button(action: openChat) {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: "sparkle").font(.system(size: 12)).foregroundStyle(cream).padding(.top, 1)
                Text(message).font(.system(size: 12, weight: .medium))
                    .lineLimit(3).foregroundStyle(.white)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 12).padding(.vertical, 10)
            .background(PanelBackground(radius: 15))
        }
        .buttonStyle(.plain)
        .frame(width: 218)
        .padding(8)
        .accessibilityLabel("Bodi: \(message). Open chat.")
    }
}
