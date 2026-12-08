import 'package:flutter/material.dart';

import '../../core/components/admin_card.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';

/// Shared bits for the Businesses, Partners and Sources pages.

/// Opens [child] as a bottom sheet that rises above the keyboard.
Future<T?> openFormSheet<T>(BuildContext context, Widget child) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
    ),
    builder:
        (ctx) => Padding(
          padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(ctx).bottom),
          child: child,
        ),
  );
}

/// Title, fields, an error line and Cancel / save buttons, for a sheet.
class SheetFrame extends StatelessWidget {
  const SheetFrame({
    super.key,
    required this.title,
    required this.children,
    required this.saveLabel,
    required this.onSave,
    this.subtitle,
    this.error,
    this.success,
    this.saving = false,
    this.cancelLabel = 'Cancel',
  });

  final String title;
  final String? subtitle;
  final List<Widget> children;
  final String saveLabel;
  final VoidCallback onSave;
  final String? error;
  final String? success;
  final bool saving;
  final String cancelLabel;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: AppColors.border,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          const SizedBox(height: 14),
          Text(title, style: AdminTypography.heading),
          if (subtitle != null) ...[
            const SizedBox(height: 4),
            Text(
              subtitle!,
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
          ],
          const SizedBox(height: AppSpacing.md),
          ...children,
          if (error != null && error!.isNotEmpty) MessageLine(error!),
          if (success != null && success!.isNotEmpty)
            MessageLine(success!, ok: true),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: PrimaryButton(
                  label: cancelLabel,
                  outlined: true,
                  onPressed: saving ? null : () => Navigator.of(context).pop(),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: PrimaryButton(
                  label: saveLabel,
                  loading: saving,
                  onPressed: saving ? null : onSave,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// A red error or green "done" line under a form.
class MessageLine extends StatelessWidget {
  const MessageLine(this.text, {super.key, this.ok = false});
  final String text;
  final bool ok;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: Text(
        text,
        style: AdminTypography.caption.copyWith(
          color: ok ? AppColors.success : AppColors.danger,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

/// Small number card ("Open 3").
class StatTile extends StatelessWidget {
  const StatTile({super.key, required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return AdminCard(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: 4),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              value,
              style: AdminTypography.heading.copyWith(fontSize: 18),
            ),
          ),
        ],
      ),
    );
  }
}

/// Four [StatTile]s in two rows.
class StatGrid extends StatelessWidget {
  const StatGrid({super.key, required this.tiles});
  final List<StatTile> tiles;

  @override
  Widget build(BuildContext context) {
    final rows = <Widget>[];
    for (var i = 0; i < tiles.length; i += 2) {
      if (i > 0) rows.add(const SizedBox(height: 10));
      rows.add(
        Row(
          children: [
            Expanded(child: tiles[i]),
            const SizedBox(width: 10),
            Expanded(
              child: i + 1 < tiles.length ? tiles[i + 1] : const SizedBox(),
            ),
          ],
        ),
      );
    }
    return Column(children: rows);
  }
}

/// Heading for a block of a detail page, with an optional button.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.title, {super.key, this.trailing, this.subtitle});
  final String title;
  final String? subtitle;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.md, bottom: AppSpacing.sm),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: AdminTypography.heading),
                if (subtitle != null) ...[
                  const SizedBox(height: 2),
                  Text(
                    subtitle!,
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

/// Labelled text box used in the forms of these pages.
class LabeledInput extends StatelessWidget {
  const LabeledInput({
    super.key,
    required this.label,
    required this.controller,
    this.required = false,
    this.keyboardType,
    this.hint,
    this.maxLines = 1,
    this.obscure = false,
    this.enabled = true,
    this.onChanged,
    this.capitalization = TextCapitalization.none,
  });

  final String label;
  final TextEditingController controller;
  final bool required;
  final TextInputType? keyboardType;
  final String? hint;
  final int maxLines;
  final bool obscure;
  final bool enabled;
  final ValueChanged<String>? onChanged;
  final TextCapitalization capitalization;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(required ? '$label *' : label, style: AdminTypography.label),
          const SizedBox(height: 6),
          TextField(
            controller: controller,
            keyboardType: keyboardType,
            maxLines: obscure ? 1 : maxLines,
            minLines: 1,
            obscureText: obscure,
            enabled: enabled,
            onChanged: onChanged,
            textCapitalization: capitalization,
            decoration: InputDecoration(hintText: hint),
          ),
        ],
      ),
    );
  }
}

const decimalKeyboard = TextInputType.numberWithOptions(decimal: true);
