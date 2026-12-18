// Human Chess for iPhone, iPad and Mac.
// The game itself is the `web` folder inside the app. This file shows it in a native window and works fully offline.

import SwiftUI
import WebKit

/// Owns the web view, and hands it the bundled files at chess://app/…
/// (A real address, unlike file://, lets the page start its engine in the background.)
final class Game: NSObject, WKURLSchemeHandler, WKNavigationDelegate {
    static let shared = Game()

    private let home = URL(string: "chess://app/index.html")!
    private let folder = Bundle.main.resourceURL!.appendingPathComponent("web").standardizedFileURL
    private let types = [
        "html": "text/html; charset=utf-8", "css": "text/css; charset=utf-8", "js": "text/javascript; charset=utf-8",
        "json": "application/json", "webmanifest": "application/manifest+json", "wasm": "application/wasm",
        "png": "image/png", "woff2": "font/woff2",
    ]

    lazy var view: WKWebView = {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(self, forURLScheme: "chess")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        #if os(iOS)
        // The page leaves room for the notch and home bar itself.
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.isOpaque = false
        view.backgroundColor = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 0.141, green: 0.102, blue: 0.247, alpha: 1)
                : UIColor(red: 0.969, green: 0.773, blue: 0.282, alpha: 1)
        }
        #endif
        view.load(URLRequest(url: home))
        return view
    }()

    /// Presses one of the page's own buttons, so menus and buttons always do the same thing.
    func press(_ id: String) {
        view.evaluateJavaScript("document.getElementById('\(id)').click()", completionHandler: nil)
    }

    // MARK: Files

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url ?? home
        let file = folder.appendingPathComponent(url.path).standardizedFileURL
        let data = file.path.hasPrefix(folder.path + "/") ? try? Data(contentsOf: file, options: .mappedIfSafe) : nil
        let headers = [
            "Content-Type": types[file.pathExtension] ?? "application/octet-stream",
            "Content-Length": String(data?.count ?? 0),
        ]
        task.didReceive(HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    // MARK: Navigation

    /// Links in the credits open in the browser, not inside the game.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url, url.scheme == "https" else { return .allow }
        #if os(macOS)
        NSWorkspace.shared.open(url)
        #else
        _ = await UIApplication.shared.open(url)
        #endif
        return .cancel
    }

    /// The system can stop the page to free memory. The game is saved after every move, so loading it again carries on.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.load(URLRequest(url: home))
    }
}

#if os(macOS)
struct GameView: NSViewRepresentable {
    func makeNSView(context: Context) -> WKWebView { Game.shared.view }
    func updateNSView(_ view: WKWebView, context: Context) {}
}
#else
struct GameView: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView { Game.shared.view }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
#endif

@main
struct HumanChessApp: App {
    var body: some Scene {
        #if os(macOS)
        Window("Human Chess", id: "game") {
            GameView().frame(minWidth: 380, minHeight: 640)
        }
        .defaultSize(width: 1060, height: 840)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("New Game…") { Game.shared.press("new") }.keyboardShortcut("n")
            }
            CommandGroup(replacing: .undoRedo) {
                Button("Take Back Move") { Game.shared.press("back") }.keyboardShortcut("z")
            }
            CommandGroup(before: .toolbar) {
                Button("Flip Board") { Game.shared.press("flip") }.keyboardShortcut("f")
            }
        }
        #else
        WindowGroup {
            GameView().ignoresSafeArea()
        }
        #endif
    }
}
