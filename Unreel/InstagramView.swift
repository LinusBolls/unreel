import SwiftUI
import WebKit

/// instagram.com in a web view, with web/unreel.js removing Reels from every page.
struct InstagramView: UIViewRepresentable {
    private static let home = URL(string: "https://www.instagram.com/")!
    /// Sites that keep sign-in and verification inside the app. Everything else opens in Safari.
    private static let inAppDomains = ["instagram.com", "facebook.com", "fbcdn.net", "cdninstagram.com"]

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        // Without the Safari token Instagram treats the page as an embedded browser.
        let os = ProcessInfo.processInfo.operatingSystemVersion
        configuration.applicationNameForUserAgent = "Version/\(os.majorVersion).\(os.minorVersion) Mobile/15E148 Safari/604.1"
        configuration.userContentController.addUserScript(
            WKUserScript(source: Self.blockerSource(), injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground

        let refresh = UIRefreshControl()
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.reload(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = refresh
        context.coordinator.webView = webView
        #if DEBUG
        context.coordinator.bridge = DevBridge(webView: webView)
        #endif

        webView.load(URLRequest(url: Self.home))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    private static func blockerSource() -> String {
        guard let url = Bundle.main.url(forResource: "unreel", withExtension: "js"),
              let source = try? String(contentsOf: url, encoding: .utf8)
        else { fatalError("unreel.js is missing from the app bundle") }
        return source
    }

    static func staysInApp(host: String) -> Bool {
        inAppDomains.contains { host == $0 || host.hasSuffix(".\($0)") }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        weak var webView: WKWebView?
        #if DEBUG
        var bridge: DevBridge?
        #endif

        @objc func reload(_ sender: UIRefreshControl) {
            guard let webView else { return }
            // A failed first load leaves nothing to reload, so go back to the start.
            if webView.url == nil { webView.load(URLRequest(url: InstagramView.home)) } else { webView.reload() }
            sender.endRefreshing()
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor action: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            // Stops instagram:// and App Store links from escaping to the real app.
            guard url.scheme == "https" || url.scheme == "http" || url.scheme == "about" else { return decisionHandler(.cancel) }
            let isMainFrame = action.targetFrame?.isMainFrame ?? true
            guard isMainFrame, let host = url.host?.lowercased(), !InstagramView.staysInApp(host: host) else {
                return decisionHandler(.allow)
            }
            if host != "apps.apple.com" && host != "itunes.apple.com" { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }

        /// iOS can kill the page while the app is in the background, which would leave a blank screen.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            // A load sent straight away is often lost while WebKit restarts the page's process.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                webView.load(URLRequest(url: InstagramView.home))
            }
        }

        /// Opens target=_blank links in place, because this app has no tabs.
        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for action: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            webView.load(action.request)
            return nil
        }
    }
}
