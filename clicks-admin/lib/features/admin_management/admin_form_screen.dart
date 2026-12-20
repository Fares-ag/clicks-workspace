import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/forms/form_fields.dart';
import '../../core/helper/phone_utils.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import 'admin_api.dart';

/// Opens Add New Admin, or Edit Admin when [admin] is given.
/// Returns true when it saved.
Future<bool?> openAdminForm(
  BuildContext context, {
  Map<String, dynamic>? admin,
}) {
  return Navigator.of(context).push<bool>(
    MaterialPageRoute(builder: (_) => AdminFormScreen(admin: admin)),
  );
}

/// The website's AddAdminModal and EditAdminModal: the same fields, checks
/// and messages.
class AdminFormScreen extends StatefulWidget {
  const AdminFormScreen({super.key, this.admin});
  final Map<String, dynamic>? admin;

  @override
  State<AdminFormScreen> createState() => _AdminFormScreenState();
}

class _AdminFormScreenState extends State<AdminFormScreen> {
  final _first = TextEditingController();
  final _last = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  String _local = '';
  // The country the app works in (+974 when not known).
  String _cc = phoneDefaultCode();
  String? _role;
  PlatformFile? _photo;
  bool _showPassword = false;
  bool _showConfirm = false;
  bool _saving = false;
  bool _tried = false;
  String? _serverError;
  late final List<String> _roles;

  bool get _isEdit => widget.admin != null;
  String get _id =>
      (widget.admin?['_id'] ?? widget.admin?['id'])?.toString() ?? '';

  @override
  void initState() {
    super.initState();
    final a = widget.admin;
    if (a != null) {
      _first.text = (a['firstName'] ?? '').toString();
      _last.text = (a['lastName'] ?? '').toString();
      _email.text = (a['email'] ?? '').toString();
      final phone = (a['phone'] ?? '').toString();
      _cc = countryCodeFromPhone(phone);
      _local = toLocalDigits(phone, _cc);
      final r = (a['role'] ?? '').toString();
      _role = r.isEmpty ? null : r;
    }
    _roles = roleChoices(bySuperAdmin: currentIsSuperAdmin, currentRole: _role);
  }

  @override
  void dispose() {
    for (final c in [_first, _last, _email, _password, _confirm]) {
      c.dispose();
    }
    super.dispose();
  }

  Map<String, String?> _errors() {
    final e = <String, String?>{};
    if (_first.text.trim().isEmpty) e['first'] = 'First Name required.';
    if (_last.text.trim().isEmpty) e['last'] = 'Last Name required.';
    if (_email.text.trim().isEmpty) e['email'] = 'Email Address required.';
    if (_local.isEmpty) {
      e['phone'] = 'Phone required.';
    } else if (!isValidLocalPhone(_local, _cc)) {
      e['phone'] =
          _cc == otherCountryCode
              ? 'Enter the full number with its country code.'
              : 'Enter the ${localLengthHint(_cc)} local number (without $_cc).';
    }
    if (_role == null) e['role'] = 'Role required.';
    if (!_isEdit) {
      if (_photo == null) e['photo'] = 'Profile Image required.';
      e['password'] = passwordError(_password.text);
      e['confirm'] = confirmPasswordError(_password.text, _confirm.text);
    }
    e.removeWhere((_, v) => v == null);
    return e;
  }

  Future<void> _pickPhoto() async {
    final files = await FilePicker.pickFiles(type: FileType.image);
    if (!mounted || files.isEmpty) return;
    setState(() => _photo = files.first);
  }

  Future<MultipartFile> _photoPart() async {
    final f = _photo!;
    return MultipartFile.fromBytes(await f.readAsBytes(), filename: f.name);
  }

  Future<void> _save() async {
    setState(() {
      _tried = true;
      _serverError = null;
    });
    if (_errors().isNotEmpty) return;
    setState(() => _saving = true);
    final phone = toE164(_local, _cc);
    Response res;
    if (_isEdit) {
      res = await DioHelper.putData(
        url: AdminApi.one(_id),
        data: {
          'firstName': _first.text.trim(),
          'lastName': _last.text.trim(),
          'email': _email.text.trim(),
          'phone': phone,
          'role': _role,
        },
      );
      if (DioHelper.isOk(res) && _photo != null) {
        final up = await DioHelper.postData(
          url: AdminApi.uploadProfile(_id),
          data: FormData.fromMap({'file': await _photoPart()}),
        );
        if (!DioHelper.isOk(up) && mounted) {
          showToast(
            context,
            'Details saved, but the photo did not upload: '
            '${DioHelper.errorMessage(up) ?? 'try again'}',
            error: true,
          );
        }
      }
    } else {
      res = await DioHelper.postData(
        url: AdminApi.list,
        data: FormData.fromMap({
          'firstName': _first.text.trim(),
          'lastName': _last.text.trim(),
          'role': _role,
          'email': _email.text.trim(),
          'phone': phone,
          'password': _password.text,
          'profileImage': await _photoPart(),
        }),
      );
    }
    if (!mounted) return;
    setState(() => _saving = false);
    if (DioHelper.isOk(res)) {
      showToast(context, _isEdit ? 'Admin updated' : 'Admin added');
      Navigator.of(context).pop(true);
    } else {
      setState(
        () => _serverError = DioHelper.errorMessage(res) ?? 'Could not save.',
      );
    }
  }

