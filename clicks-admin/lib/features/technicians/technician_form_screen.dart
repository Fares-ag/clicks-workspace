import 'package:dio/dio.dart';
import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/constants/job_types.dart';
import '../../core/forms/form_fields.dart';
import '../../core/helper/phone_utils.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'media.dart';
import 'technician_actions.dart';
import 'technician_api.dart';

/// Add Technician (no [technicianId]) or Edit Technician, full screen.
/// Returns true when saved.
Future<bool> openTechnicianForm(
  BuildContext context, {
  String? technicianId,
}) async {
  final saved = await Navigator.of(context).push<bool>(
    MaterialPageRoute(
      fullscreenDialog: true,
      builder:
          (_) => LeaveFormGuard(
            child: TechnicianFormScreen(technicianId: technicianId),
          ),
    ),
  );
  if (saved == true && context.mounted) {
    showToast(
      context,
      technicianId == null
          ? 'Technician added successfully'
          : 'Technician updated successfully',
    );
  }
  return saved == true;
}

class TechnicianFormScreen extends StatefulWidget {
  const TechnicianFormScreen({super.key, this.technicianId});
  final String? technicianId;

  @override
  State<TechnicianFormScreen> createState() => _TechnicianFormScreenState();
}

class _TechnicianFormScreenState extends State<TechnicianFormScreen> {
  bool get _editing => widget.technicianId != null;
  // Email, password, photo and documents are changed by admins only; the
  // server refuses them from other roles.
  final bool _full = AdminRoles.currentIsFullAdmin;

  final _first = TextEditingController();
  final _last = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  String _phone = '';
  // The country the app works in (+974 when not known).
  String _countryCode = phoneDefaultCode();
  final Set<String> _expertise = {};
  final Map<String, PickedUpload> _files = {};
  String _workPermitExpiry = '';
  String _licenseExpiry = '';
  bool _showPassword = false;
  bool _showConfirm = false;

  Map<String, dynamic>? _record;
  bool _loading = false;
  bool _saving = false;
  String? _loadError;
  String? _saveError;
  Map<String, String> _errors = {};

  @override
  void initState() {
    super.initState();
    if (_editing) _load();
  }

  @override
  void dispose() {
    _first.dispose();
    _last.dispose();
    _email.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    var filled = false;
    final res = await DioHelper.getWithMemory(
      url: TechApi.technician(widget.technicianId!),
      query: const {'files': '0'},
      onData: (data) {
        // Fill once: a fresh answer must not wipe what is being typed.
        if (filled || !mounted || data is! Map || data['technician'] is! Map) {
          return;
        }
        filled = true;
        _fill(Map<String, dynamic>.from(data['technician'] as Map));
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (!filled) {
        _loadError =
            DioHelper.errorMessage(res) ?? 'Could not load the technician';
      }
    });
  }

  void _fill(Map<String, dynamic> t) {
    final phone = txt(t, 'phone');
    final cc = countryCodeFromPhone(phone);
    setState(() {
      _record = t;
      _first.text = txt(t, 'firstName');
      _last.text = txt(t, 'lastName');
      _email.text = txt(t, 'email');
      _countryCode = cc;
      _phone = toLocalDigits(phone, cc);
      _expertise
        ..clear()
        ..addAll(
          ((t['expertise'] as List?) ?? const []).map((e) => e.toString()),
        );
      _workPermitExpiry = dayOf(t['workPermitExpiration']);
      _licenseExpiry = dayOf(t['drivingLicenseExpiration']);
    });
  }

