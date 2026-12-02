#if DEBUG
import WebKit

/// Lets tools/dev-server.mjs drive the web view of a simulator build. Debug builds only, and it only talks to this machine.
final class DevBridge {
    private static let server = URL(string: "http://127.0.0.1:8765")!
    private weak var webView: WKWebView?

    init(webView: WKWebView) {
        self.webView = webView
        webView.isInspectable = true
        poll()
    }

    private func poll() {
        var request = URLRequest(url: Self.server.appendingPathComponent("next"))
        request.timeoutInterval = 60
        URLSession.shared.dataTask(with: request) { [weak self] data, _, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                if let data, let command = try? JSONSerialization.jsonObject(with: data) as? [String: String] {
                    self.run(command)
                    self.poll()
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.poll() }
                }
            }
        }.resume()
    }

    private func run(_ command: [String: String]) {
        guard let webView, let id = command["id"], let code = command["code"] else { return }
        switch command["type"] {
        case "script":
            // Swaps in a new blocker and reloads, so changing it needs no rebuild.
            let controller = webView.configuration.userContentController
            controller.removeAllUserScripts()
            controller.addUserScript(WKUserScript(source: code, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            webView.reload()
            reply(id, "reloaded")
        default:
            webView.callAsyncJavaScript(code, arguments: [:], in: nil, in: .page) { result in
                switch result {
                case .success(let value): self.reply(id, value)
                case .failure(let error): self.reply(id, "ERROR: \(error)")
                }
            }
        }
    }

    private func reply(_ id: String, _ value: Any?) {
        let wrapped: [String: Any] = ["id": id, "value": value ?? NSNull()]
        let payload = JSONSerialization.isValidJSONObject(wrapped) ? wrapped : ["id": id, "value": String(describing: value)]
        var request = URLRequest(url: Self.server.appendingPathComponent("result"))
        request.httpMethod = "POST"
        request.httpBody = try? JSONSerialization.data(withJSONObject: payload)
        URLSession.shared.dataTask(with: request).resume()
    }
}
#endif
