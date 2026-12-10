import 'package:flutter/material.dart';

/// The typeface of the customer app, shipped inside this app.
class AppFonts {
  static const String family = 'HelveticaNeue';
}

/// Brand tokens. The same values as the customer and technician apps, so the
/// three read as one family: Sanad red, white cards with a hairline edge on a
/// light grey page, and status words on a light fill of their own colour.
class AppColors {
  static const Color primary = Color(0xFF981F1F);
  static const Color primaryHover = Color(0xFF7A1919);

  /// Light red behind a selected or unread item, and its border.
  static const Color wash = Color(0xFFFEF2F2);
  static const Color washBorder = Color(0xFFFECDCA);

  static const Color accent = Color(0xFF00796B);

  /// Page ground behind the tabs, and the white card that sits on it.
  static const Color pageBackground = Color(0xFFF5F5F5);
  static const Color background = pageBackground;
  static const Color surface = Color(0xFFFFFFFF);

  /// Hairlines: card edges and dividers. Field edges are a step darker.
  static const Color border = Color(0xFFE4E4E7);
  static const Color inputBorder = Color(0xFFD0D5DD);

  /// Text: main and secondary.
  static const Color textPrimary = Color(0xFF17181A);
  static const Color text = textPrimary;
  static const Color muted = Color(0xFF5D6166);

  static const Color field = Color(0xFFEDF1F3);
  static const Color navHighlight = wash;

  /// Status colours: the word, and the light fill it sits on.
  static const Color success = Color(0xFF067647);
  static const Color successBg = Color(0xFFDCFAE6);
  static const Color warning = Color(0xFFB54708);
  static const Color warningBg = Color(0xFFFEF0C7);
  static const Color info = Color(0xFF175CD3);
  static const Color infoBg = Color(0xFFD1E9FF);
  static const Color danger = Color(0xFFB42318);
  static const Color dangerBg = Color(0xFFFEE4E2);
  static const Color accentBg = Color(0xFFD7F2EE);

  static const LinearGradient earningsGradient = LinearGradient(
    begin: Alignment.topCenter,
    end: Alignment.bottomCenter,
    colors: [Color(0xFF981F1F), Color(0xFF320A0A)],
  );
}

/// Corners and sizes shared by every screen.
class AppShape {
  static const double card = 12;
  static const double button = 14;
  static const double field = 10;
  static const double buttonHeight = 52;
}