  Map<String, String> _validate() {
    final e = <String, String>{};
    if (_first.text.trim().isEmpty) e['firstName'] = 'First Name required.';
    if (_last.text.trim().isEmpty) e['lastName'] = 'Last Name required.';
    if (_email.text.trim().isEmpty) e['email'] = 'Email Address required.';
    if (_phone.isEmpty) {
      e['phone'] = 'Phone required.';
    } else if (!isValidLocalPhone(_phone, _countryCode)) {
      e['phone'] =
          'Enter the ${localLengthHint(_countryCode)} local number (without $_countryCode).';
    }
    if (_expertise.isEmpty) e['expertise'] = 'At least one expertise required.';
    final p = _password.text;
    final c = _confirm.text;
    if (!_editing) {
      if (!_files.containsKey('profileImage')) {
        e['profileImage'] = 'Profile Image required.';
      }
      if (p.isEmpty) {
        e['password'] =
            'Please enter password.\nPassword must be at least 8 characters, including numbers and special characters.';
      } else if (!strongPassword(p)) {
        e['password'] =
            'Password must be at least 8 characters, including numbers and special characters.';
      }
      if (c.isEmpty) e['confirmPassword'] = 'Confirm Password required.';
      if (!_files.containsKey('workPermitFront')) {
        e['workPermitFront'] = 'Please upload the front side of work permit.';
      }
      if (!_files.containsKey('workPermitBack')) {
        e['workPermitBack'] = 'Please upload the back side of work permit.';
      }
      if (_workPermitExpiry.isEmpty) {
        e['workPermitExpiry'] = 'Work permit expiration date is required.';
      }
      if (!_files.containsKey('licenseFront')) {
        e['licenseFront'] = 'Please upload the front side of drivers license.';
      }
      if (!_files.containsKey('licenseBack')) {
        e['licenseBack'] = 'Please upload the back side of drivers license.';
      }
      if (_licenseExpiry.isEmpty) {
        e['licenseExpiry'] = 'Driving License expiration date is required.';
      }
    } else if (p.isNotEmpty) {
      if (!strongPassword(p)) {
        e['password'] =
            'Password must be at least 8 characters, including numbers and special characters.';
      }
      if (c.isEmpty) e['confirmPassword'] = 'Confirm Password required.';
    }
    if (p.isNotEmpty && c.isNotEmpty && p != c) {
      e['confirmPassword'] = 'Passwords do not match.';
    }
    return e;
  }

  Future<void> _submit() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final errors = _validate();
    setState(() {
      _errors = errors;
      _saveError = null;
    });
    if (errors.isNotEmpty) {
      showToast(context, 'Please check the highlighted fields.', error: true);
      return;
    }
    final entries = <MapEntry<String, String>>[
      MapEntry('firstName', _first.text.trim()),
      MapEntry('lastName', _last.text.trim()),
      MapEntry('phone', toE164(_phone, _countryCode)),
      for (final x in _expertise) MapEntry('expertise', x),
    ];
    final files = <MapEntry<String, MultipartFile>>[];
    if (!_editing) {
      // Never log this form: it holds the new password.
      entries.addAll([
        MapEntry('email', _email.text.trim()),
        MapEntry('password', _password.text),
        MapEntry('workPermitExpiry', _workPermitExpiry),
        MapEntry('licenseExpiry', _licenseExpiry),
      ]);
      for (final f in _files.entries) {
        files.add(MapEntry(f.key, f.value.toMultipart()));
      }
    } else if (_full) {
      entries.add(MapEntry('email', _email.text.trim()));
      if (_password.text.isNotEmpty) {
        entries.add(MapEntry('password', _password.text));
      }
      if (_workPermitExpiry.isNotEmpty) {
        entries.add(MapEntry('workPermitExpiration', _workPermitExpiry));
      }
      if (_licenseExpiry.isNotEmpty) {
        entries.add(MapEntry('drivingLicenseExpiration', _licenseExpiry));
      }
      const editNames = {
        'profileImage': 'profileImage',
        'workPermitFront': 'workPermitFront',
        'workPermitBack': 'workPermitBack',
        'licenseFront': 'drivingLicenseFront',
        'licenseBack': 'drivingLicenseBack',
      };
      for (final f in _files.entries) {
        files.add(MapEntry(editNames[f.key]!, f.value.toMultipart()));
      }
    }
    final form =
        FormData()
          ..fields.addAll(entries)
          ..files.addAll(files);

