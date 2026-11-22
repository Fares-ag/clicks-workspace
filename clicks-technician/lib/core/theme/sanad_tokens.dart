import 'package:flutter/material.dart';

/// The technician app's look, version 2 ("Photo-led"), chosen by the owner on
/// 22 Nov 2026 from five drawn versions. Every colour, corner and size a
/// screen needs comes from here, so the screens stay one family.
///
/// Values are in design pixels; apply `.r` / `.w` / `.h` / `.sp` at the call
/// site like the rest of the app.
class SanadColors {
  SanadColors._();

  /// Sanad red: buttons, prices, the selected tab.
  static const Color red = Color(0xFF981F1F);
  static const Color redDark = Color(0xFF7A1A1A);

  /// The bottom bar and the dark banners.
  static const Color redDeep = Color(0xFF5C1515);

  /// Light red behind a selected or warning item, and its border.
  static const Color redWash = Color(0xFFFEF2F2);
  static const Color redLine = Color(0xFFFECDCA);

  /// Page ground and card fill: a white page with very light grey cards.
  static const Color ground = Color(0xFFFFFFFF);
  static const Color card = Color(0xFFF9FAFB);

  /// Hairlines: card borders, dividers. Field borders are a step darker.
  static const Color line = Color(0xFFEAECF0);
  static const Color fieldLine = Color(0xFFD0D5DD);

  /// Text: main, secondary, hints.
  static const Color ink = Color(0xFF17181A);
  static const Color muted = Color(0xFF5D6166);
  static const Color faint = Color(0xFF98A2B3);

  /// Status colours: text on its light fill.
  static const Color green = Color(0xFF067647);
  static const Color greenBg = Color(0xFFDCFAE6);
  static const Color amber = Color(0xFFB54708);
  static const Color amberBg = Color(0xFFFEF0C7);
  static const Color blue = Color(0xFF175CD3);
  static const Color blueBg = Color(0xFFD1E9FF);
  static const Color danger = Color(0xFFB42318);
  static const Color dangerBg = Color(0xFFFEE4E2);

  /// The "online" dot.
  static const Color online = Color(0xFF12B76A);

  /// Shade over the page behind a sheet or dialog.
  static const Color scrim = Color(0x73000000);
}

class SanadRadius {
  SanadRadius._();

  static const double card = 16;
  static const double button = 10;
  static const double field = 10;
  static const double pill = 8;
  static const double sheet = 22;
  static const double dialog = 18;
  static const double round = 999;
}

class SanadSizes {
  SanadSizes._();

  static const double buttonHeight = 48;
  static const double buttonHeightSmall = 36;
  static const double iconButton = 40;
  static const double fieldHeight = 48;

  /// Side padding of a page.
  static const double page = 16;

  /// Gap between cards.
  static const double gap = 12;
}
