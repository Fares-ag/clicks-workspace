import 'package:flutter/material.dart';

/// Timings and curves for every transition in the app, in one place.
///
/// Motion here has one job: keep the customer oriented when something
/// changes. Nothing is decorative, everything is transform + opacity, and all
/// of it collapses to an instant change when the phone asks for reduced
/// motion.
class AppMotion {
  AppMotion._();

  /// One live-job phase dissolving into the next, inside the same screen.
  static const Duration phase = Duration(milliseconds: 260);

  /// Opening / leaving the live-job screen from Home.
  static const Duration shell = Duration(milliseconds: 280);
  static const Duration shellReverse = Duration(milliseconds: 200);

  /// Home / Activity / Services / Settings.
  static const Duration tab = Duration(milliseconds: 150);

  /// Secondary pages (My Cars, Notifications, auth...).
  static const Duration page = Duration(milliseconds: 220);
  static const Duration pageReverse = Duration(milliseconds: 180);

  /// How far a secondary page travels while it fades, in logical pixels.
  static const double pageShift = 18;

  /// Where an entrance starts. Never 0: nothing in the real world appears
  /// from nothing.
  static const double enterScale = 0.97;

  /// Finger down on a button.
  static const double pressScale = 0.97;
  static const Duration pressIn = Duration(milliseconds: 90);
  static const Duration pressOut = Duration(milliseconds: 180);

  static const Curve enter = Curves.easeOutCubic;
  static const Curve exit = Curves.easeInCubic;

  /// Present / dismiss for modal sheets. The drag itself is Flutter's: it
  /// follows the finger, keeps the release velocity and can be caught again
  /// mid-flight.
  static const AnimationStyle sheet = AnimationStyle(
    duration: Duration(milliseconds: 300),
    reverseDuration: Duration(milliseconds: 200),
    curve: Curves.easeOutCubic,
    reverseCurve: Curves.easeInCubic,
  );

  /// The phone's "reduce motion" / "remove animations" setting.
  static bool get reduced => WidgetsBinding
      .instance.platformDispatcher.accessibilityFeatures.disableAnimations;

  /// [duration], or nothing at all under reduced motion.
  static Duration of(Duration duration) =>
      reduced ? Duration.zero : duration;
}
