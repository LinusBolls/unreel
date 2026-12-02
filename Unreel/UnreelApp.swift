import SwiftUI

@main
struct UnreelApp: App {
    var body: some Scene {
        WindowGroup {
            InstagramView()
                .background(Color(uiColor: .systemBackground))
        }
    }
}
