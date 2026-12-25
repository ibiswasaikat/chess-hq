// Chess AI0 (All in 0ne) for iPhone, iPad and Mac.
// The game itself is the `web` folder inside the app. This file shows it in a native window and works fully offline.
// On the Mac it also runs the player training backend (backend/server.py in the chess-hq folder), when it can.

import SwiftUI
import WebKit

/// Owns the web view, and hands it the bundled files at chess://app/…
/// (A real address, unlike file://, lets the page start its engine in the background.)
final class Game: NSObject, WKURLSchemeHandler, WKNavigationDelegate {
    static let shared = Game()

    private let home = URL(string: "chess://app/index.html")!
    private let folder = Bundle.main.resourceURL!.appendingPathComponent("web").standardizedFileURL
    private let types = [
        "html": "text/html; charset=utf-8", "css": "text/css; charset=utf-8", "js": "text/javascript; charset=utf-8", "svg": "image/svg+xml",
        "json": "application/json", "webmanifest": "application/manifest+json", "wasm": "application/wasm",
        "png": "image/png", "woff2": "font/woff2",
    ]

    /// Answers the page is still waiting for (from the backend), so none is sent after the page stops waiting.
    private var waiting = Set<ObjectIdentifier>()

    lazy var view: WKWebView = {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(self, forURLScheme: "chess")
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        #if os(iOS)
        // The page leaves room for the notch and home bar itself.
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.isOpaque = false
        view.backgroundColor = UIColor(red: 0.020, green: 0.020, blue: 0.024, alpha: 1) // #050506, the page's black background
        #endif
        view.load(URLRequest(url: home))
        return view
    }()

    /// Presses one of the page's own buttons, so menus and buttons always do the same thing.
    func press(_ id: String) {
        view.evaluateJavaScript("document.getElementById('\(id)').click()", completionHandler: nil)
    }

    /// Goes to the player training panel on the home page and presses one of its buttons there.
    func training(_ id: String) {
        view.evaluateJavaScript("""
            if (document.getElementById('home').hidden) document.getElementById('toHome').click();
            setTimeout(() => { document.getElementById('train').scrollIntoView({ behavior: 'smooth' }); document.getElementById('\(id)').click(); }, 150);
            """, completionHandler: nil)
    }

