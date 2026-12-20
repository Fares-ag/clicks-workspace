import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/primary_button.dart';
import '../../core/forms/form_fields.dart';
import '../../core/helper/phone_utils.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'onboarding_logic.dart';
import 'onboarding_widgets.dart';

/// Add customer: create the app account for an existing customer.
/// The number comes first: what the business already knows about it (name,
/// cars on past jobs) fills the rest with one tap.
class AddOnboardingScreen extends StatefulWidget {
  const AddOnboardingScreen({super.key});

  @override
  State<AddOnboardingScreen> createState() => _AddOnboardingScreenState();
}

class _AddOnboardingScreenState extends State<AddOnboardingScreen> {
  // The country the app works in (+974 when not known).
  String _countryCode = phoneDefaultCode();
  String _local = '';
  final _first = TextEditingController();
  final _last = TextEditingController();
  final _email = TextEditingController();
  final _note = TextEditingController();
  final _lastFocus = FocusNode();
  final List<CarDraft> _cars = [];

  String? _problem;
  String? _existingId;
  bool _saving = false;

  // Number lookup.
  Timer? _lookupTimer;
  String _lookupPhone = '';
  Map<String, dynamic>? _lookup;
  bool _lookingUp = false;

  @override
  void initState() {
    super.initState();
    // Ready for the first car and for cars from past jobs.
    OnbCatalog.makes();
  }

  @override
  void dispose() {
    _lookupTimer?.cancel();
    _first.dispose();
    _last.dispose();
    _email.dispose();
    _note.dispose();
    _lastFocus.dispose();
    super.dispose();
  }

  String get _fullPhone => _local.isEmpty ? '' : toE164(_local, _countryCode);
  bool get _phoneComplete => _local.length >= minLocalLength;

  /// The lookup for the number as it is now (an older answer is not shown).
  Map<String, dynamic>? get _shownLookup =>
      _lookupPhone.isNotEmpty && _lookupPhone == _fullPhone ? _lookup : null;

  bool get _blocked {
    final l = _shownLookup;
    if (l == null || l['valid'] != true) return false;
    return l['account'] != null || l['allowed'] != true;
  }

  void _phoneChanged() {
    _lookupTimer?.cancel();
    if (!_phoneComplete) {
      setState(() {
        _lookupPhone = '';
        _lookup = null;
      });
      return;
    }
    final phone = _fullPhone;
    // Look the number up shortly after the last digit is typed.
    _lookupTimer = Timer(
      const Duration(milliseconds: 400),
      () => _runLookup(phone),
    );
  }

  Future<void> _runLookup(String phone) async {
    setState(() {
      _lookupPhone = phone;
      _lookingUp = true;
    });
    final res = await DioHelper.getData(
      url: OnboardingApi.lookup,
      query: {'phone': phone},
    );
    if (!mounted || phone != _lookupPhone) return;
    setState(() {
      _lookingUp = false;
      _lookup = DioHelper.isOk(res) && res.data is Map ? asMap(res.data) : null;
    });
  }

  void _useName(String name) {
    final parts = splitName(name);
    setState(() {
      _first.text = parts.first;
      _last.text = parts.last;
    });
  }

  Future<void> _useCar(Map known) async {
    await OnbCatalog.makes();
    if (!mounted) return;
    final makeId = OnbCatalog.makeIdByName(str(known['make']));
    setState(() {
      _cars.removeWhere((c) => !c.isStarted);
      _cars.add(
        CarDraft(
          makeId: makeId,
          modelHint: makeId.isEmpty ? '' : str(known['model']),
          year: str(known['year']) == 'null' ? '' : str(known['year']),
          plate: str(known['plate']),
        ),
      );
    });
  }

