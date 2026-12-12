import 'package:flutter/material.dart';

/// The owner's pick of 5 Dec 2026 ("Red header", version 2, with the round
/// flags of version 3), re-coloured on 13 Dec 2026 in the blue Sanad look of
/// the Sanad Qatar pitch deck with the QTree logo: a deck-blue header, the
/// content on a white sheet that slides over it, cream rounded tiles, round
/// tinted icons, Titillium Web. The accent keeps its old name `red`.
class Hq {
  Hq._();

  static const font = 'TitilliumWeb';

  static const red = Color(0xFF0E3B50);
  static const redLight = Color(0xFF24495A);
  static const redDark = Color(0xFF052B3E);
  static const redTint = Color(0xFFEFE9DD);

  static const ink = Color(0xFF0A3344);
  static const body = Color(0xFF2C4249);
  static const dim = Color(0xFF5A7072);
  static const faint = Color(0xFF9AA7A9);
  static const line = Color(0xFFE6E0D4);
  static const lineSoft = Color(0xFFEEE9E0);
  static const page = Colors.white;
  static const field = Color(0xFFF6F2EB);

  /// The grey of tiles and grouped rows on the white sheet.
  static const surf = Color(0xFFF6F2EB);
  static const track = Color(0xFFEBE5D9);

  static const good = Color(0xFF12805C);
  static const goodInk = Color(0xFF0B6B4A);
  static const goodTint = Color(0xFFE5F4EE);
  static const warn = Color(0xFFDC6803);
  static const warnInk = Color(0xFF7A3A06);
  static const warnTint = Color(0xFFFFF6EB);
  static const warnLine = Color(0xFFFEDF89);
  static const amberTint = Color(0xFFFDF0E3);
  static const bad = Color(0xFFB42318);
  static const badInk = Color(0xFF912018);
  static const badTint = Color(0xFFFBEAE8);
  static const badLine = Color(0xFFFECDCA);
  static const info = Color(0xFF1F5FAD);
  static const infoTint = Color(0xFFE8F0FA);
  static const greyTint = Color(0xFFEFEBE3);

  /// The website's country palette, in the same order (Qatar first, red).
  static const countryPalette = [
    Color(0xFF1F6F8B),
    Color(0xFFB59A5B),
    Color(0xFFEDA100),
    Color(0xFF1BAF7A),
    Color(0xFF6250D6),
    Color(0xFFE87BA4),
    Color(0xFF008300),
    Color(0xFF3BB2C4),
  ];

  static const _fixed = {'QA': 0, 'EG': 1, 'AE': 2};

  static Color country(String? code, [int index = 0]) {
    final i = _fixed[code?.toUpperCase()] ?? index;
    return countryPalette[i % countryPalette.length];
  }

  /// The red header, a little lighter at the top left.
  static const headerGradient = LinearGradient(
    begin: Alignment(-0.3, -1),
    end: Alignment(0.3, 1),
    colors: [Color(0xFF1E3F4E), Color(0xFF113A4D), Color(0xFF04334A)],
    stops: [0, 0.48, 1],
  );

  static const heroGradient = LinearGradient(
    begin: Alignment(-0.6, -1),
    end: Alignment(0.6, 1),
    colors: [redLight, red, redDark],
    stops: [0, 0.42, 1],
  );

  /// The round Map button in the tab bar.
  static const fabGradient = LinearGradient(begin: Alignment(-0.35, -1), end: Alignment(0.35, 1), colors: [Color(0xFF24495A), Color(0xFF052B3E)]);

  static List<BoxShadow> get softShadow => const [
    BoxShadow(color: Color(0x0F101828), blurRadius: 2, offset: Offset(0, 1)),
    BoxShadow(color: Color(0x17101828), blurRadius: 24, offset: Offset(0, 8)),
  ];

  /// A white card that must stand out on the sheet (an urgent alert).
  static List<BoxShadow> get liftShadow => const [
    BoxShadow(color: Color(0x14101828), blurRadius: 3, offset: Offset(0, 1)),
    BoxShadow(color: Color(0x1F101828), blurRadius: 28, offset: Offset(0, 10)),
  ];

  static List<BoxShadow> get heroShadow => const [BoxShadow(color: Color(0x470A3344), blurRadius: 16, offset: Offset(0, 6))];

  static const radius = 22.0;

  static ThemeData theme() {
    final base = ThemeData(
      useMaterial3: true,
      fontFamily: font,
      colorScheme: ColorScheme.fromSeed(seedColor: red, primary: red, surface: Colors.white),
      scaffoldBackgroundColor: Colors.white,
      splashFactory: InkSparkle.splashFactory,
    );
    final text = base.textTheme.apply(bodyColor: ink, displayColor: ink, fontFamily: font);
    return base.copyWith(
      textTheme: text.copyWith(
        headlineMedium: text.headlineMedium?.copyWith(fontWeight: FontWeight.w600, letterSpacing: -0.3, fontSize: 27),
        headlineSmall: text.headlineSmall?.copyWith(fontWeight: FontWeight.w600, letterSpacing: -0.3, fontSize: 23),
        titleLarge: text.titleLarge?.copyWith(fontWeight: FontWeight.w600, letterSpacing: -0.2, fontSize: 20),
        titleMedium: text.titleMedium?.copyWith(fontWeight: FontWeight.w600, fontSize: 16),
        bodyMedium: text.bodyMedium?.copyWith(fontSize: 14.5, height: 1.45, color: body),
        bodySmall: text.bodySmall?.copyWith(fontSize: 13, color: dim, height: 1.4),
        labelSmall: text.labelSmall?.copyWith(fontSize: 12, fontWeight: FontWeight.w600, letterSpacing: 0.2, color: dim),
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        foregroundColor: ink,
        centerTitle: false,
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: red,
          foregroundColor: Colors.white,
          minimumSize: const Size.fromHeight(52),
          shape: const StadiumBorder(),
          elevation: 0,
          textStyle: const TextStyle(fontFamily: font, fontSize: 15.5, fontWeight: FontWeight.w600),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: ink,
          backgroundColor: surf,
          minimumSize: const Size.fromHeight(52),
          side: BorderSide.none,
          shape: const StadiumBorder(),
          textStyle: const TextStyle(fontFamily: font, fontSize: 15.5, fontWeight: FontWeight.w600),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: red,
          minimumSize: const Size(48, 48),
          textStyle: const TextStyle(fontFamily: font, fontSize: 15, fontWeight: FontWeight.w600),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: surf,
        contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: const BorderSide(color: red, width: 2),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: const BorderSide(color: bad, width: 1.5),
        ),
        labelStyle: const TextStyle(color: dim),
        hintStyle: const TextStyle(color: faint),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : null),
        trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? red : null),
        trackOutlineColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? red : null),
      ),
      checkboxTheme: CheckboxThemeData(
        fillColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? red : null),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(5)),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: ink,
        contentTextStyle: const TextStyle(fontFamily: font, fontSize: 14, color: Colors.white),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        dragHandleColor: Color(0xFFDCD5C8),
        dragHandleSize: Size(40, 4),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(26)),
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: Colors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        textStyle: const TextStyle(fontFamily: font, fontSize: 15, color: ink),
      ),
      dividerTheme: const DividerThemeData(color: lineSoft, thickness: 1, space: 1),
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {TargetPlatform.android: FadeForwardsPageTransitionsBuilder(), TargetPlatform.iOS: FadeForwardsPageTransitionsBuilder()},
      ),
    );
  }
}
