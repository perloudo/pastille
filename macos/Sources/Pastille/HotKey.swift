// SPDX-License-Identifier: MIT
// The global shortcuts, through Carbon's hot keys: no permission needed. One opens the palette, one
// pastes the second copy (TASK-5); each runs only its own action.

import Carbon
import PastilleKit

final class HotKey {
    private var ref: EventHotKeyRef?
    private var handler: EventHandlerRef?
    private let id: UInt32
    private let action: () -> Void
    static let signature = OSType(0x5041_5354) // "PAST"

    init(id: UInt32 = 1, action: @escaping () -> Void) {
        self.id = id
        self.action = action
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let me = Unmanaged.passUnretained(self).toOpaque()
        // Every hot key's handler sees every press: each runs its action for its own id only, and
        // lets the others' go on to the next handler.
        InstallEventHandler(GetApplicationEventTarget(), { _, event, data in
            guard let data, let event else { return OSStatus(eventNotHandledErr) }
            var pressed = EventHotKeyID()
            let status = GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
                                           nil, MemoryLayout<EventHotKeyID>.size, nil, &pressed)
            let me = Unmanaged<HotKey>.fromOpaque(data).takeUnretainedValue()
            guard status == noErr, pressed.signature == HotKey.signature, pressed.id == me.id else { return OSStatus(eventNotHandledErr) }
            me.action()
            return noErr
        }, 1, &spec, me, &handler)
    }

    deinit {
        if let ref { UnregisterEventHotKey(ref) }
        if let handler { RemoveEventHandler(handler) }
    }

    /// Registers "Cmd+Shift+V" and the like, or nothing for "" (off); the previous one is let go.
    /// False when macOS does not take it: a key not understood, or a shortcut another app holds.
    @discardableResult
    func register(_ accel: String) -> Bool {
        if let ref { UnregisterEventHotKey(ref) }
        ref = nil
        if accel.isEmpty { return true }
        let parts = accel.split(separator: "+").map(String.init)
        guard let key = parts.last, let code = HotKey.keyCodes[key.uppercased()] else {
            Log.error("shortcut \(accel) not understood")
            return false
        }
        var mods: UInt32 = 0
        for p in parts.dropLast() {
            switch p {
            case "Cmd": mods |= UInt32(cmdKey)
            case "Shift": mods |= UInt32(shiftKey)
            case "Alt": mods |= UInt32(optionKey)
            case "Ctrl": mods |= UInt32(controlKey)
            default: break
            }
        }
        let hotKeyID = EventHotKeyID(signature: HotKey.signature, id: id)
        let status = RegisterEventHotKey(UInt32(code), mods, hotKeyID, GetApplicationEventTarget(), 0, &ref)
        if status != noErr {
            Log.error("shortcut \(accel) not registered (\(status))")
            ref = nil
            return false
        }
        return true
    }

    /// A press of the hot key `id`, as the system sends it, for the tests.
    static func debugPress(id: UInt32) {
        var event: EventRef?
        guard CreateEvent(nil, OSType(kEventClassKeyboard), UInt32(kEventHotKeyPressed), 0,
                          EventAttributes(kEventAttributeNone), &event) == noErr, let event else { return }
        defer { ReleaseEvent(event) }
        var pressed = EventHotKeyID(signature: signature, id: id)
        SetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID),
                          MemoryLayout<EventHotKeyID>.size, &pressed)
        SendEventToEventTarget(event, GetApplicationEventTarget())
    }

    private static let keyCodes: [String: Int] = ["P": kVK_ANSI_P, "V": kVK_ANSI_V, "B": kVK_ANSI_B, "2": kVK_ANSI_2]
}