  Future<void> _submit() async {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _problem = null;
      _existingId = null;
    });
    if (_first.text.trim().isEmpty || _last.text.trim().isEmpty) {
      setState(() => _problem = "Enter the customer's first and last name.");
      return;
    }
    if (!_phoneComplete) {
      setState(() => _problem = "Enter the customer's mobile number.");
      return;
    }
    final started = _cars.where((c) => c.isStarted).toList();
    for (var i = 0; i < started.length; i++) {
      final issue = started[i].problem(i + 1);
      if (issue.isNotEmpty) {
        setState(() => _problem = '$issue.');
        return;
      }
    }
    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: OnboardingApi.list,
      data: {
        'first_name': _first.text.trim(),
        'last_name': _last.text.trim(),
        'phone_number': _fullPhone,
        'email': _email.text.trim(),
        'note': _note.text.trim(),
        'vehicles': started.map((c) => c.toPayload()).toList(),
      },
    );
    if (!mounted) return;
    setState(() => _saving = false);
    final id = str(asMap(asMap(res.data)['onboarding'])['id']);
    if (DioHelper.isOk(res) && id.isNotEmpty) {
      Navigator.of(context).pushReplacementNamed('/onboarding/$id');
      return;
    }
    setState(() {
      _problem =
          DioHelper.errorMessage(res) ??
          'The account could not be created. Try again.';
      final existing = str(asMap(res.data)['onboarding_id']);
      _existingId = existing.isEmpty ? null : existing;
    });
  }

  @override
  Widget build(BuildContext context) {
    final started = _cars.isNotEmpty;
    return AdminPageContent(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 48),
      children: [
        const AdminDetailHeader(title: 'Add customer'),
        const SizedBox(height: AppSpacing.md),
        OnbSection(
          title: 'Customer',
          children: [
            AdminLabeledField(
              label: 'Mobile number',
              required: true,
              child: PhoneInputField(
                localDigits: _local,
                countryCode: _countryCode,
                onLocalChanged: (v) {
                  setState(() => _local = v);
                  _phoneChanged();
                },
                onCountryChanged: (c) {
                  setState(() => _countryCode = c);
                  _phoneChanged();
                },
              ),
            ),
            _LookupPanel(
              lookup: _shownLookup,
              loading:
                  _lookupPhone.isNotEmpty && _lookingUp && _shownLookup == null,
              onUseName: _useName,
              onUseCar: _useCar,
              onOpen:
                  (id) => Navigator.of(context).pushNamed('/onboarding/$id'),
            ),
            AdminLabeledField(
              label: 'First name',
              required: true,
              child: TextField(
                controller: _first,
                keyboardType: TextInputType.name,
                textCapitalization: TextCapitalization.words,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.givenName],
                inputFormatters: [LengthLimitingTextInputFormatter(50)],
                onSubmitted: (_) => _lastFocus.requestFocus(),
              ),
            ),
            AdminLabeledField(
              label: 'Last name',
              required: true,
              child: TextField(
                controller: _last,
                focusNode: _lastFocus,
                keyboardType: TextInputType.name,
                textCapitalization: TextCapitalization.words,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.familyName],
                inputFormatters: [LengthLimitingTextInputFormatter(50)],
              ),
            ),
            AdminLabeledField(
              label: 'Email (optional)',
              child: TextField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                textInputAction: TextInputAction.done,
                autocorrect: false,
                enableSuggestions: false,
                autofillHints: const [AutofillHints.email],
                decoration: const InputDecoration(
                  hintText: 'The customer can add it later in the app',
                ),
              ),
            ),
          ],
        ),
        OnbSection(
          title: 'Cars (optional)',
          children: [
            if (!started)
              const OnbHint(
                'Cars added here are already in the app when the customer signs in.',
              ),
            for (var i = 0; i < _cars.length; i++)
              CarFields(
                key: ValueKey(_cars[i].key),
                car: _cars[i],
                title: 'Car ${i + 1}',
                onChanged: () => setState(() {}),
                onRemove: () => setState(() => _cars.removeAt(i)),
              ),
            Align(
              alignment: Alignment.centerLeft,
              child: OutlinedButton.icon(
                onPressed: () => setState(() => _cars.add(CarDraft())),
                icon: const Icon(Icons.add, size: 18),
                label: Text(started ? 'Add another car' : 'Add a car'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.primary,
                  side: const BorderSide(color: AppColors.primaryLine),
                  minimumSize: const Size(0, 42),
                ),
              ),
            ),
          ],
        ),
        OnbSection(
          title: 'Note (optional)',
          children: [
            TextField(
              controller: _note,
              minLines: 3,
              maxLines: 6,
              keyboardType: TextInputType.multiline,
              textCapitalization: TextCapitalization.sentences,
              inputFormatters: [LengthLimitingTextInputFormatter(2000)],
              decoration: const InputDecoration(
                hintText: 'Anything the next person should know',
              ),
            ),
          ],
        ),
        const OnbHint(
          'No password is set here. The customer taps Sign in in the app and receives a code on this number.',
        ),
        if (_problem != null)
          OnbBox(
            kind: OnbBoxKind.stop,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  _problem!,
                  style: const TextStyle(color: AppColors.danger),
                ),
                if (_existingId != null)
                  OnbLink(
                    'Open this customer',
                    onTap:
                        () => Navigator.of(
                          context,
                        ).pushNamed('/onboarding/$_existingId'),
                  ),
              ],
            ),
          ),
        const SizedBox(height: AppSpacing.sm),
        Row(
          children: [
            Expanded(
              child: PrimaryButton(
                label: 'Cancel',
                outlined: true,
                onPressed:
                    _saving ? null : () => Navigator.of(context).maybePop(),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: PrimaryButton(
                label: _saving ? 'Creating…' : 'Create account',
                loading: _saving,
                onPressed: _saving || _blocked ? null : _submit,
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// What the business already knows about the number being typed.
class _LookupPanel extends StatelessWidget {
  const _LookupPanel({
    required this.lookup,
    required this.loading,
    required this.onUseName,
    required this.onUseCar,
    required this.onOpen,
  });

  final Map<String, dynamic>? lookup;
  final bool loading;
  final ValueChanged<String> onUseName;
  final ValueChanged<Map> onUseCar;
  final ValueChanged<String> onOpen;

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return const Padding(
        padding: EdgeInsets.only(bottom: 12),
        child: OnbHint('Checking this number…'),
      );
    }
    final l = lookup;
    if (l == null || l['valid'] != true) return const SizedBox.shrink();

    final account = l['account'];
    if (account is Map) {
      final id = str(account['onboarding_id']);
      final why =
          account['deleted'] == true
              ? 'The account was deleted. The customer can bring it back by signing up in the app again.'
              : account['claimed'] == true
              ? 'The customer is already using the app with this number.'
              : 'It was created here and is waiting for the customer to sign in.';
      return OnbBox(
        kind: OnbBoxKind.stop,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'This number already has an account (${str(account['name']).isEmpty ? 'no name' : str(account['name'])}).',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            Text(why),
            if (id.isNotEmpty)
              OnbLink('Open this customer', onTap: () => onOpen(id)),
          ],
        ),
      );
    }
    if (l['allowed'] != true) {
      return const OnbBox(
        kind: OnbBoxKind.stop,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'This country is not open for sign-up.',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
            Text('A full admin can allow it under App Settings.'),
          ],
        ),
      );
    }

    final history = asMap(l['history']);
    final count = asInt(history['count']);
    if (count == 0) {
      return const Padding(
        padding: EdgeInsets.only(bottom: 4),
        child: OnbHint(
          'No past jobs under this number. You can still create the account.',
        ),
      );
    }
    final names =
        (history['names'] is List ? history['names'] as List : const [])
            .map((e) => '$e')
            .toList();
    final cars = asMapList(history['vehicles']);
    final spent = num.tryParse('${history['total_spent']}') ?? 0;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: OnbBox(
        kind: OnbBoxKind.good,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'We know this number: $count job${count == 1 ? '' : 's'}, last on '
              '${formatDate(history['last_job_at'])}'
              '${spent > 0 ? ', ${formatMoney(spent)} spent' : ''}.',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            if (names.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text('Name on past jobs', style: AdminTypography.caption),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final name in names)
                    ActionChip(
                      label: Text('$name · use'),
                      onPressed: () => onUseName(name),
                    ),
                ],
              ),
            ],
            if (cars.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text('Cars on past jobs', style: AdminTypography.caption),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final car in cars)
                    ActionChip(
                      label: Text('${knownCarText(car)} · add'),
                      onPressed: () => onUseCar(car),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
