import 'package:flutter/material.dart';

/// Brand tokens: Sanad RSA red, the same values as the admin website's
/// `--brand` tokens (clicks-interface brand.css).
class AppColors {
  static const Color primary = Color(0xFF981F1F);
  static const Color primaryHover = Color(0xFF7A1919);
  static const Color primaryDeep = Color(0xFF5E1212);
  static const Color primaryTint = Color(0xFFFDF1F1);
  static const Color primaryLine = Color(0xFFEFC9C9);
  static const Color accent = Color(0xFF00796B);

  /// The app look (design version 1, chosen 5 Dec 2026): white rounded
  /// cards and lists on a light grey page, red only for actions and the
  /// selected tab.
  static const Color pageBackground = Color(0xFFF2F3F5);

  /// Line between rows inside a white list card.
  static const Color rowLine = Color(0xFFE8EAEE);

  /// Faint edge of a white card, so it still shows on a white sheet.
  static const Color cardEdge = Color(0xFFECEEF1);

  /// Soft grey of round icon buttons and icon squares.
  static const Color softFill = Color(0xFFF1F2F4);

  /// Grey of second buttons: a little darker than [softFill], so a button
  /// still shows when it sits on the grey page, not only on a white card.
  static const Color softButton = Color(0xFFE9EBEF);

  /// Search boxes on the grey page.
  static const Color searchFill = Color(0xFFE6E8EC);

  /// The arrow at the end of a tappable row.
  static const Color chevron = Color(0xFFB6BBC4);

  /// Grey words: captions, labels, values beside a row's name.
  static const Color greyText = Color(0xFF6B7280);
  static const Color background = pageBackground;
  static const Color surface = Color(0xFFFFFFFF);
  static const Color border = Color(0xFFE4E7EC);
  static const Color inputBorder = Color(0xFFD0D5DD);
  static const Color textPrimary = Color(0xFF252525);
  static const Color text = textPrimary;
  static const Color muted = Color(0xFF667085);
  static const Color textMuted = Color(0xFF494949);
  static const Color textSecondary = Color(0xFF667085);
  static const Color selection = Color(0xFFF2F4F7);
  static const Color field = Color(0xFFEDF1F3);
  static const Color navHighlight = Color(0xFFFDF1F1);
  static const Color success = Color(0xFF039855);
  static const Color warning = Color(0xFFF79009);
  static const Color info = Color(0xFF1570EF);
  static const Color danger = Color(0xFFD92D20);

  static const LinearGradient earningsGradient = LinearGradient(
    begin: Alignment.topCenter,
    end: Alignment.bottomCenter,
    colors: [Color(0xFF981F1F), Color(0xFF5E1212)],
  );
}
