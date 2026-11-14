import 'package:clicks_user/core/routing/app_motion.dart';
import 'dart:ui' as ui;

import 'package:clicks_user/core/components/app_text_field.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/phone_number.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';

/// Phone field with a country-code picker in front.
///
/// The countries offered are the ones the server allows
/// ([PublicConfig.phoneCountries]); with a single country (Qatar by default)
/// the code is shown but there is nothing to pick. The parent reads the
/// chosen code from [dialCode] and builds the number with [composePhone].
class PhoneNumberField extends StatelessWidget {
  final TextEditingController controller;
  final ValueNotifier<String> dialCode;
  final ValueChanged<String>? onChanged;
  final bool? isDefaultValidation;
  final Color? backgroundColor;
  final TextStyle? hintStyle;
  final TextStyle? errorStyle;
  final int? maxChar;
  final InputBorder? enabledBorder;
  final InputBorder? focusedBorder;

  const PhoneNumberField({
    super.key,
    required this.controller,
    required this.dialCode,
    this.onChanged,
    this.isDefaultValidation,
    this.backgroundColor,
    this.hintStyle,
    this.errorStyle,
    this.maxChar = 16,
    this.enabledBorder,
    this.focusedBorder,
  });

  PhoneCountry _selected(List<PhoneCountry> countries, String code) {
    for (final c in countries) {
      if (c.dialCode == code) return c;
    }
    return countries.isNotEmpty ? countries.first : PhoneCountry.qatar;
  }

  Future<void> _pick(BuildContext context, List<PhoneCountry> countries) async {
    final picked = await showModalBottomSheet<PhoneCountry>(
      sheetAnimationStyle: AppMotion.sheet,
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (_) => _CountryPickerSheet(countries: countries, selected: dialCode.value),
    );
    if (picked == null) return;
    dialCode.value = picked.dialCode;
    PublicConfig.rememberDialCode(picked.dialCode);
    onChanged?.call(controller.text);
  }

  @override
  Widget build(BuildContext context) {
    final countries = PublicConfig.phoneCountries;
    final canPick = countries.length > 1;
    return ValueListenableBuilder<String>(
      valueListenable: dialCode,
      builder: (context, code, _) {
        final country = _selected(countries, code);
        // The whole field is left-to-right in Arabic too: dial code, then
        // the number, the way a phone number is written and dialled. Mirrored,
        // the code sat to the RIGHT of digits that still ran left to right,
        // so "+974 5512 3456" was laid out as "5512 3456 | +974".
        return Directionality(
          textDirection: ui.TextDirection.ltr,
          child: AppTextFormField(
          controller: controller,
          hintText: 'auth.phone_number'.tr(),
          hintStyle: hintStyle,
          errorStyle: errorStyle,
          type: AppTextFieldType.phone,
          isDefaultValidation: isDefaultValidation,
          maxChar: maxChar,
          backgroundColor: backgroundColor,
          enabledBorder: enabledBorder,
          focusedBorder: focusedBorder,
          onChanged: onChanged,
          prefixIcon: InkWell(
            onTap: canPick ? () => _pick(context, countries) : null,
            borderRadius: BorderRadius.circular(8),
            child: Padding(
              padding: const EdgeInsetsDirectional.only(start: 12, end: 8),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (country.flag.isNotEmpty) ...[
                    Text(country.flag, style: const TextStyle(fontSize: 18)),
                    const SizedBox(width: 6),
                  ],
                  // Dial codes read left-to-right in Arabic too.
                  Directionality(
                    textDirection: ui.TextDirection.ltr,
                    child: Text(
                      country.dialCode,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                        color: Colors.black87,
                      ),
                    ),
                  ),
                  if (canPick)
                    const Icon(Icons.arrow_drop_down, size: 20, color: Colors.black54),
                  const SizedBox(width: 4),
                  Container(width: 1, height: 22, color: Colors.black12),
                ],
              ),
            ),
          ),
          ),
        );
      },
    );
  }
}

class _CountryPickerSheet extends StatefulWidget {
  final List<PhoneCountry> countries;
  final String selected;

  const _CountryPickerSheet({required this.countries, required this.selected});

  @override
  State<_CountryPickerSheet> createState() => _CountryPickerSheetState();
}

class _CountryPickerSheetState extends State<_CountryPickerSheet> {
  var _search = '';

  @override
  Widget build(BuildContext context) {
    final shown = filterPhoneCountries(widget.countries, _search);
    // A short list gets a short sheet; a long one is capped and scrolls.
    final maxHeight = MediaQuery.sizeOf(context).height * 0.7;
    final wanted = 110.0 + widget.countries.length * 56.0;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SizedBox(
        height: wanted < maxHeight ? wanted : maxHeight,
        child: Column(
          children: [
            const SizedBox(height: 10),
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: Colors.grey.shade300,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
              child: Align(
                alignment: AlignmentDirectional.centerStart,
                child: Text(
                  'auth.choose_country'.tr(),
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                ),
              ),
            ),
            if (widget.countries.length > 8)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: TextField(
                  autofocus: false,
                  onChanged: (v) => setState(() => _search = v),
                  decoration: InputDecoration(
                    hintText: 'auth.search_country'.tr(),
                    prefixIcon: const Icon(Icons.search),
                    isDense: true,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                ),
              ),
            const SizedBox(height: 6),
            Expanded(
              child: ListView.builder(
                itemCount: shown.length,
                itemBuilder: (context, i) {
                  final c = shown[i];
                  return ListTile(
                    leading: Text(c.flag, style: const TextStyle(fontSize: 22)),
                    title: Text(c.name),
                    trailing: Directionality(
                      textDirection: ui.TextDirection.ltr,
                      child: Text(
                        c.dialCode,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    selected: c.dialCode == widget.selected,
                    onTap: () => Navigator.of(context).pop(c),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
