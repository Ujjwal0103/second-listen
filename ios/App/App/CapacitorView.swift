import SwiftUI
import Capacitor

/// Capacitor auto-discovers plugins that ship as Swift packages, but a plugin
/// that lives in the app target has to be registered by hand. `capacitorDidLoad`
/// runs after the bridge exists and before the web view loads, which is the
/// right moment to add ours.
///
/// Note: `registerPluginType` is a no-op here — it starts with
/// `if autoRegisterPlugins { return }`, and auto-registration is on because the
/// Capacitor plugins come in via Swift Package Manager. `registerPluginInstance`
/// carries no such guard, so that is the one that actually works.
public class AppBridgeViewController: CAPBridgeViewController {
    open override func capacitorDidLoad() {
        bridge?.registerPluginInstance(SpeechPlugin())
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        AppBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
