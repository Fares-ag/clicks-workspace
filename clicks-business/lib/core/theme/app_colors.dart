import 'package:flutter/material.dart';

/// Poppins: the technician app's typeface, shipped inside this app.
class AppFonts {
  static const String family = 'Poppins';
}

/// Brand tokens, the same values as the technician app (SanadColors there):
/// Sanad red, white pages, light grey cards with a hairline edge, and status
/// words on a light fill of their own colour.
class AppColors {
  static const Color primary = Color(0xFF981F1F);
  static const Color primaryHover = redDark;

  /// Darker reds: the welcome header and the bottom bar.
  static const Color redDark = Color(0xFF7A1A1A);
  static const Color redDeep = Color(0xFF5C1515);

  /// Light red behind a selected or unread item, and its border.
  static const Color wash = Color(0xFFFEF2F2);
  static const Color washBorder = Color(0xFFFECDCA);

  /// White page, and the light grey card that sits on it.
  static const Color pageBackground = Color(0xFFFFFFFF);
  static const Color background = pageBackground;
  static const Color surface = Color(0xFFFFFFFF);
  static const Color card = Color(0xFFF9FAFB);

  /// Hairlines: card edges and dividers. Field edges are a step darker.
  static const Color border = Color(0xFFEAECF0);
  static const Color inputBorder = Color(0xFFD0D5DD);

  /// Text: main, secondary, and the faintest (placeholders, steps to come).
  static const Color textPrimary = Color(0xFF17181A);
  static const Color text = textPrimary;
  static const Color muted = Color(0xFF5D6166);
  static const Color faint = Color(0xFF98A2B3);

  /// Status colours: the word, and the light fill it sits on.
  static const Color success = Color(0xFF067647);
  static const Color successBg = Color(0xFFDCFAE6);
  static const Color warning = Color(0xFFB54708);
  static const Color warningBg = Color(0xFFFEF0C7);
  static const Color info = Color(0xFF175CD3);
  static const Color infoBg = Color(0xFFD1E9FF);
  static const Color danger = Color(0xFFB42318);
  static const Color dangerBg = Color(0xFFFEE4E2);

  /// The Pending Jobs tile: an amber edge on a warm white.
  static const Color pendingEdge = Color(0xFFFEC84B);
  static const Color pendingFill = Color(0xFFFFFCF5);

  /// The Submitted Jobs icon.
  static const Color orange = Color(0xFFC4320A);

  /// The welcome header across the top of the dashboard.
  static const LinearGradient headerGradient = LinearGradient(
    begin: Alignment(-0.35, -1),
    end: Alignment(0.35, 1),
    colors: [Color(0xFF8C1C1C), Color(0xFF741818)],
  );

  static const LinearGradient earningsGradient = LinearGradient(
    begin: Alignment(-0.5, -1),
    end: Alignment(0.5, 1),
    colors: [Color(0xFFB42424), primary, redDark],
    stops: [0, 0.45, 1],
  );
}

/// Corners and sizes shared by every screen (SanadRadius / SanadSizes in the
/// technician app).
class AppShape {
  static const double card = 16;
  static const double button = 12;
  static const double cardButton = 10;
  static const double field = 10;
  static const double pill = 8;
  static const double buttonHeight = 52;
  static const double roundButton = 48;
}