    // MARK: Files

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url ?? home
        #if os(macOS)
        // The player training panel's requests go to the backend.
        if url.path.hasPrefix("/api/") {
            let id = ObjectIdentifier(task)
            waiting.insert(id)
            Backend.shared.forward(task.request, path: url.path, query: url.query) { code, data in
                DispatchQueue.main.async {
                    guard self.waiting.remove(id) != nil else { return }
                    self.reply(task, url, code, data, "application/json")
                }
            }
            return
        }
        #endif
        let file = folder.appendingPathComponent(url.path).standardizedFileURL
        var data = file.path.hasPrefix(folder.path + "/") ? try? Data(contentsOf: file, options: .mappedIfSafe) : nil
        #if os(macOS)
        // Styles, books and the player network the backend trained play in place of the built-in ones.
        if let trained = Backend.shared.trained(url.path), let d = try? Data(contentsOf: trained) { data = d }
        #endif
        reply(task, url, data == nil ? 404 : 200, data ?? Data(), types[file.pathExtension] ?? "application/octet-stream")
    }

    private func reply(_ task: WKURLSchemeTask, _ url: URL, _ code: Int, _ data: Data, _ type: String) {
        let headers = ["Content-Type": type, "Content-Length": String(data.count)]
        task.didReceive(HTTPURLResponse(url: url, statusCode: code, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        waiting.remove(ObjectIdentifier(task))
    }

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
/// The player training backend: backend/server.py in the chess-hq folder, which keeps the famous players' games up to
/// date and trains their bots. build-mac.sh writes that folder's path into the app (backend-source.txt). An app built
/// any other way has none, so its panel says how to run the backend instead.
final class Backend {
    static let shared = Backend()
    private let base = URL(string: "http://127.0.0.1:8765")!
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 30
        return URLSession(configuration: config)
    }()
    let source: URL? = {
        guard let file = Bundle.main.url(forResource: "backend-source", withExtension: "txt"),
              let path = try? String(contentsOf: file, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines),
              FileManager.default.fileExists(atPath: path + "/backend/server.py") else { return nil }
        return URL(fileURLWithPath: path, isDirectory: true)
    }()
    private var process: Process?
    private var started = Date()
    private var checking = true
    private var problem: String?

    /// Uses a backend that is already running (from Terminal, say), or starts one that stops when the app quits.
    func start() {
        guard let source else {
            checking = false
            problem = "Player training needs the app's source code: build the app with build-mac.sh in the chess-hq folder."
            return
        }
        var request = URLRequest(url: base.appendingPathComponent("api/status"))
        request.timeoutInterval = 3
        session.dataTask(with: request) { _, response, _ in
            DispatchQueue.main.async {
                if (response as? HTTPURLResponse)?.statusCode != 200 { self.launch(source) }
                self.checking = false
            }
        }.resume()
    }

    private func launch(_ source: URL) {
        let pythons = ["/Library/Frameworks/Python.framework/Versions/Current/bin/python3", "/opt/homebrew/bin/python3",
                       "/usr/local/bin/python3", "/usr/bin/python3"]
        guard let python = pythons.first(where: FileManager.default.isExecutableFile(atPath:)) else {
            problem = "Player training needs Python 3.14 or later, from python.org."
            return
        }
        let data = source.appendingPathComponent("backend/data")
        try? FileManager.default.createDirectory(at: data, withIntermediateDirectories: true)
        let log = data.appendingPathComponent("app-server.log")
        FileManager.default.createFile(atPath: log.path, contents: nil)
        let p = Process()
        p.executableURL = URL(fileURLWithPath: python)
        p.arguments = ["-u", "backend/server.py", "--parent", String(ProcessInfo.processInfo.processIdentifier)]
        p.currentDirectoryURL = source
        p.standardInput = FileHandle.nullDevice
        if let out = try? FileHandle(forWritingTo: log) { p.standardOutput = out; p.standardError = out }
        do { try p.run(); process = p; started = Date() }
        catch { problem = "The player training backend didn't start: \(error.localizedDescription)" }
    }

    /// Quitting the app stops the backend it started, and a refresh or training running in it.
    func stop() { process?.terminate() }

    /// Passes one of the panel's requests to the backend, waiting a few seconds if it is still starting.
    func forward(_ original: URLRequest, path: String, query: String?, done: @escaping (Int, Data) -> Void) {
        var parts = URLComponents(url: base, resolvingAgainstBaseURL: false)!
        parts.path = path
        parts.query = query
        var request = URLRequest(url: parts.url!)
        request.httpMethod = original.httpMethod ?? "GET"
        if request.httpMethod == "POST" { request.setValue("1", forHTTPHeaderField: "X-Chess-Ai0") }
        func attempt(_ left: Int) {
            if let problem = self.problem { return done(503, Backend.error(problem)) }
            session.dataTask(with: request) { data, response, _ in
                if let response = response as? HTTPURLResponse { return done(response.statusCode, data ?? Data()) }
                DispatchQueue.main.async {
                    // A backend the app didn't start has gone (its Terminal window was closed, say): start one.
                    if self.process == nil, !self.checking, let source = self.source { self.launch(source) }
                    let starting = self.checking || (self.process?.isRunning == true && Date().timeIntervalSince(self.started) < 20)
                    if starting && left > 0 {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { attempt(left - 1) }
                    } else {
                        let ended = self.process != nil && self.process?.isRunning == false
                        done(503, Backend.error(self.problem ?? (ended ? "The player training backend stopped: see backend/data/app-server.log in the chess-hq folder."
                                                                       : "The player training backend isn't answering.")))
                    }
                }
            }.resume()
        }
        DispatchQueue.main.async { attempt(40) }
    }

    /// The trained file to use for this address, if the backend has trained one.
    func trained(_ path: String) -> URL? {
        guard let source, path.range(of: #"^/(styles\.json|book-[a-z]+\.json|players\.onnx)$"#, options: .regularExpression) != nil else { return nil }
        let file = source.appendingPathComponent("backend/data/trained" + path)
        return FileManager.default.fileExists(atPath: file.path) ? file : nil
    }

    private static func error(_ text: String) -> Data {
        (try? JSONSerialization.data(withJSONObject: ["error": text])) ?? Data()
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) { Backend.shared.start() }
    func applicationWillTerminate(_ notification: Notification) { Backend.shared.stop() }
}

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
struct AI0App: App {
    #if os(macOS)
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    #endif

    var body: some Scene {
        #if os(macOS)
        Window("Chess AI0", id: "game") {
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
            CommandMenu("Players") {
                Button("Refresh Games") { Game.shared.training("tRefresh") }.keyboardShortcut("r", modifiers: [.command, .shift])
                Button("Train Players") { Game.shared.training("tTrain") }.keyboardShortcut("t", modifiers: [.command, .shift])
            }
        }
        #else
        WindowGroup {
            GameView().ignoresSafeArea()
        }
        #endif
    }
}
