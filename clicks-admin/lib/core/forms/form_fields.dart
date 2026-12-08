import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../helper/admin_time_picker.dart';
import '../helper/phone_utils.dart';
import '../theme/admin_typography.dart';
import '../theme/app_colors.dart';
import '../components/admin_page_scaffold.dart';

/// Prefix + number box.
///
/// - Refills when the record finishes loading (the old box used
///   `initialValue`, so Edit Lead showed an empty number: 21 Nov QA).
/// - A pasted "+974 5512 3456" or "+44 7700 900123" picks its prefix and
///   keeps the whole number (website rules since 28 Nov).
class PhoneInputField extends StatefulWidget {
  const PhoneInputField({
    super.key,
    required this.localDigits,
    required this.countryCode,
    required this.onLocalChanged,
    required this.onCountryChanged,
    this.error,
    this.enabled = true,
  });

  final String localDigits;
  final String countryCode;
  final ValueChanged<String> onLocalChanged;
  final ValueChanged<String> onCountryChanged;
  final String? error;
  final bool enabled;

  @override
  State<PhoneInputField> createState() => _PhoneInputFieldState();
}

class _PhoneInputFieldState extends State<PhoneInputField> {
  late final TextEditingController _ctrl = TextEditingController(
    text: widget.localDigits,
  );

  @override
  void didUpdateWidget(covariant PhoneInputField old) {
    super.didUpdateWidget(old);
    if (widget.localDigits != _ctrl.text) {
      _ctrl.value = TextEditingValue(
        text: widget.localDigits,
        selection: TextSelection.collapsed(offset: widget.localDigits.length),
      );
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _changed(String raw) {
    final entry = parsePhoneEntry(raw, widget.countryCode);
    if (entry.countryCode != normalizeCountryCode(widget.countryCode)) {
      widget.onCountryChanged(entry.countryCode);
    }
    if (entry.local != raw) {
      _ctrl.value = TextEditingValue(
        text: entry.local,
        selection: TextSelection.collapsed(offset: entry.local.length),
      );
    }
    widget.onLocalChanged(entry.local);
  }

  @override
  Widget build(BuildContext context) {
    final code = normalizeCountryCode(widget.countryCode);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 104,
          child: DropdownButtonFormField<String>(
            // Keeps the keyboard from jumping back to the last text box.
            onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
            key: ValueKey('cc:$code'),
            initialValue:
                kCountryCodes.contains(code) ? code : defaultCountryCode,
            isExpanded: true,
            items:
                kCountryCodes
                    .map(
                      (c) => DropdownMenuItem(
                        value: c,
                        child: Text(countryCodeLabel(c)),
                      ),
                    )
                    .toList(),
            onChanged:
                widget.enabled
                    ? (v) {
                      final next = v ?? defaultCountryCode;
                      widget.onCountryChanged(next);
                      final local = toLocalDigits(_ctrl.text, next);
                      if (local != _ctrl.text) {
                        _ctrl.text = local;
                        widget.onLocalChanged(local);
                      }
                    }
                    : null,
            decoration: const InputDecoration(
              contentPadding: EdgeInsets.symmetric(horizontal: 8, vertical: 12),
            ),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: TextField(
            controller: _ctrl,
            enabled: widget.enabled,
            keyboardType: TextInputType.phone,
            autofillHints: const [AutofillHints.telephoneNumber],
            decoration: InputDecoration(
              hintText:
                  code == otherCountryCode
                      ? 'Full number with country code'
                      : localLengthHint(code),
              errorText: widget.error,
              errorMaxLines: 2,
            ),
            onChanged: _changed,
          ),
        ),
      ],
    );
  }
}

class DateTimePickerField extends StatelessWidget {
  const DateTimePickerField({
    super.key,
    required this.value,
    required this.onChanged,
    this.label,
  });

  final DateTime? value;
  final ValueChanged<DateTime> onChanged;

  /// Label inside the box. Leave it out when an [AdminLabeledField] above
  /// already names the field (it said "Date & Time" twice).
  final String? label;

  Future<void> _pick(BuildContext context) async {
    final now = DateTime.now();
    // Server times arrive in UTC: read them on the phone's clock, or the
    // picker opens three hours early (21 Nov QA).
    final current = value?.toLocal() ?? now;
    final first = now.subtract(const Duration(days: 1));
    final date = await showDatePicker(
      context: context,
      initialDate: current.isBefore(first) ? first : current,
      firstDate: current.isBefore(first) ? current : first,
      lastDate: now.add(const Duration(days: 365)),
    );
    if (date == null || !context.mounted) return;
    final time = await showAdminTimePicker(
      context,
      initialTime: TimeOfDay.fromDateTime(current),
      title: 'Job time',
    );
    if (time == null) return;
    onChanged(
      DateTime(date.year, date.month, date.day, time.hour, time.minute),
    );
  }

  @override
  Widget build(BuildContext context) {
    final display =
        value == null
            ? ''
            : DateFormat('MMM d, y h:mm a').format(value!.toLocal());
    return InkWell(
      onTap: () => _pick(context),
      child: InputDecorator(
        decoration: InputDecoration(
          labelText: label,
          suffixIcon: const Icon(Icons.calendar_today, size: 18),
        ),
        child: Text(
          display.isEmpty ? 'Select date and time' : display,
          // Same size and hint colour as the text boxes around it.
          style: AdminTypography.body.copyWith(
            fontSize: 16,
            color: display.isEmpty ? AppColors.muted : AppColors.textPrimary,
          ),
        ),
      ),
    );
  }
}

class AdminDropdown<T> extends StatelessWidget {
  const AdminDropdown({
    super.key,
    required this.label,
    required this.value,
    required this.items,
    required this.itemLabel,
    required this.onChanged,
    this.required = false,
    this.hint,
  });

  final String label;
  final T? value;
  final List<T> items;
  final String Function(T) itemLabel;
  final ValueChanged<T?> onChanged;
  final bool required;

  /// Shown while nothing is chosen; the website's "Select <label>".
  final String? hint;

  @override
  Widget build(BuildContext context) {
    return AdminLabeledField(
      label: label,
      required: required,
      child: DropdownButtonFormField<T>(
        // Keeps the keyboard from jumping back to the last text box.
        onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
        // A value that is not in the list would crash the form.
        initialValue: items.contains(value) ? value : null,
        key: ValueKey('$label:$value:${items.length}'),
        isExpanded: true,
        // Same text as the text boxes around it (the default was larger
        // and bold).
        style: Theme.of(context).textTheme.bodyLarge,
        hint: Text(
          hint ?? 'Select $label',
          overflow: TextOverflow.ellipsis,
          style: AdminTypography.body.copyWith(
            fontSize: 16,
            color: AppColors.muted,
          ),
        ),
        items:
            items
                .map(
                  (item) => DropdownMenuItem(
                    value: item,
                    child: Text(
                      itemLabel(item),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                )
                .toList(),
        onChanged: onChanged,
        decoration: const InputDecoration(),
      ),
    );
  }
}