  Widget _passwordField(
    TextEditingController c,
    bool shown,
    VoidCallback toggle,
  ) {
    return TextField(
      controller: c,
      obscureText: !shown,
      autocorrect: false,
      enableSuggestions: false,
      onChanged: (_) => _tried ? setState(() {}) : null,
      decoration: InputDecoration(
        suffixIcon: IconButton(
          tooltip: shown ? 'Hide' : 'Show',
          icon: Icon(
            shown ? Icons.visibility_off_outlined : Icons.visibility_outlined,
          ),
          onPressed: toggle,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final e = _tried ? _errors() : const <String, String?>{};
    void touch(_) => _tried ? setState(() {}) : null;
    final currentPhoto = _isEdit ? adminPhotoUrl(widget.admin!) : null;
    return LeaveFormGuard(
      child: Scaffold(
        backgroundColor: AppColors.pageBackground,
        body: SafeArea(
          child: AdminPageContent(
            children: [
              AdminDetailHeader(
                title: _isEdit ? 'Edit Admin' : 'Add New Admin',
                subtitle:
                    _isEdit ? 'Update admin details' : 'Add your admin details',
              ),
              const SizedBox(height: 16),
              AdminCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    AdminFormSection(
                      title: 'Personal Information',
                      children: [
                        AdminLabeledField(
                          label: 'First Name',
                          required: true,
                          error: e['first'],
                          child: TextField(
                            controller: _first,
                            textCapitalization: TextCapitalization.words,
                            onChanged: touch,
                          ),
                        ),
                        AdminLabeledField(
                          label: 'Last Name',
                          required: true,
                          error: e['last'],
                          child: TextField(
                            controller: _last,
                            textCapitalization: TextCapitalization.words,
                            onChanged: touch,
                          ),
                        ),
                        AdminDropdown<String>(
                          label: 'Role',
                          required: true,
                          value: _role,
                          items: _roles,
                          itemLabel: (r) => r,
                          onChanged: (v) => setState(() => _role = v),
                        ),
                        if (e['role'] != null) _errorLine(e['role']!),
                        if (!currentIsSuperAdmin)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 14),
                            child: Text(
                              'Only a Super Admin can give the Super Admin role.',
                              style: AdminTypography.caption.copyWith(
                                color: AppColors.muted,
                              ),
                            ),
                          ),
                        AdminLabeledField(
                          label: 'Email Address',
                          required: true,
                          error: e['email'],
                          child: TextField(
                            controller: _email,
                            keyboardType: TextInputType.emailAddress,
                            autocorrect: false,
                            onChanged: touch,
                          ),
                        ),
                        AdminLabeledField(
                          label: 'Phone',
                          required: true,
                          child: PhoneInputField(
                            localDigits: _local,
                            countryCode: _cc,
                            error: e['phone'],
                            onLocalChanged: (v) => setState(() => _local = v),
                            onCountryChanged: (c) => setState(() => _cc = c),
                          ),
                        ),
                        AdminLabeledField(
                          label: 'Profile Image',
                          required: !_isEdit,
                          error: e['photo'],
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              OutlinedButton.icon(
                                onPressed: _saving ? null : _pickPhoto,
                                icon: const Icon(Icons.photo_outlined),
                                label: Text(
                                  _photo?.name ?? 'Choose a photo',
                                  overflow: TextOverflow.ellipsis,
                                ),
                                style: OutlinedButton.styleFrom(
                                  minimumSize: const Size(0, 46),
                                  alignment: Alignment.centerLeft,
                                ),
                              ),
                              if (_isEdit)
                                Padding(
                                  padding: const EdgeInsets.only(top: 4),
                                  child: Text(
                                    currentPhoto == null
                                        ? 'Current: No image'
                                        : 'Current photo is kept unless you choose a new one.',
                                    style: AdminTypography.caption.copyWith(
                                      color: AppColors.muted,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                        if (!_isEdit) ...[
                          AdminLabeledField(
                            label: 'Password',
                            required: true,
                            error: e['password'],
                            child: _passwordField(
                              _password,
                              _showPassword,
                              () => setState(
                                () => _showPassword = !_showPassword,
                              ),
                            ),
                          ),
                          AdminLabeledField(
                            label: 'Confirm Password',
                            required: true,
                            error: e['confirm'],
                            child: _passwordField(
                              _confirm,
                              _showConfirm,
                              () =>
                                  setState(() => _showConfirm = !_showConfirm),
                            ),
                          ),
                        ],
                      ],
                    ),
                    if (_serverError != null) _errorLine(_serverError!),
                    const SizedBox(height: 8),
                    AdminFormActions(
                      onCancel: () => Navigator.of(context).maybePop(),
                      onSave: _save,
                      saveLabel: 'Submit',
                      loading: _saving,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _errorLine(String text) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: Text(
      text,
      style: AdminTypography.caption.copyWith(color: AppColors.danger),
    ),
  );
}
