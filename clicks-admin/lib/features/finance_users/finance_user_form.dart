import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/forms/form_fields.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';

/// Website: store/financeApi.js (getFinanceUsers, createFinanceUser,
/// updateFinanceUser, resetFinanceUserPassword).
class FinanceUsersApi {
  FinanceUsersApi._();
  static const list = '/finance-users';
  static String one(String id) => '/finance-users/$id';
  static String resetPassword(String id) => '/finance-users/$id/reset-password';
}

const financeRoles = ['operator', 'admin'];

String financeRoleLabel(String role) => switch (role) {
  'operator' => 'Operator',
  'admin' => 'Admin',
  '' => '—',
  _ => role,
};

String _idOf(Map<String, dynamic> u) => (u['id'] ?? u['_id'])?.toString() ?? '';

/// Same rule as the server: at least 6 characters.
String? financePasswordError(String password) {
  if (password.isEmpty) return 'Required';
  if (password.length < 6) return 'Password must be at least 6 characters';
  return null;
}

Future<bool?> openFinanceUserForm(
  BuildContext context, {
  Map<String, dynamic>? user,
}) {
  return Navigator.of(context).push<bool>(
    MaterialPageRoute(builder: (_) => FinanceUserFormScreen(user: user)),
  );
}

/// "Add finance user" / "Edit finance user" from the website's modal.
class FinanceUserFormScreen extends StatefulWidget {
  const FinanceUserFormScreen({super.key, this.user});
  final Map<String, dynamic>? user;

  @override
  State<FinanceUserFormScreen> createState() => _FinanceUserFormScreenState();
}

