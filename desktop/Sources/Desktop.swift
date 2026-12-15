import AppKit
import SwiftUI

@MainActor
private final class FloatingPanel: NSPanel {
    var takesKeyboard = false
    var onEscape: (() -> Void)?

    override var canBecomeKey: Bool { takesKeyboard }
    override var canBecomeMain: Bool { false }

    override func cancelOperation(_ sender: Any?) { onEscape?() }
}

private final class FirstClickHost<Content: View>: NSHostingView<Content> {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

@MainActor
final class Desktop: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let companion = Companion()
    private let pet = Desktop.panel(size: NSSize(width: 136, height: 146))
    private let chat = Desktop.panel(size: NSSize(width: 352, height: 335), keyboard: true)
    private let note = Desktop.panel(size: NSSize(width: 234, height: 85))
    private var statusItem: NSStatusItem?
    private var visibilityItem: NSMenuItem?
    private var dragOrigin: NSPoint?
    private var mouseOrigin: NSPoint?
    private var hideNote: Task<Void, Never>?
    private var noteHeight: CGFloat = 85
    private var pendingControl: String?
    private var ready = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        pet.title = "Bodi Pet"
        pet.contentView = FirstClickHost(rootView: PetView(companion: companion, toggleChat: { [weak self] in
            self?.toggleChat()
        }, drag: { [weak self] translation, ended in
            self?.movePet(initialTranslation: translation, ended: ended)
        }))
        chat.title = "Chat with Bodi"
        chat.contentView = FirstClickHost(rootView: ChatView(companion: companion, close: { [weak self] in self?.closeChat() }))
        chat.onEscape = { [weak self] in self?.closeChat() }
        note.title = "Message from Bodi"
        companion.onMessage = { [weak self] message in self?.showNote(message) }

        installMenu()
        companion.resumeDashboard()
        restorePosition()
        pet.orderFrontRegardless()
        ready = true
        if let pendingControl {
            self.pendingControl = nil
            applyControl(pendingControl)
            return
        }
        if !UserDefaults.standard.bool(forKey: "welcomed") {
            UserDefaults.standard.set(true, forKey: "welcomed")
            showNote("Hey, I’m Bodi! Click me to chat, or drag me somewhere comfy.")
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls {
            guard url.scheme == "bodipet", url.user == nil, url.password == nil,
                  url.port == nil, url.path.isEmpty, url.query == nil, url.fragment == nil else { continue }
            guard let control = url.host, control == "show" || control == "hide" else { continue }
            if ready { applyControl(control) }
            else { pendingControl = control }
        }
    }

    private func applyControl(_ control: String) {
        if control == "show" { openChat() }
        else if pet.isVisible { togglePet() }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !pet.isVisible { togglePet() }
        openChat()
        return false
    }

    func applicationDidChangeScreenParameters(_ notification: Notification) {
        restorePosition()
        placeBubbles()
    }

    private static func panel(size: NSSize, keyboard: Bool = false) -> FloatingPanel {
        let panel = FloatingPanel(
            contentRect: NSRect(origin: .zero, size: size),
            styleMask: keyboard ? [.borderless] : [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: true
        )
        panel.takesKeyboard = keyboard
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = keyboard
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        return panel
    }

    private var screenFrame: NSRect {
        let center = NSPoint(x: pet.frame.midX, y: pet.frame.midY)
        return NSScreen.screens.first(where: { $0.frame.contains(center) })?.visibleFrame
            ?? NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1024, height: 768)
    }

    private func restorePosition() {
        let stored = UserDefaults.standard.string(forKey: "petPosition").map(NSPointFromString)
        let size = pet.frame.size
        let screen = NSScreen.screens.first { screen in
            stored.map { screen.frame.contains(NSPoint(x: $0.x + size.width / 2, y: $0.y + size.height / 2)) } ?? false
        } ?? NSScreen.main
        guard let visible = screen?.visibleFrame else { return }
        let fallback = NSPoint(x: visible.maxX - size.width - 25, y: visible.minY + 22)
        let center = NSPoint(x: (stored ?? fallback).x + size.width / 2, y: (stored ?? fallback).y + size.height / 2)
        let origin = visible.insetBy(dx: -size.width / 2, dy: -size.height / 2).contains(center) ? stored ?? fallback : fallback
        pet.setFrameOrigin(clamp(origin, size: size, to: visible))
    }

    private func movePet(initialTranslation: CGSize, ended: Bool) {
        let mouse = NSEvent.mouseLocation
        let start = dragOrigin ?? pet.frame.origin
        let pointerStart = mouseOrigin ?? NSPoint(x: mouse.x - initialTranslation.width, y: mouse.y + initialTranslation.height)
        dragOrigin = start
        mouseOrigin = pointerStart
        pet.setFrameOrigin(NSPoint(x: start.x + mouse.x - pointerStart.x, y: start.y + mouse.y - pointerStart.y))
        placeBubbles()

        if ended {
            let point = clamp(pet.frame.origin, size: pet.frame.size, to: screenFrame)
            pet.setFrameOrigin(point)
            placeBubbles()
            UserDefaults.standard.set(NSStringFromPoint(point), forKey: "petPosition")
            dragOrigin = nil
            mouseOrigin = nil
        }
    }

