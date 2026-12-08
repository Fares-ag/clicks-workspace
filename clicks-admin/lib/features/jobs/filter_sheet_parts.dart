import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/helper/admin_time_picker.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';

/// The frame of a Filter bottom sheet: title, subtitle, scrolling fields,
/// and Clear / Apply at the bottom within thumb reach.
class FilterSheetFrame extends StatelessWidget {
  const FilterSheetFrame({
    super.key,
    required this.title,
    required this.subtitle,
    required this.children,
    required this.onClear,
    required this.onApply,
  });

  final String title;
  final String subtitle;
  final List<Widget> children;
  final VoidCallback onClear;
  final VoidCallback onApply;

  @override
  Widget build(BuildContext context) {
    final maxHeight = MediaQuery.sizeOf(context).height * 0.88;
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: maxHeight),
      child: SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: AdminTypography.heading.copyWith(
                      fontSize: 20,
                      height: 1.3,
                      fontWeight: FontWeight.w700,
                      color: const Color(0xFF111827),
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: AdminTypography.caption.copyWith(
                      fontSize: 13.5,
                      height: 1.35,
                      color: AppColors.greyText,
                    ),
                  ),
                ],
              ),
            ),
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: children,
                ),
              ),
            ),
            const Divider(height: 1, color: AppColors.rowLine),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 12),
              child: Row(
                children: [
                  // Second button: soft grey with dark words (the theme's);
                  // red is kept for Apply.
                  Expanded(
                    child: OutlinedButton(
                      onPressed: onClear,
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size(0, 48),
                      ),
                      child: const Text('Clear'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FilledButton(
                      onPressed: onApply,
                      style: FilledButton.styleFrom(
                        minimumSize: const Size(0, 48),
                      ),
                      child: const Text('Apply'),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class FilterSectionLabel extends StatelessWidget {
  const FilterSectionLabel(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) {
    // The app's small grey section heading (SectionLabel's look).
    return Padding(
      padding: const EdgeInsets.only(top: 14, bottom: 8),
      child: Text(
        text.toUpperCase(),
        style: AdminTypography.label.copyWith(
          fontSize: 13,
          height: 1.2,
          fontWeight: FontWeight.w500,
          letterSpacing: 0.5,
          color: AppColors.greyText,
        ),
      ),
    );
  }
}

/// A labelled box that opens a picker; an × clears it.
class FilterPickBox extends StatelessWidget {
  const FilterPickBox({
    super.key,
    required this.label,
    required this.text,
    required this.placeholder,
    required this.onTap,
    this.onClear,
    this.icon,
  });

  final String label;
  final String text;
  final String placeholder;
  final VoidCallback onTap;
  final VoidCallback? onClear;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final empty = text.isEmpty;
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(AppRadii.md),
        child: InputDecorator(
          decoration: InputDecoration(
            labelText: label,
            isDense: true,
            suffixIcon:
                !empty && onClear != null
                    ? IconButton(
                      tooltip: 'Clear',
                      icon: const Icon(Icons.close, size: 18),
                      onPressed: onClear,
                    )
                    : Icon(icon ?? Icons.arrow_drop_down, size: 20),
          ),
          child: Text(
            empty ? placeholder : text,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AdminTypography.body.copyWith(
              color: empty ? AppColors.muted : AppColors.textPrimary,
            ),
          ),
        ),
      ),
    );
  }
}

/// `yyyy-MM-dd` picked on a calendar.
class FilterDateBox extends StatelessWidget {
  const FilterDateBox({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.min,
  });

  final String label;
  final String value;
  final ValueChanged<String> onChanged;

  /// The earliest day allowed (Date to after Date from).
  final String? min;

  @override
  Widget build(BuildContext context) {
    final day = QatarDate.parseLocalDate(value);
    return FilterPickBox(
      label: label,
      text: day == null ? '' : DateFormat('d MMM y').format(day),
      placeholder: 'Any day',
      icon: Icons.calendar_today_outlined,
      onClear: () => onChanged(''),
      onTap: () async {
        final now = DateTime.now();
        final first = QatarDate.parseLocalDate(min) ?? DateTime(2020);
        var initial = day ?? now;
        if (initial.isBefore(first)) initial = first;
        final picked = await showDatePicker(
          context: context,
          initialDate: initial,
          firstDate: first,
          lastDate: DateTime(now.year + 2, 12, 31),
        );
        if (picked != null) onChanged(QatarDate.toLocalDateString(picked));
      },
    );
  }
}

/// `HH:mm`, 24-hour, picked on wheels (the website's hour/minute boxes).
class FilterTimeBox extends StatelessWidget {
  const FilterTimeBox({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
  });

  final String label;
  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return FilterPickBox(
      label: label,
      text: value,
      placeholder: 'Any time',
      icon: Icons.schedule,
      onClear: () => onChanged(''),
      onTap: () async {
        final picked = await showAdminTimePicker(
          context,
          initialTime: parseAdminTimeString(value),
          title: label,
        );
        if (picked != null) onChanged(formatAdminTimeString(picked));
      },
    );
  }
}

/// One choice from a short list, as chips ("Any" first).
class FilterChoiceChips extends StatelessWidget {
  const FilterChoiceChips({
    super.key,
    required this.label,
    required this.anyLabel,
    required this.options,
    required this.value,
    required this.onChanged,
  });

  final String label;
  final String anyLabel;
  final List<(String, String)> options;
  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    Widget chip(String v, String text) {
      final selected = value == v;
      return ChoiceChip(
        label: Text(text),
        selected: selected,
        showCheckmark: false,
        // Colours from the app's chip theme: red with white words when
        // chosen.
        onSelected: (_) => onChanged(v),
      );
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: AdminTypography.label),
          const SizedBox(height: 4),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              chip('', anyLabel),
              for (final o in options) chip(o.$1, o.$2),
            ],
          ),
        ],
      ),
    );
  }
}

