import XCTest

/// Adds the Sanad SOS widget on the iPhone Home Screen so we can see it
/// without a real car. The first tap only arms the button; we never send.
final class SanadCarUITests: XCTestCase {
  func testHomeScreenSOSWidgetArms() throws {
    let app = XCUIApplication()
    app.launch()
    XCUIDevice.shared.press(.home)

    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    XCTAssertTrue(springboard.wait(for: .runningForeground, timeout: 5))

    // Empty area of the Home Screen.
    let screen = springboard.windows.firstMatch
    XCTAssertTrue(screen.waitForExistence(timeout: 5))
    screen.press(forDuration: 1.5)

    let add = springboard.buttons["Add"].firstMatch.exists
      ? springboard.buttons["Add"].firstMatch
      : springboard.buttons["add-widget-button"].firstMatch
    if add.waitForExistence(timeout: 4) {
      add.tap()
    } else {
      // iOS 26 sometimes labels it "Edit" then "Add Widget".
      let edit = springboard.buttons["Edit"].firstMatch
      if edit.waitForExistence(timeout: 2) { edit.tap() }
      let addWidget = springboard.buttons["Add Widget"].firstMatch
      XCTAssertTrue(addWidget.waitForExistence(timeout: 4), "Widget gallery did not open")
      addWidget.tap()
    }

    let search = springboard.searchFields.firstMatch
    if search.waitForExistence(timeout: 6) {
      search.tap()
      search.typeText("Sanad")
      // Search indexes the app name (Sanad RSA), not the widget title.
      let go = springboard.buttons["Search"].firstMatch
      if go.waitForExistence(timeout: 2) { go.tap() }
    }

    let sanad = springboard.descendants(matching: .any).matching(NSPredicate(
      format: "label CONTAINS[c] %@", "Sanad RSA"
    )).element(boundBy: 0)
    XCTAssertTrue(sanad.waitForExistence(timeout: 8), "Sanad is not in the widget gallery")
    if sanad.isHittable {
      sanad.tap()
    } else {
      sanad.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }

    let addWidget = springboard.buttons["Add Widget"].firstMatch
    if addWidget.waitForExistence(timeout: 5) { addWidget.tap() }

    let done = springboard.buttons["Done"].firstMatch
    if done.waitForExistence(timeout: 5) { done.tap() }

    let sos = springboard.buttons["SOS, Roadside help"].firstMatch
    let setup = springboard.staticTexts["Set up SOS"].firstMatch
    XCTAssertTrue(
      sos.waitForExistence(timeout: 6) || setup.waitForExistence(timeout: 1),
      "The Sanad SOS widget did not appear on the Home Screen"
    )

    if sos.exists {
      sos.tap()
      XCTAssertTrue(
        springboard.staticTexts["Tap again to send SOS"].waitForExistence(timeout: 3),
        "The first tap did not arm the SOS button"
      )
    }
  }
}
