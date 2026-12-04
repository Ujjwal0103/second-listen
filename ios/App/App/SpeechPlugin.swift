import Foundation
import Capacitor
import Speech

/// On-device transcription for "Around me" microphone recordings.
///
/// Second Listen promises that microphone audio never leaves the phone, and the
/// microphone permission string says so. This plugin therefore refuses to run
/// unless `supportsOnDeviceRecognition` is true and pins
/// `requiresOnDeviceRecognition = true`, so SFSpeechRecognizer can never fall
/// back to Apple's servers. If on-device recognition is unavailable we report
/// that honestly rather than silently uploading the recording.
@objc(SpeechPlugin)
public class SpeechPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SpeechPlugin"
    public let jsName = "Speech"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transcribe", returnType: CAPPluginReturnPromise)
    ]

    private func recognizer() -> SFSpeechRecognizer? {
        SFSpeechRecognizer(locale: Locale(identifier: "en-US")) ?? SFSpeechRecognizer()
    }

    /// Can we transcribe at all, without sending audio anywhere?
    @objc func available(_ call: CAPPluginCall) {
        let rec = recognizer()
        let status = SFSpeechRecognizer.authorizationStatus()
        call.resolve([
            "supported": rec != nil,
            "onDevice": rec?.supportsOnDeviceRecognition ?? false,
            "authorized": status == .authorized,
            "status": String(describing: status)
        ])
    }

    @objc func requestPermission(_ call: CAPPluginCall) {
        SFSpeechRecognizer.requestAuthorization { status in
            DispatchQueue.main.async {
                call.resolve([
                    "authorized": status == .authorized,
                    "status": String(describing: status)
                ])
            }
        }
    }

    @objc func transcribe(_ call: CAPPluginCall) {
        guard var path = call.getString("path"), !path.isEmpty else {
            call.reject("No audio path given"); return
        }
        if path.hasPrefix("file://") { path = String(path.dropFirst(7)) }
        guard let decoded = path.removingPercentEncoding else {
            call.reject("Bad audio path"); return
        }
        let url = URL(fileURLWithPath: decoded)
        guard FileManager.default.fileExists(atPath: url.path) else {
            call.reject("Audio file not found: \(url.path)"); return
        }
        guard SFSpeechRecognizer.authorizationStatus() == .authorized else {
            call.reject("Speech recognition not authorized"); return
        }
        guard let rec = recognizer(), rec.isAvailable else {
            call.reject("Speech recognizer unavailable"); return
        }
        guard rec.supportsOnDeviceRecognition else {
            // Never silently fall back to server recognition: that would upload the recording.
            call.reject("On-device speech recognition is not available on this device")
            return
        }

        let request = SFSpeechURLRecognitionRequest(url: url)
        request.shouldReportPartialResults = false
        request.requiresOnDeviceRecognition = true
        if #available(iOS 16.0, *) { request.addsPunctuation = true }

        var finished = false
        rec.recognitionTask(with: request) { result, error in
            if finished { return }
            if let error = error {
                finished = true
                call.reject("Transcription failed: \(error.localizedDescription)")
                return
            }
            guard let result = result, result.isFinal else { return }
            finished = true

            // Word-level segments carry timestamps; group them into sentences the
            // app can use the same way it uses the scripted episode transcripts.
            let segs = result.bestTranscription.segments
            var sentences: [[String: Any]] = []
            var words: [String] = []
            var start: Double = 0
            var end: Double = 0

            func flush() {
                guard !words.isEmpty else { return }
                sentences.append([
                    "s": start,
                    "e": max(end, start + 0.4),
                    "t": words.joined(separator: " "),
                    "sp": "",
                    "line": sentences.count
                ])
                words = []
            }

            for (i, seg) in segs.enumerated() {
                let text = seg.substring.trimmingCharacters(in: .whitespaces)
                if text.isEmpty { continue }
                if words.isEmpty { start = seg.timestamp }
                words.append(text)
                end = seg.timestamp + seg.duration

                let endsSentence = text.range(of: "[.!?]$", options: .regularExpression) != nil
                let gapNext: Double = i + 1 < segs.count ? segs[i + 1].timestamp - end : 0
                // Break on punctuation, a clear pause, or an over-long run.
                if endsSentence || gapNext > 0.8 || words.count >= 18 { flush() }
            }
            flush()

            call.resolve([
                "text": result.bestTranscription.formattedString,
                "sentences": sentences
            ])
        }
    }
}
