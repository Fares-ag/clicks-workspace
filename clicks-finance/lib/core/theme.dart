import 'package:flutter/material.dart';

import 'motion.dart';

/// The Sanad RSA brand look, the same tokens as the technician and business
/// apps: Poppins, Sanad red as the only accent, white pages, light grey
/// cards with a hairline edge, status words on a light fill of their own
/// colour, a red welcome header and a dark red bottom bar. (11 Dec 2026: it
/// replaces the white "Journey" finish, which the owner found bland; the
/// four money steps and every figure stay.)
class Jy {
  Jy._();

  static const font = 'Poppins';

  static const red = Color(0xFF981F1F);

  /// Darker reds: the welcome header and the bottom bar.
  static const redDark = Color(0xFF7A1A1A);
  static const redDeep = Color(0xFF5C1515);

  /// Light red behind a selected or waiting item, and its edge.
  static const soft = Color(0xFFFEF2F2);
  static const softEdge = Color(0xFFFECDCA);

  /// Text: main, secondary, and the faintest.
  static const ink = Color(0xFF17181A);
  static const g3 = Color(0xFF344054);
  static const g2 = Color(0xFF5D6166);
  static const g1 = Color(0xFF5D6166);
  static const faint = Color(0xFF98A2B3);

  /// Hairlines: card edges and dividers. Field edges are a step darker.
  static const line = Color(0xFFEAECF0);
  static const lineSoft = Color(0xFFEAECF0);
  static const track = Color(0xFFEEF0F3);
  static const pill = Color(0xFFD0D5DD);
  static const field = Color(0xFFD0D5DD);

  /// The light grey card that sits on the white page.
  static const warm = Color(0xFFF9FAFB);
  static const page = Colors.white;

  /// Status colours: the word, and the light fill it sits on.
  static const green = Color(0xFF067647);
  static const greenTint = Color(0xFFDCFAE6);
  static const amber = Color(0xFFB54708);
  static const amberInk = Color(0xFF93370D);
  static const amberTint = Color(0xFFFEF0C7);
  static const blue = Color(0xFF175CD3);
  static const blueTint = Color(0xFFD1E9FF);
  static const bad = Color(0xFFB42318);
  static const badTint = Color(0xFFFEE4E2);

  /// The welcome header across the top of Home.
  static const headerGradient = LinearGradient(
    begin: Alignment(-0.35, -1),
    end: Alignment(0.35, 1),
    colors: [Color(0xFF8C1C1C), Color(0xFF741818)],
  );

  /// The money card under it, and the PIN screens.
  static const heroGradient = LinearGradient(
    begin: Alignment(-0.5, -1),
    end: Alignment(0.5, 1),
    colors: [Color(0xFFB42424), red, redDark],
    stops: [0, 0.45, 1],
  );

  static const radius = 16.0;
  static const buttonRadius = 12.0;
  static const fieldRadius = 10.0;
  static const pillRadius = 8.0;

  /// Arabic letters come from the phone's own font (Poppins has none).
  static const fallback = ['sans-serif'];

  static ThemeData theme() {
    final base = ThemeData(
      useMaterial3: true,
      fontFamily: font,
      fontFamilyFallback: fallback,
      colorScheme: ColorScheme.fromSeed(
        seedColor: red,
        primary: red,
        onPrimary: Colors.white,
        surface: Colors.white,
        onSurface: ink,
        onSurfaceVariant: g1,
        error: bad,
        outline: field,
        outlineVariant: line,
        surfaceTint: Colors.transparent,
      ),
      scaffoldBackgroundColor: Colors.white,
      splashFactory: InkRipple.splashFactory,
    );
    final text = base.textTheme.apply(bodyColor: ink, displayColor: ink, fontFamily: font);
    return base.copyWith(
      textTheme: text.copyWith(
        headlineMedium: text.headlineMedium?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -0.3, fontSize: 26, height: 1.25),
        headlineSmall: text.headlineSmall?.copyWith(fontWeight: FontWeight.w700, letterSpacing: -0.2, fontSize: 22, height: 1.3),
        titleMedium: text.titleMedium?.copyWith(fontWeight: FontWeight.w600, fontSize: 15),
        bodyMedium: text.bodyMedium?.copyWith(fontSize: 14, height: 1.45, color: ink),
        bodySmall: text.bodySmall?.copyWith(fontSize: 13, color: g1, height: 1.45),
        labelSmall: text.labelSmall?.copyWith(fontSize: 12, color: g1, letterSpacing: 0),
      ),
      appBarTheme: const AppBarTheme(backgroundColor: Colors.white, surfaceTintColor: Colors.transparent, elevation: 0, foregroundColor: ink),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: red,
          foregroundColor: Colors.white,
          disabledBackgroundColor: red.withValues(alpha: 0.45),
          disabledForegroundColor: Colors.white,
          minimumSize: const Size.fromHeight(52),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(buttonRadius)),
          elevation: 0,
          textStyle: const TextStyle(fontFamily: font, fontFamilyFallback: fallback, fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: ink,
          backgroundColor: Colors.white,
          minimumSize: const Size.fromHeight(48),
          side: const BorderSide(color: pill),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(buttonRadius)),
          textStyle: const TextStyle(fontFamily: font, fontFamilyFallback: fallback, fontSize: 15, fontWeight: FontWeight.w600),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: red,
          minimumSize: const Size(48, 44),
          textStyle: const TextStyle(fontFamily: font, fontFamilyFallback: fallback, fontSize: 15, fontWeight: FontWeight.w500),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(fieldRadius), borderSide: const BorderSide(color: field)),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(fieldRadius), borderSide: const BorderSide(color: field)),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(fieldRadius), borderSide: const BorderSide(color: red, width: 1.5)),
        errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(fieldRadius), borderSide: const BorderSide(color: bad, width: 1.5)),
        focusedErrorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(fieldRadius), borderSide: const BorderSide(color: bad, width: 2)),
        hintStyle: const TextStyle(color: faint, fontSize: 15),
        prefixStyle: const TextStyle(color: g1, fontSize: 15),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : null),
        trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? red : pill),
        trackOutlineColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? red : pill),
      ),
      progressIndicatorTheme: const ProgressIndicatorThemeData(color: red),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: ink,
        contentTextStyle: const TextStyle(fontFamily: font, fontFamilyFallback: fallback, fontSize: 14, color: Colors.white, height: 1.4),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(fieldRadius)),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        dragHandleColor: pill,
        dragHandleSize: Size(40, 4),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      ),
      datePickerTheme: const DatePickerThemeData(backgroundColor: Colors.white, surfaceTintColor: Colors.transparent),
      dividerTheme: const DividerThemeData(color: line, thickness: 1, space: 1),
      textSelectionTheme: TextSelectionThemeData(cursorColor: red, selectionColor: red.withValues(alpha: 0.2), selectionHandleColor: red),
      // One quiet move for every page, on every platform (see motion.dart).
      pageTransitionsTheme: PageTransitionsTheme(builders: {for (final p in TargetPlatform.values) p: const SanadPageTransitions()}),
    );
  }
}
