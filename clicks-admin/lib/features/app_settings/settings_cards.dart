import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/components/admin_card.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'settings_form.dart';

typedef SettingsSave =
    Future<bool> Function({
      required String what,
      required List<String> changes,
      required Map<String, dynamic> body,
      required String okText,
      String? warning,
    });

String _sig(Object? v) => jsonEncode(v);

class SourceBadge extends StatelessWidget {
  const SourceBadge({super.key, required this.source});
  final String source;

  @override
  Widget build(BuildContext context) {
    final here = source == 'admin';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: here ? const Color(0xFFEFF8FF) : AppColors.selection,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        sourceLabels[source] ?? source,
        style: AdminTypography.caption.copyWith(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: here ? AppColors.info : AppColors.muted,
        ),
      ),
    );
  }
}

/// Wraps one settings part in the page's white card.
class SettingsSection extends StatelessWidget {
  const SettingsSection({
    super.key,
    required this.title,
    required this.intro,
    required this.source,
    required this.children,
  });

  final String title;
  final String intro;
  final String? source;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return AdminCard(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: Text(title, style: AdminTypography.heading)),
              if (source != null) SourceBadge(source: source!),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            intro,
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: AppSpacing.md),
          ...children,
        ],
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.sm),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: const Color(0xFFFFFAEB),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: const Color(0xFFFEDF89)),
      ),
      child: Text(
        text,
        style: AdminTypography.caption.copyWith(color: const Color(0xFF93370D)),
      ),
    );
  }
}

Widget _withHint(Widget field, String? hint) =>
    hint == null
        ? field
        : Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            field,
            const SizedBox(height: 4),
            Text(
              hint,
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
          ],
        );

Widget _hint(String text) => Padding(
  padding: const EdgeInsets.only(bottom: AppSpacing.sm),
  child: Text(
    text,
    style: AdminTypography.caption.copyWith(color: AppColors.muted),
  ),
);

List<Widget> _errors(List<String> errors) => [
  for (final e in errors)
    Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Text(
        e,
        style: AdminTypography.caption.copyWith(color: AppColors.danger),
      ),
    ),
];

Widget _saveButton(
  String label,
  bool saving,
  bool blocked,
  VoidCallback onSave,
) => Padding(
  padding: const EdgeInsets.only(top: AppSpacing.sm),
  child: PrimaryButton(
    label: saving ? 'Saving…' : label,
    loading: saving,
    onPressed: saving || blocked ? null : onSave,
  ),
);

// --- Support and on-call numbers ------------------------------------------

/// The number customers are told to call, and who gets the SMS when an SOS waits.
class SupportNumbersCard extends StatefulWidget {
  const SupportNumbersCard({
    super.key,
    required this.support,
    required this.oncall,
    required this.onSave,
  });

  final Map? support;
  final Map? oncall;
  final SettingsSave onSave;

  @override
  State<SupportNumbersCard> createState() => _SupportNumbersCardState();
}