/// A long list (technicians, sources, job types) with a search box.
/// Returns the chosen value, '' for "Any", or null when closed.
Future<String?> pickFromList(
  BuildContext context, {
  required String title,
  required String anyLabel,
  required List<(String, String)> options,
  String selected = '',
  bool loading = false,
}) {
  return showDialog<String>(
    context: context,
    builder:
        (ctx) => _PickDialog(
          title: title,
          anyLabel: anyLabel,
          options: options,
          selected: selected,
          loading: loading,
        ),
  );
}

class _PickDialog extends StatefulWidget {
  const _PickDialog({
    required this.title,
    required this.anyLabel,
    required this.options,
    required this.selected,
    required this.loading,
  });

  final String title;
  final String anyLabel;
  final List<(String, String)> options;
  final String selected;
  final bool loading;

  @override
  State<_PickDialog> createState() => _PickDialogState();
}

class _PickDialogState extends State<_PickDialog> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final q = _q.toLowerCase();
    final shown =
        q.isEmpty
            ? widget.options
            : widget.options
                .where((o) => o.$2.toLowerCase().contains(q))
                .toList();
    return AlertDialog(
      title: Text(widget.title),
      contentPadding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
      content: SizedBox(
        width: double.maxFinite,
        height: MediaQuery.sizeOf(context).height * 0.5,
        child: Column(
          children: [
            if (widget.options.length > 8)
              TextField(
                autofocus: false,
                decoration: const InputDecoration(
                  hintText: 'Search',
                  prefixIcon: Icon(Icons.search, size: 20),
                  isDense: true,
                ),
                onChanged: (v) => setState(() => _q = v.trim()),
              ),
            Expanded(
              child: ListView(
                children: [
                  if (q.isEmpty)
                    _row(context, '', widget.anyLabel, widget.selected == ''),
                  if (widget.loading && widget.options.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(24),
                      child: Center(
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                    ),
                  for (final o in shown)
                    _row(context, o.$1, o.$2, widget.selected == o.$1),
                  if (!widget.loading && shown.isEmpty)
                    Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        'No match',
                        textAlign: TextAlign.center,
                        style: AdminTypography.caption,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Back'),
        ),
      ],
    );
  }

  Widget _row(BuildContext context, String value, String text, bool on) {
    return ListTile(
      dense: true,
      title: Text(
        text,
        style: AdminTypography.body.copyWith(
          fontWeight: on ? FontWeight.w700 : null,
          color: on ? AppColors.primary : null,
        ),
      ),
      trailing: on ? const Icon(Icons.check, color: AppColors.primary) : null,
      onTap: () => Navigator.pop(context, value),
    );
  }
}