class _FinanceUserFormScreenState extends State<FinanceUserFormScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  String _role = 'operator';
  bool _active = true;
  bool _saving = false;
  bool _showPassword = false;
  String? _error;

  bool get _isEdit => widget.user != null;

  @override
  void initState() {
    super.initState();
    final u = widget.user;
    if (u != null) {
      _name.text = (u['name'] ?? '').toString();
      _email.text = (u['email'] ?? '').toString();
      _phone.text = (u['phone'] ?? '').toString();
      final r = (u['role'] ?? '').toString();
      _role = financeRoles.contains(r) ? r : 'operator';
      _active = u['isActive'] != false;
    }
  }

  @override
  void dispose() {
    for (final c in [_name, _email, _phone, _password]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _error = null);
    if (_name.text.trim().isEmpty) {
      setState(() => _error = 'Name is required.');
      return;
    }
    if (!_isEdit) {
      if (_email.text.trim().isEmpty) {
        setState(() => _error = 'Email is required.');
        return;
      }
      if (_password.text.isEmpty) {
        setState(() => _error = 'Password is required for new users.');
        return;
      }
    }
    setState(() => _saving = true);
    final res =
        _isEdit
            ? await DioHelper.patchData(
              url: FinanceUsersApi.one(_idOf(widget.user!)),
              data: {
                'name': _name.text,
                'phone': _phone.text,
                'role': _role,
                'isActive': _active,
              },
            )
            : await DioHelper.postData(
              url: FinanceUsersApi.list,
              data: {
                'name': _name.text,
                'email': _email.text,
                'phone': _phone.text,
                'password': _password.text,
                'role': _role,
              },
            );
    if (!mounted) return;
    setState(() => _saving = false);
    if (DioHelper.isOk(res)) {
      showToast(
        context,
        _isEdit ? 'Finance user updated' : 'Finance user added',
      );
      Navigator.of(context).pop(true);
    } else {
      setState(() => _error = DioHelper.errorMessage(res) ?? 'Save failed.');
    }
  }

  @override
  Widget build(BuildContext context) {
    return LeaveFormGuard(
      child: Scaffold(
        backgroundColor: AppColors.pageBackground,
        body: SafeArea(
          child: AdminPageContent(
            children: [
              AdminDetailHeader(
                title: _isEdit ? 'Edit finance user' : 'Add finance user',
                subtitle:
                    _isEdit ? _email.text : 'Signs in to the finance portal',
              ),
              const SizedBox(height: 16),
              AdminCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    AdminLabeledField(
                      label: 'Name',
                      required: true,
                      child: TextField(
                        controller: _name,
                        textCapitalization: TextCapitalization.words,
                      ),
                    ),
                    if (!_isEdit)
                      AdminLabeledField(
                        label: 'Email',
                        required: true,
                        child: TextField(
                          controller: _email,
                          keyboardType: TextInputType.emailAddress,
                          autocorrect: false,
                        ),
                      ),
                    AdminLabeledField(
                      label: 'Phone',
                      child: TextField(
                        controller: _phone,
                        keyboardType: TextInputType.phone,
                      ),
                    ),
                    if (!_isEdit)
                      AdminLabeledField(
                        label: 'Password',
                        required: true,
                        child: TextField(
                          controller: _password,
                          obscureText: !_showPassword,
                          autocorrect: false,
                          enableSuggestions: false,
                          decoration: InputDecoration(
                            suffixIcon: IconButton(
                              tooltip: _showPassword ? 'Hide' : 'Show',
                              icon: Icon(
                                _showPassword
                                    ? Icons.visibility_off_outlined
                                    : Icons.visibility_outlined,
                              ),
                              onPressed:
                                  () => setState(
                                    () => _showPassword = !_showPassword,
                                  ),
                            ),
                          ),
                        ),
                      ),
                    AdminDropdown<String>(
                      label: 'Role',
                      value: _role,
                      items: financeRoles,
                      itemLabel: financeRoleLabel,
                      onChanged: (v) => setState(() => _role = v ?? 'operator'),
                    ),
                    if (_isEdit)
                      AdminDropdown<bool>(
                        label: 'Active',
                        value: _active,
                        items: const [true, false],
                        itemLabel: (v) => v ? 'Active' : 'Inactive',
                        onChanged: (v) => setState(() => _active = v ?? true),
                      ),
                    if (_isEdit && !_active)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Text(
                          'An inactive finance user cannot sign in to the finance portal.',
                          style: AdminTypography.caption.copyWith(
                            color: AppColors.muted,
                          ),
                        ),
                      ),
                    if (_error != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Text(
                          _error!,
                          style: AdminTypography.caption.copyWith(
                            color: AppColors.danger,
                          ),
                        ),
                      ),
                    AdminFormActions(
                      onCancel: () => Navigator.of(context).maybePop(),
                      onSave: _save,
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
}

/// The website's "Reset password" dialog: sets a new password at once.
Future<void> resetFinanceUserPassword(
  BuildContext context,
  Map<String, dynamic> user,
) async {
  final password = await showDialog<String>(
    context: context,
    builder: (_) => _ResetPasswordDialog(name: (user['name'] ?? '').toString()),
  );
  if (password == null || !context.mounted) return;
  final res = await DioHelper.postData(
    url: FinanceUsersApi.resetPassword(_idOf(user)),
    data: {'password': password},
  );
  if (!context.mounted) return;
  reportResult(
    context,
    res,
    success: 'Password reset',
    failure: 'Reset failed.',
  );
}

class _ResetPasswordDialog extends StatefulWidget {
  const _ResetPasswordDialog({required this.name});
  final String name;

  @override
  State<_ResetPasswordDialog> createState() => _ResetPasswordDialogState();
}

class _ResetPasswordDialogState extends State<_ResetPasswordDialog> {
  final _ctrl = TextEditingController();
  bool _show = false;
  String? _error;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _submit() {
    final err = financePasswordError(_ctrl.text);
    if (err != null) {
      setState(() => _error = err);
      return;
    }
    Navigator.pop(context, _ctrl.text);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Reset password'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (widget.name.trim().isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                'For ${widget.name}. Their old password stops working at once.',
                style: AdminTypography.caption.copyWith(color: AppColors.muted),
              ),
            ),
          TextField(
            controller: _ctrl,
            autofocus: true,
            obscureText: !_show,
            autocorrect: false,
            enableSuggestions: false,
            decoration: InputDecoration(
              labelText: 'New password',
              errorText: _error,
              suffixIcon: IconButton(
                tooltip: _show ? 'Hide' : 'Show',
                icon: Icon(
                  _show
                      ? Icons.visibility_off_outlined
                      : Icons.visibility_outlined,
                ),
                onPressed: () => setState(() => _show = !_show),
              ),
            ),
            onSubmitted: (_) => _submit(),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(onPressed: _submit, child: const Text('Reset')),
      ],
    );
  }
}