    private func clamp(_ origin: NSPoint, size: NSSize, to frame: NSRect) -> NSPoint {
        let margin: CGFloat = 5
        return NSPoint(
            x: max(frame.minX + margin, min(origin.x, frame.maxX - size.width - margin)),
            y: max(frame.minY + margin, min(origin.y, frame.maxY - size.height - margin))
        )
    }

    private func placeBubbles() {
        let anchor = pet.frame
        let frame = screenFrame
        for (panel, size) in [(chat, chat.frame.size), (note, NSSize(width: 234, height: noteHeight))] {
            let above = anchor.maxY - 12
            let below = anchor.minY - size.height + 2
            let side = anchor.midX > frame.midX ? anchor.minX - size.width + 4 : anchor.maxX - 4
            let y = above + size.height <= frame.maxY ? above : below
            let origin = y >= frame.minY
                ? NSPoint(x: anchor.midX - size.width / 2, y: y)
                : NSPoint(x: side, y: anchor.midY - size.height / 2)
            panel.setFrame(NSRect(origin: clamp(origin, size: size, to: frame), size: size), display: false)
        }
    }

    private func toggleChat() { companion.chatOpen ? closeChat() : openChat() }

    @objc private func openChat() {
        if !pet.isVisible { togglePet() }
        dismissNote()
        if !companion.thinking { companion.react(.amused) }
        companion.chatOpen = true
        companion.focusRequest += 1
        placeBubbles()
        NSApp.activate()
        chat.makeKeyAndOrderFront(nil)
        fadeIn(chat)
    }

    private func closeChat() {
        guard companion.chatOpen else { return }
        companion.chatOpen = false
        chat.orderOut(nil)
        if !companion.thinking { companion.react(.watch) }
    }

    private func showNote(_ message: String) {
        guard !companion.chatOpen, pet.isVisible else { return }
        dismissNote()
        let host = FirstClickHost(rootView: NoteView(message: message, openChat: { [weak self] in self?.openChat() }))
        note.contentView = host
        noteHeight = ceil(host.fittingSize.height)
        placeBubbles()
        note.orderFrontRegardless()
        fadeIn(note)
        hideNote = Task {
            try? await Task.sleep(for: .seconds(8))
            guard !Task.isCancelled else { return }
            note.orderOut(nil)
        }
    }

    private func dismissNote() {
        hideNote?.cancel()
        note.orderOut(nil)
    }

    private func fadeIn(_ panel: NSPanel) {
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {
            panel.alphaValue = 1
            return
        }
        panel.alphaValue = 0
        NSAnimationContext.runAnimationGroup { animation in
            animation.duration = 0.18
            panel.animator().alphaValue = 1
        }
    }

    private func installMenu() {
        let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        status.button?.image = NSImage(systemSymbolName: "headphones", accessibilityDescription: "Bodi Pet")
        status.button?.toolTip = "Bodi Pet"
        let menu = NSMenu()
        let open = NSMenuItem(title: "Chat with Bodi", action: #selector(openChat), keyEquivalent: "")
        open.target = self
        menu.addItem(open)
        let visible = NSMenuItem(title: "Hide Bodi", action: #selector(togglePet), keyEquivalent: "")
        visible.target = self
        menu.addItem(visible)
        menu.addItem(.separator())
        let connect = NSMenuItem(title: "Connect dashboard", action: #selector(toggleDashboardLink), keyEquivalent: "")
        connect.identifier = NSUserInterfaceItemIdentifier("dashboard")
        connect.target = self
        menu.addItem(connect)
        menu.addItem(.separator())
        menu.delegate = self
        menu.addItem(withTitle: "Quit Bodi Pet", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        status.menu = menu
        statusItem = status
        visibilityItem = visible
    }

    func menuWillOpen(_ menu: NSMenu) {
        menu.items.first { $0.identifier?.rawValue == "dashboard" }?.title = companion.dashboardLinked
            ? "Disconnect dashboard" : "Connect dashboard"
    }

    @objc private func toggleDashboardLink() {
        if companion.dashboardLinked {
            companion.disconnectDashboard()
        } else {
            openChat()
            companion.connectDashboard()
        }
    }

    @objc private func togglePet() {
        if pet.isVisible {
            closeChat()
            dismissNote()
            pet.orderOut(nil)
        } else {
            restorePosition()
            pet.orderFrontRegardless()
        }
        visibilityItem?.title = pet.isVisible ? "Hide Bodi" : "Show Bodi"
    }
}

@main
struct BodiPet {
    @MainActor static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let desktop = Desktop()
        app.delegate = desktop
        withExtendedLifetime(desktop) { app.run() }
    }
}