    setState(() => _saving = true);
    final res =
        _editing
            ? await DioHelper.putData(
              url: TechApi.technician(widget.technicianId!),
              data: form,
            )
            : await DioHelper.postData(url: TechApi.technicians, data: form);
    if (!mounted) return;
    setState(() => _saving = false);
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(true);
      return;
    }
    final msg =
        DioHelper.errorMessage(res) ??
        (_editing ? 'Error updating technician.' : 'Error submitting form.');
    setState(() => _saveError = msg);
    showToast(context, msg, error: true);
  }

  void _pick(String field, PickedUpload f) => setState(() {
    _files[field] = f;
    _errors.remove(field);
  });

  String? _onFile(String recordField, {bool picture = false}) {
    if (!_editing) return null;
    final group = _record?[picture ? 'picturesOnFile' : 'documentsOnFile'];
    final present = group is Map && group[recordField] == true;
    return present ? (picture ? 'Current Image' : 'Current File') : null;
  }

  Widget _text(
    String label,
    TextEditingController c,
    String key, {
    TextInputType? keyboard,
    bool enabled = true,
    String? helper,
  }) {
    return AdminLabeledField(
      label: label,
      required: true,
      child: TextField(
        controller: c,
        enabled: enabled,
        keyboardType: keyboard,
        decoration: InputDecoration(
          errorText: _errors[key],
          errorMaxLines: 3,
          helperText: helper,
        ),
        onChanged: (_) {
          if (_errors.containsKey(key)) setState(() => _errors.remove(key));
        },
      ),
    );
  }

  Widget _passwordField(
    String label,
    TextEditingController c,
    String key,
    bool shown,
    VoidCallback flip,
  ) {
    return AdminLabeledField(
      label: label,
      required: !_editing,
      child: TextField(
        controller: c,
        obscureText: !shown,
        autocorrect: false,
        enableSuggestions: false,
        decoration: InputDecoration(
          errorText: _errors[key],
          errorMaxLines: 3,
          suffixIcon: IconButton(
            tooltip: shown ? 'Hide' : 'Show',
            icon: Icon(
              shown ? Icons.visibility_off_outlined : Icons.visibility_outlined,
            ),
            onPressed: flip,
          ),
        ),
        onChanged: (_) {
          if (_errors.containsKey(key)) setState(() => _errors.remove(key));
        },
      ),
    );
  }

  Widget _expertiseField() {
    return AdminLabeledField(
      label: 'Expertise',
      required: true,
      error: _errors['expertise'],
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Select expertise (must match job types)',
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final o in kJobTypes)
                FilterChip(
                  label: Text(o.label),
                  selected: _expertise.contains(o.value),
                  onSelected:
                      (on) => setState(() {
                        on
                            ? _expertise.add(o.value)
                            : _expertise.remove(o.value);
                        _errors.remove('expertise');
                      }),
                ),
              // An older skill not in today's list stays visible so it can be removed.
              for (final x in _expertise.where(
                (x) => !kJobTypes.any((o) => o.value == x),
              ))
                FilterChip(
                  label: Text(jobTypeLabel(x)),
                  selected: true,
                  onSelected: (_) => setState(() => _expertise.remove(x)),
                ),
            ],
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final title = _editing ? 'Edit Technician' : 'Add Technician';
    final subtitle =
        _editing
            ? 'Update technician details.'
            : 'Add your technician details.';
    final showAdminFields = !_editing || _full;
    final Widget body;
    if (_editing && _loading && _record == null) {
      body = const Center(child: CircularProgressIndicator(strokeWidth: 2));
    } else if (_editing && _record == null) {
      body = Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            _loadError ?? 'Loading technician data...',
            textAlign: TextAlign.center,
          ),
        ),
      );
    } else {
      body = ListView(
        padding: kPagePadding,
        children: [
          if (_saveError != null)
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.md),
              child: Text(
                _saveError!,
                style: AdminTypography.body.copyWith(color: AppColors.danger),
              ),
            ),
          AdminFormSection(
            title: 'Personal Information',
            children: [
              _text('First Name', _first, 'firstName'),
              _text('Last Name', _last, 'lastName'),
              _text(
                'Email Address',
                _email,
                'email',
                keyboard: TextInputType.emailAddress,
                enabled: showAdminFields,
                helper:
                    showAdminFields
                        ? null
                        : 'Only an Admin can change the email',
              ),
              AdminLabeledField(
                label: 'Phone',
                required: true,
                child: PhoneInputField(
                  localDigits: _phone,
                  countryCode: _countryCode,
                  error: _errors['phone'],
                  onLocalChanged:
                      (v) => setState(() {
                        _phone = v;
                        _errors.remove('phone');
                      }),
                  onCountryChanged: (v) => setState(() => _countryCode = v),
                ),
              ),
              _expertiseField(),
              if (showAdminFields) ...[
                UploadBox(
                  label: 'Profile Image',
                  required: !_editing,
                  file: _files['profileImage'],
                  onFileText: _onFile('profilePicture', picture: true),
                  error: _errors['profileImage'],
                  onPicked: (f) => _pick('profileImage', f),
                ),
                _passwordField(
                  'Password',
                  _password,
                  'password',
                  _showPassword,
                  () => setState(() => _showPassword = !_showPassword),
                ),
                _passwordField(
                  'Confirm Password',
                  _confirm,
                  'confirmPassword',
                  _showConfirm,
                  () => setState(() => _showConfirm = !_showConfirm),
                ),
                if (_editing)
                  Text(
                    'Leave the password empty to keep the current one.',
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.muted,
                    ),
                  ),
              ],
            ],
          ),
          if (showAdminFields) ...[
            const SizedBox(height: AppSpacing.lg),
            AdminFormSection(
              title: 'Required Documents',
              children: [
                UploadBox(
                  label: 'Work Permit Front',
                  required: !_editing,
                  file: _files['workPermitFront'],
                  onFileText: _onFile('workPermitFront'),
                  error: _errors['workPermitFront'],
                  onPicked: (f) => _pick('workPermitFront', f),
                ),
                UploadBox(
                  label: 'Work Permit Back',
                  required: !_editing,
                  file: _files['workPermitBack'],
                  onFileText: _onFile('workPermitBack'),
                  error: _errors['workPermitBack'],
                  onPicked: (f) => _pick('workPermitBack', f),
                ),
                DayField(
                  label: 'Expiration Date',
                  required: !_editing,
                  value: _workPermitExpiry,
                  error: _errors['workPermitExpiry'],
                  onChanged:
                      (v) => setState(() {
                        _workPermitExpiry = v;
                        _errors.remove('workPermitExpiry');
                      }),
                ),
                UploadBox(
                  label: 'Driving License Front',
                  required: !_editing,
                  file: _files['licenseFront'],
                  onFileText: _onFile('drivingLicenseFront'),
                  error: _errors['licenseFront'],
                  onPicked: (f) => _pick('licenseFront', f),
                ),
                UploadBox(
                  label: 'Driving License Back',
                  required: !_editing,
                  file: _files['licenseBack'],
                  onFileText: _onFile('drivingLicenseBack'),
                  error: _errors['licenseBack'],
                  onPicked: (f) => _pick('licenseBack', f),
                ),
                DayField(
                  label: 'Expiration Date',
                  required: !_editing,
                  value: _licenseExpiry,
                  error: _errors['licenseExpiry'],
                  onChanged:
                      (v) => setState(() {
                        _licenseExpiry = v;
                        _errors.remove('licenseExpiry');
                      }),
                ),
              ],
            ),
          ],
          const SizedBox(height: AppSpacing.lg),
          AdminFormActions(
            onCancel: () => Navigator.of(context).maybePop(),
            onSave: _submit,
            saveLabel: _editing ? 'Update' : 'Submit',
            loading: _saving,
          ),
        ],
      );
    }
    return Scaffold(
      backgroundColor: AppColors.pageBackground,
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.md,
                AppSpacing.md,
                AppSpacing.md,
                0,
              ),
              child: AdminDetailHeader(title: title, subtitle: subtitle),
            ),
            Expanded(child: body),
          ],
        ),
      ),
    );
  }
}