class _SupportNumbersCardState extends State<SupportNumbersCard> {
  final _support = TextEditingController();
  final _oncall = TextEditingController();
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _reset();
  }

  @override
  void didUpdateWidget(covariant SupportNumbersCard old) {
    super.didUpdateWidget(old);
    if (_sig(old.support) != _sig(widget.support) ||
        _sig(old.oncall) != _sig(widget.oncall)) {
      _reset();
    }
  }

  /// Only a value set here is editable; one from the server configuration is
  /// shown as a hint so saving does not silently copy it into the admin value.
  void _reset() {
    final s = widget.support, o = widget.oncall;
    _support.text =
        s?['source'] == 'admin' ? (s?['value'] ?? '').toString() : '';
    _oncall.text =
        o?['source'] == 'admin'
            ? ((o?['value'] as List?) ?? const []).join('\n')
            : '';
  }

  @override
  void dispose() {
    _support.dispose();
    _oncall.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final body = supportNumbersPayload(_support.text, _oncall.text);
    setState(() => _saving = true);
    await widget.onSave(
      what: 'support and on-call numbers',
      changes: describeNumberChanges(widget.support, widget.oncall, body),
      body: body,
      okText: 'Saved. The app picks this up within a minute.',
    );
    if (mounted) setState(() => _saving = false);
  }

  String? _inherited(Map? setting, String shown) =>
      setting?['source'] == 'env' && shown.isNotEmpty
          ? 'Now using $shown from the server configuration.'
          : null;

  @override
  Widget build(BuildContext context) {
    final s = widget.support, o = widget.oncall;
    final errors = validateSupportNumbers(_support.text, _oncall.text);
    final supportHint = _inherited(s, (s?['value'] ?? '').toString());
    final oncallHint = _inherited(
      o,
      ((o?['value'] as List?) ?? const []).join(', '),
    );
    final noSupport = s != null && '${s['value'] ?? ''}'.isEmpty;
    final noOncall = o != null && ((o['value'] as List?) ?? const []).isEmpty;
    return SettingsSection(
      title: 'Support and on-call numbers',
      intro:
          'The number customers call from the app, and the people who are texted '
          'when an SOS has waited too long without an answer.',
      source: s?['source']?.toString(),
      children: [
        if (noSupport)
          const _Banner(
            'No support number is set. The app dials the number built into it, '
            'which may be out of date.',
          ),
        if (noOncall)
          const _Banner(
            'No on-call number is set. Nobody is texted when an SOS goes unanswered.',
          ),
        AdminLabeledField(
          label: 'Support number (every "Call us" button in the customer app)',
          child: _withHint(
            TextField(
              controller: _support,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(hintText: '+974 0000 0000'),
              onChanged: (_) => setState(() {}),
            ),
            supportHint,
          ),
        ),
        AdminLabeledField(
          label: 'On-call numbers (one per line, up to $maxOncallNumbers)',
          child: _withHint(
            TextField(
              controller: _oncall,
              keyboardType: TextInputType.multiline,
              minLines: 3,
              maxLines: 6,
              decoration: const InputDecoration(
                hintText: '+974 0000 0001\n+974 0000 0002',
              ),
              onChanged: (_) => setState(() {}),
            ),
            oncallHint,
          ),
        ),
        _hint(
          'Call the support number yourself after saving, at the hour it is least '
          'likely to be answered. Leaving a field empty removes the number set here '
          'and falls back to the server configuration.',
        ),
        ..._errors(errors),
        _saveButton('Save numbers', _saving, errors.isNotEmpty, _save),
      ],
    );
  }
}

// --- Customer phone numbers -----------------------------------------------

/// Which countries' phone numbers customers may sign up and get codes on.
class PhoneCountriesCard extends StatefulWidget {
  const PhoneCountriesCard({
    super.key,
    required this.setting,
    required this.countries,
    required this.onSave,
  });

  final Map? setting;
  final List<DialCountry> countries;
  final SettingsSave onSave;

  @override
  State<PhoneCountriesCard> createState() => _PhoneCountriesCardState();
}

