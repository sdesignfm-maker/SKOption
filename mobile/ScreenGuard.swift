// Optional native reference only, separate from the web portal.
// Check the target SDK's scene capture APIs before integrating this sample.
// iOS does not let apps block a screenshot; you only hear about it afterwards.
// Keep one instance alive, for example in your AppDelegate or SceneDelegate:
//   let guardView = ScreenGuard()
//   guardView.start(in: window)
import UIKit

final class ScreenGuard {
    private weak var window: UIWindow?
    private let cover = UIView()

    func start(in window: UIWindow) {
        self.window = window
        cover.backgroundColor = .black
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(update),
                           name: UIScreen.capturedDidChangeNotification, object: nil)
        center.addObserver(self, selector: #selector(screenshotTaken),
                           name: UIApplication.userDidTakeScreenshotNotification, object: nil)
        update()
    }

    @objc private func update() {
        guard let window = window else { return }
        if window.screen.isCaptured {
            cover.frame = window.bounds
            cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            window.addSubview(cover)
            // Also pause your video player here, so the audio stops.
        } else {
            cover.removeFromSuperview()
        }
    }

    @objc private func screenshotTaken() {
        // Report it to your server, with the user and lesson ID.
    }

    deinit { NotificationCenter.default.removeObserver(self) }
}
