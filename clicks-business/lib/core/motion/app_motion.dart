import 'package:flutter/material.dart';

/// Timings and curves for every transition in the app, in one place.
///
/// Same values as the customer app, so the two feel like one product. Motion
/// has one job: keep the person oriented when something changes. Everything
/// is transform + opacity, and all of it collapses to an instant change when
/// the phone asks for reduced motion.
class AppMotion {
  AppMotion._();

  /// Dashboard / Jobs tabs.
  static const Duration tab = Duration(milliseconds: 150);

  /// Pages opened on top of Home (job details, new job).
  static const Duration page = Duration(milliseconds: 220);
  static const Duration pageReverse = Duration(milliseconds: 180);

  /// How far such a page travels while it fades, in logical pixels.
  static const double pageShift = 18;

  /// Loaded content replacing a spinner, and a number changing in place.
  static const Duration content = Duration(milliseconds: 200);

  /// Finger down on a button or a card.
  static const double pressScale = 0.97;
  static const Duration pressIn = Duration(milliseconds: 90);
  static const Duration pressOut = Duration(milliseconds: 180);

  static const Curve enter = Curves.easeOutCubic;
  static const Curve exit = Curves.easeInCubic;

  /// The phone's "reduce motion" / "remove animations" setting.
  static bool get reduced => WidgetsBinding
      .instance
      .platformDispatcher
      .accessibilityFeatures
      .disableAnimations;

  /// [duration], or nothing at all under reduced motion.
  static Duration of(Duration duration) => reduced ? Duration.zero : duration;
}
