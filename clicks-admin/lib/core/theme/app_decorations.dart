import 'package:flutter/material.dart';

import 'app_colors.dart';
import 'app_spacing.dart';

/// Shared surface decorations matching web admin cards.
abstract final class AppDecorations {
  /// A white rounded card on the grey page (the app look): no shadow, only
  /// a faint edge so it still shows on a white sheet.
  static BoxDecoration card({Color? color}) => BoxDecoration(
    color: color ?? AppColors.surface,
    borderRadius: BorderRadius.circular(AppRadii.card),
    border: Border.all(color: AppColors.cardEdge),
  );

  /// The search and filter area of a list page. In the app's design
  /// (version 1) it is not a card: the controls sit on the grey page.
  static BoxDecoration toolbar() => const BoxDecoration();

  static BoxDecoration sidebar() => const BoxDecoration(
    color: AppColors.surface,
    border: Border(right: BorderSide(color: AppColors.border)),
    boxShadow: AppShadows.sm,
  );
}
