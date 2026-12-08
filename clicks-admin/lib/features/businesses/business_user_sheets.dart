import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/forms/form_fields.dart';
import 'business_api.dart';
import 'business_widgets.dart';

/// "Add portal user" (website BusinessDetails.jsx modal). Pops `true` once
/// the user is created.
class AddPortalUserSheet extends StatefulWidget {
  const AddPortalUserSheet({super.key, required this.businessId});
  final String businessId;

  @override
  State<AddPortalUserSheet> createState() => _AddPortalUserSheetState();
}

class _AddPortalUserSheetState extends State<AddPortalUserSheet> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  String _role = 'staff';
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_name, _email, _phone, _password]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _create() async {
    setState(() => _error = null);
    if (_name.text.trim().isEmpty ||
        _email.text.trim().isEmpty ||
        _password.text.isEmpty) {
      setState(() => _error = 'Name, email, and password are required');
      return;
    }
    if (_password.text.length < 6) {
      setState(() => _error = 'Password must be at least 6 characters');
      return;
    }
    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: BusinessApi.businessUsers(widget.businessId),
      data: {
        'name': _name.text.trim(),
        'email': _email.text.trim(),
        'phone': _phone.text.trim(),
        'password': _password.text,
        'role': _role,
      },
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Failed to create user';
    });
  }

  @override
  Widget build(BuildContext context) {
    return SheetFrame(
      title: 'Add portal user',
      saveLabel: 'Create user',
      saving: _saving,
      error: _error,
      onSave: _create,
      children: [
        LabeledInput(
          label: 'Name',
          required: true,
          controller: _name,
          capitalization: TextCapitalization.words,
        ),
        LabeledInput(
          label: 'Email',
          required: true,
          controller: _email,
          keyboardType: TextInputType.emailAddress,
        ),
        LabeledInput(
          label: 'Phone',
          controller: _phone,
          keyboardType: TextInputType.phone,
        ),
        AdminDropdown<String>(
          label: 'Role',
          value: _role,
          items: const ['owner', 'staff'],
          itemLabel: (v) => v == 'owner' ? 'Owner' : 'Staff',
          onChanged: (v) => setState(() => _role = v ?? 'staff'),
        ),
        LabeledInput(
          label: 'Password',
          required: true,
          controller: _password,
          keyboardType: TextInputType.visiblePassword,
        ),
      ],
    );
  }
}

/// "Reset password": sets a temporary password; no email is sent.
class ResetPasswordSheet extends StatefulWidget {
  const ResetPasswordSheet({
    super.key,
    required this.businessId,
    required this.user,
  });
  final String businessId;
  final Map<String, dynamic> user;

  @override
  State<ResetPasswordSheet> createState() => _ResetPasswordSheetState();
}

class _ResetPasswordSheetState extends State<ResetPasswordSheet> {
  final _password = TextEditingController();
  bool _saving = false;
  String? _error;
  String? _ok;

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  Future<void> _reset() async {
    setState(() {
      _error = null;
      _ok = null;
    });
    if (_password.text.length < 6) {
      setState(() => _error = 'Password must be at least 6 characters');
      return;
    }
    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: BusinessApi.businessUserReset(
        widget.businessId,
        '${widget.user['_id'] ?? ''}',
      ),
      data: {'password': _password.text},
    );
    if (!mounted) return;
    setState(() {
      _saving = false;
      if (DioHelper.isOk(res)) {
        _ok = 'Password updated. Share it offline with the partner.';
        _password.clear();
      } else {
        _error = DioHelper.errorMessage(res) ?? 'Failed to reset password';
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    return SheetFrame(
      title: 'Reset password',
      subtitle:
          'Set a temporary password for ${widget.user['email'] ?? ''}. '
          'Share it offline — no email is sent.',
      saveLabel: 'Reset password',
      cancelLabel: 'Close',
      saving: _saving,
      error: _error,
      success: _ok,
      onSave: _reset,
      children: [
        LabeledInput(
          label: 'New password',
          required: true,
          controller: _password,
          keyboardType: TextInputType.visiblePassword,
        ),
      ],
    );
  }
}
