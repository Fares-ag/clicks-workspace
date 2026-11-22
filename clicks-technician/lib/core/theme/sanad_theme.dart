import 'package:flutter/material.dart';

import 'sanad_tokens.dart';

/// Applies version 2 to the app's Material theme: Poppins everywhere, Sanad
/// red as the primary colour (Material's default purple never shows), white
/// pages, rounded sheets and dialogs, and one shape for every button.
///
/// It extends the theme the app already builds, so settings made there (the
/// date picker, for one) are kept.
class SanadTheme {
  SanadTheme._();

  static const String font = 'Poppins';

  static ThemeData apply(ThemeData base) {
    final scheme = base.colorScheme.copyWith(
      primary: SanadColors.red,
      onPrimary: Colors.white,
      secondary: SanadColors.redDark,
      onSecondary: Colors.white,
      error: SanadColors.danger,
      surface: SanadColors.ground,
      onSurface: SanadColors.ink,
      onSurfaceVariant: SanadColors.muted,
      outline: SanadColors.fieldLine,
      outlineVariant: SanadColors.line,
      surfaceTint: Colors.transparent,
    );

    const buttonText = TextStyle(
      fontFamily: font,
      fontSize: 15,
      fontWeight: FontWeight.w600,
    );
    final buttonShape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(SanadRadius.button),
    );
    const buttonSize = Size(64, SanadSizes.buttonHeight);

    return base.copyWith(
      colorScheme: scheme,
      scaffoldBackgroundColor: SanadColors.ground,
      dividerColor: SanadColors.line,
      textTheme: base.textTheme.apply(
        fontFamily: font,
        bodyColor: SanadColors.ink,
        displayColor: SanadColors.ink,
      ),
      primaryTextTheme: base.primaryTextTheme.apply(fontFamily: font),
      appBarTheme: base.appBarTheme.copyWith(
        backgroundColor: SanadColors.ground,
        surfaceTintColor: SanadColors.ground,
        foregroundColor: SanadColors.ink,
        elevation: 0,
        scrolledUnderElevation: 0,
        iconTheme: const IconThemeData(color: SanadColors.ink),
        titleTextStyle: const TextStyle(
          fontFamily: font,
          fontSize: 17,
          fontWeight: FontWeight.w700,
          color: SanadColors.ink,
        ),
      ),
      dialogTheme: base.dialogTheme.copyWith(
        backgroundColor: SanadColors.ground,
        surfaceTintColor: SanadColors.ground,
        elevation: 0,
        barrierColor: SanadColors.scrim,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SanadRadius.dialog),
        ),
        titleTextStyle: const TextStyle(
          fontFamily: font,
          fontSize: 17,
          fontWeight: FontWeight.w700,
          color: SanadColors.ink,
        ),
        contentTextStyle: const TextStyle(
          fontFamily: font,
          fontSize: 14,
          color: SanadColors.muted,
          height: 1.4,
        ),
      ),
      bottomSheetTheme: base.bottomSheetTheme.copyWith(
        backgroundColor: SanadColors.ground,
        surfaceTintColor: Colors.transparent,
        modalBackgroundColor: SanadColors.ground,
        modalBarrierColor: SanadColors.scrim,
        elevation: 0,
        modalElevation: 0,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(
            top: Radius.circular(SanadRadius.sheet),
          ),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: SanadColors.red,
          foregroundColor: Colors.white,
          disabledBackgroundColor: SanadColors.red.withValues(alpha: 0.45),
          disabledForegroundColor: Colors.white,
          elevation: 0,
          minimumSize: buttonSize,
          shape: buttonShape,
          textStyle: buttonText,
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: SanadColors.red,
          foregroundColor: Colors.white,
          minimumSize: buttonSize,
          shape: buttonShape,
          textStyle: buttonText,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: SanadColors.red,
          side: const BorderSide(color: SanadColors.red),
          minimumSize: buttonSize,
          shape: buttonShape,
          textStyle: buttonText,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: SanadColors.red,
          shape: buttonShape,
          textStyle: buttonText,
        ),
      ),
      snackBarTheme: base.snackBarTheme.copyWith(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SanadRadius.button),
        ),
        contentTextStyle: const TextStyle(
          fontFamily: font,
          fontSize: 14,
          fontWeight: FontWeight.w500,
          color: Colors.white,
        ),
      ),
      dividerTheme: const DividerThemeData(
        color: SanadColors.line,
        thickness: 1,
        space: 1,
      ),
      textSelectionTheme: TextSelectionThemeData(
        cursorColor: SanadColors.red,
        selectionColor: SanadColors.red.withValues(alpha: 0.2),
        selectionHandleColor: SanadColors.red,
      ),
      checkboxTheme: CheckboxThemeData(
        fillColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected) ? SanadColors.red : null,
        ),
      ),
      radioTheme: RadioThemeData(
        fillColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected)
              ? SanadColors.red
              : SanadColors.muted,
        ),
      ),
      progressIndicatorTheme: const ProgressIndicatorThemeData(
        color: SanadColors.red,
      ),
    );
  }
}