class _PhoneCountriesCardState extends State<PhoneCountriesCard> {
  String _mode = 'qatar';
  List<String> _codes = [qatarCode];
  String _search = '';
  List<DialCountry> _shown = const [];
  Map<String, String> _names = const {};
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _reset();
    _index();
  }

  @override
  void didUpdateWidget(covariant PhoneCountriesCard old) {
    super.didUpdateWidget(old);
    if (_sig(old.setting) != _sig(widget.setting)) _reset();
    if (!identical(old.countries, widget.countries)) _index();
  }

  void _reset() {
    final value = widget.setting?['value'] as Map?;
    if (value == null) return;
    _mode = phoneModeOf(value);
    final codes =
        ((value['codes'] as List?) ?? const []).map((c) => '$c').toList();
    _codes = codes.isEmpty ? [qatarCode] : codes;
  }

  void _index() {
    _names = {for (final c in widget.countries) c.dialCode: c.name};
    _shown = filterCountries(widget.countries, _search);
  }

  String _nameOf(String code) => _names[code] ?? code;

  void _toggle(String code) => setState(() {
    _codes =
        _codes.contains(code)
            ? _codes.where((c) => c != code).toList()
            : [..._codes, code];
  });

  Future<void> _save() async {
    final policy = phonePolicyPayload(_mode, _codes);
    final before = widget.setting?['value'] as Map?;
    final from = describePhonePolicy(before, _nameOf);
    final to = describePhonePolicy(policy, _nameOf);
    setState(() => _saving = true);
    await widget.onSave(
      what: 'customer phone countries',
      changes:
          _sig(before) == _sig(policy) || from == to
              ? const []
              : ['$from → $to'],
      body: {'phone_countries': policy},
      okText: 'Saved. The app picks this up within a minute.',
      warning:
          _mode == 'all'
              ? 'Any international number will be able to request SMS codes.'
              : null,
    );
    if (mounted) setState(() => _saving = false);
  }

  Widget _choice(String value, String label) {
    final on = _mode == value;
    return InkWell(
      onTap: () => setState(() => _mode = value),
      borderRadius: BorderRadius.circular(8),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          children: [
            Icon(
              on ? Icons.radio_button_checked : Icons.radio_button_unchecked,
              color: on ? AppColors.primary : AppColors.muted,
              size: 22,
            ),
            const SizedBox(width: 10),
            Expanded(child: Text(label, style: AdminTypography.body)),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final errors = validatePhonePolicy(_mode, _codes);
    return SettingsSection(
      title: 'Customer phone numbers',
      intro:
          "Which countries' numbers customers can sign up with and receive "
          'verification codes on. Existing customers can always sign in.',
      source: widget.setting?['source']?.toString(),
      children: [
        _choice('qatar', 'Qatar only (+974)'),
        _choice('list', 'Selected countries'),
        _choice('all', 'All countries'),
        const SizedBox(height: AppSpacing.sm),
        if (_mode == 'all')
          const _Banner(
            'Any international number will be able to request SMS codes. That raises '
            'SMS cost and the risk of fake sign-ups from premium-rate numbers. Prefer '
            '"Selected countries" unless you need this.',
          ),
        if (_mode == 'list') ...[
          if (_codes.isEmpty) _hint('No country selected.'),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final code in _codes)
                InputChip(
                  label: Text('${_nameOf(code)} $code'),
                  onDeleted: () => _toggle(code),
                  deleteButtonTooltipMessage: 'Remove',
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          TextField(
            decoration: const InputDecoration(
              hintText: 'Search a country or code (e.g. India, +91)',
              prefixIcon: Icon(Icons.search),
            ),
            onChanged:
                (v) => setState(() {
                  _search = v;
                  _shown = filterCountries(widget.countries, v);
                }),
          ),
          const SizedBox(height: AppSpacing.sm),
          Container(
            height: 280,
            decoration: BoxDecoration(
              border: Border.all(color: AppColors.border),
              borderRadius: BorderRadius.circular(8),
            ),
            child:
                _shown.isEmpty
                    ? Center(
                      child: _hint(
                        widget.countries.isEmpty
                            ? 'Loading countries…'
                            : 'No country matches.',
                      ),
                    )
                    : ListView.builder(
                      itemCount: _shown.length,
                      itemExtent: 48,
                      itemBuilder: (_, i) {
                        final c = _shown[i];
                        return CheckboxListTile(
                          dense: true,
                          value: _codes.contains(c.dialCode),
                          onChanged: (_) => _toggle(c.dialCode),
                          controlAffinity: ListTileControlAffinity.leading,
                          title: Text(c.name, overflow: TextOverflow.ellipsis),
                          secondary: Text(
                            c.dialCode,
                            style: AdminTypography.caption.copyWith(
                              color: AppColors.muted,
                            ),
                          ),
                        );
                      },
                    ),
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
        _hint(
          'Check with your SMS provider that it delivers to every country you allow, '
          'and send yourself a test code after changing this.',
        ),
        ..._errors(errors),
        _saveButton('Save phone countries', _saving, errors.isNotEmpty, _save),
      ],
    );
  }
}

// --- Service areas --------------------------------------------------------

class _UpperCase extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) => newValue.copyWith(text: newValue.text.toUpperCase());
}

const _boundLabels = [
  ('maxLat', 'North (max latitude)'),
  ('minLat', 'South (min latitude)'),
  ('minLng', 'West (min longitude)'),
  ('maxLng', 'East (max longitude)'),
];

/// Where customers can request SOS and book services.
class ServiceAreasCard extends StatefulWidget {
  const ServiceAreasCard({
    super.key,
    required this.setting,
    required this.presets,
    required this.onSave,
  });

  final Map? setting;
  final List<Map<String, dynamic>> presets;
  final SettingsSave onSave;

  @override
  State<ServiceAreasCard> createState() => _ServiceAreasCardState();
}

class _ServiceAreasCardState extends State<ServiceAreasCard> {
  List<AreaRow> _rows = [];
  String _preset = '';
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _rows = areasToForm(widget.setting?['value'] as List?);
  }

  @override
  void didUpdateWidget(covariant ServiceAreasCard old) {
    super.didUpdateWidget(old);
    if (_sig(old.setting) != _sig(widget.setting)) {
      _rows = areasToForm(widget.setting?['value'] as List?);
    }
  }

  void _add() {
    final chosen = widget.presets.where((p) => p['id'] == _preset).firstOrNull;
    setState(() {
      _rows = [..._rows, newAreaRow(chosen, _rows)];
      _preset = '';
    });
  }

  Future<void> _remove(AreaRow row) async {
    final ok = await confirmAction(
      context,
      title:
          'Remove ${row.name.trim().isEmpty ? 'this area' : row.name.trim()}?',
      message: 'It is only removed when you press Save service areas.',
      confirm: 'Remove',
      danger: true,
    );
    if (ok && mounted) {
      setState(() => _rows = _rows.where((r) => r != row).toList());
    }
  }

  Future<void> _save() async {
    final payload = areasPayload(_rows);
    setState(() => _saving = true);
    await widget.onSave(
      what: 'service areas',
      changes: describeAreaChanges(widget.setting?['value'] as List?, payload),
      body: {'service_areas': payload},
      okText: 'Saved. The app and the API pick this up within a minute.',
      warning:
          sosOffEverywhere(_rows)
              ? 'SOS is switched off in every area. Customers will not be able to '
                  'request SOS anywhere.'
              : null,
    );
    if (mounted) setState(() => _saving = false);
  }

  Widget _row(AreaRow row) {
    final mapUrl = areaMapUrl(row);
    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.pageBackground,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                flex: 3,
                child: AdminLabeledField(
                  label: 'Area name',
                  child: TextFormField(
                    key: ValueKey('${row.key}-name'),
                    initialValue: row.name,
                    onChanged: (v) => setState(() => row.name = v),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                flex: 2,
                child: AdminLabeledField(
                  label: 'Country code',
                  child: TextFormField(
                    key: ValueKey('${row.key}-country'),
                    initialValue: row.country,
                    maxLength: 2,
                    textCapitalization: TextCapitalization.characters,
                    inputFormatters: [_UpperCase()],
                    decoration: const InputDecoration(
                      hintText: 'QA',
                      counterText: '',
                    ),
                    onChanged:
                        (v) => setState(() => row.country = v.toUpperCase()),
                  ),
                ),
              ),
            ],
          ),
          Row(
            children: [
              Expanded(
                child: SwitchListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: const Text(
                    'SOS',
                    style: TextStyle(fontWeight: FontWeight.w700),
                  ),
                  value: row.sos,
                  onChanged: (v) => setState(() => row.sos = v),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: SwitchListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: const Text(
                    'Services',
                    style: TextStyle(fontWeight: FontWeight.w700),
                  ),
                  value: row.services,
                  onChanged: (v) => setState(() => row.services = v),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          for (final pair in [
            _boundLabels.sublist(0, 2),
            _boundLabels.sublist(2),
          ])
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final (field, label) in pair) ...[
                  if (field != pair.first.$1) const SizedBox(width: 8),
                  Expanded(
                    child: AdminLabeledField(
                      label: label,
                      child: TextFormField(
                        key: ValueKey('${row.key}-$field'),
                        initialValue: row.bounds[field],
                        keyboardType: const TextInputType.numberWithOptions(
                          decimal: true,
                          signed: true,
                        ),
                        onChanged: (v) => setState(() => row.bounds[field] = v),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              _pill(row.sos ? 'SOS on' : 'SOS off', row.sos),
              _pill(
                row.services ? 'Services on' : 'Services off',
                row.services,
              ),
              if (mapUrl != null)
                SmallAction(
                  label: 'Open in Google Maps',
                  icon: Icons.map_outlined,
                  onPressed: () => openMaps(context, url: mapUrl),
                ),
              SmallAction(
                label: 'Remove',
                icon: Icons.delete_outline,
                onPressed: () => _remove(row),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _pill(String text, bool on) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    decoration: BoxDecoration(
      color: on ? const Color(0xFFECFDF3) : AppColors.selection,
      borderRadius: BorderRadius.circular(999),
    ),
    child: Text(
      text,
      style: AdminTypography.caption.copyWith(
        fontWeight: FontWeight.w600,
        color: on ? const Color(0xFF027A48) : AppColors.muted,
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final errors = validateAreas(_rows);
    final unused =
        widget.presets
            .where((p) => !_rows.any((r) => r.id == p['id']))
            .toList();
    return SettingsSection(
      title: 'Service areas',
      intro:
          'Where customers can request SOS and book services. A request from outside '
          'every area is refused. Each area is a rectangle on the map; switch SOS and '
          'services on per area.',
      source: widget.setting?['source']?.toString(),
      children: [
        for (final row in _rows) _row(row),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: DropdownButtonFormField<String>(
                key: ValueKey('preset:$_preset:${unused.length}'),
                initialValue: _preset,
                isExpanded: true,
                onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
                items: [
                  const DropdownMenuItem(
                    value: '',
                    child: Text('Custom area (empty)'),
                  ),
                  for (final p in unused)
                    DropdownMenuItem(
                      value: '${p['id']}',
                      child: Text(
                        '${p['name']} (approximate rectangle)',
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
                onChanged: (v) => setState(() => _preset = v ?? ''),
              ),
            ),
            const SizedBox(width: 8),
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: SmallAction(
                label: 'Add area',
                icon: Icons.add,
                onPressed: _add,
              ),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.sm),
        _hint(
          'New areas are added switched off. The country rectangles are rough outlines '
          'that reach past the border; tighten them to the cities you actually serve. '
          'Dispatchers and technicians for a new area must be set up before you switch '
          'SOS on there.',
        ),
        ..._errors(errors),
        _saveButton('Save service areas', _saving, errors.isNotEmpty, _save),
      ],
    );
  }
}

// --- Service bookings -----------------------------------------------------

/// Which services customers can book, when, and how bookings are chased.
class ServiceBookingCard extends StatefulWidget {
  const ServiceBookingCard({
    super.key,
    required this.setting,
    required this.onSave,
  });
  final Map? setting;
  final SettingsSave onSave;

  @override
  State<ServiceBookingCard> createState() => _ServiceBookingCardState();
}

class _ServiceBookingCardState extends State<ServiceBookingCard> {
  late BookingForm _form;
  int _generation = 0;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _form = bookingToForm(widget.setting?['value'] as Map?);
  }

  @override
  void didUpdateWidget(covariant ServiceBookingCard old) {
    super.didUpdateWidget(old);
    if (_sig(old.setting) != _sig(widget.setting)) {
      _form = bookingToForm(widget.setting?['value'] as Map?);
      _generation++;
    }
  }

  Future<void> _save() async {
    final body = bookingPayload(_form);
    setState(() => _saving = true);
    await widget.onSave(
      what: 'service bookings',
      changes: describeBookingChanges(widget.setting?['value'] as Map?, body),
      body: {'service_booking': body},
      okText: 'Service bookings saved',
    );
    if (mounted) setState(() => _saving = false);
  }

  Widget _number(String key, String label, String hint) => AdminLabeledField(
    label: label,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextFormField(
          key: ValueKey('$_generation-$key'),
          initialValue: _form.numbers[key],
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          onChanged: (v) => setState(() => _form.numbers[key] = v),
        ),
        const SizedBox(height: 4),
        Text(
          hint,
          style: AdminTypography.caption.copyWith(color: AppColors.muted),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final errors = validateBooking(_form);
    return SettingsSection(
      title: 'Service bookings',
      intro:
          'Which services customers can book in the app, whether each can be asked '
          'for right now, and how bookings are followed up.',
      source: widget.setting?['source']?.toString(),
      children: [
        for (final s in _form.services)
          Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.fromLTRB(12, 8, 4, 4),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  s.type,
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                    color: s.enabled ? AppColors.text : AppColors.muted,
                  ),
                ),
                SwitchListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Offered in the app'),
                  subtitle: Text(s.enabled ? 'On' : 'Off'),
                  value: s.enabled,
                  onChanged: (v) => setState(() => s.enabled = v),
                ),
                SwitchListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Can be asked for now'),
                  subtitle: Text(
                    s.allowNow ? 'Now or a booked time' : 'Booked time only',
                  ),
                  value: s.allowNow,
                  onChanged:
                      s.enabled ? (v) => setState(() => s.allowNow = v) : null,
                ),
              ],
            ),
          ),
        const SizedBox(height: AppSpacing.sm),
        _number(
          'slot_capacity',
          'Bookings per time',
          'How many bookings one half-hour time takes. 0 means no limit.',
        ),
        _number(
          'unanswered_minutes',
          'Alert staff after (minutes)',
          'A booking still without a job after this long is raised again. 0 means never.',
        ),
        _number(
          'reminder_minutes',
          'Remind the customer (minutes before)',
          'A notification before a booked time. 0 means no reminder.',
        ),
        _hint(
          'A service switched off disappears from the app and cannot be booked. '
          'Bookings already made are not affected.',
        ),
        ..._errors(errors),
        _saveButton('Save service bookings', _saving, errors.isNotEmpty, _save),
      ],
    );
  }
}
