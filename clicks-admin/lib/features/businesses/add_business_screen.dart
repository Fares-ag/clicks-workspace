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
import '../../core/theme/app_spacing.dart';
import 'business_api.dart';
import 'business_widgets.dart';

/// Add business (website pages/BusinessManagement/AddBusiness.jsx).
///
/// Creates the company, then (if "Create now" is on) its first portal user.
/// If the company is saved but the user is refused, the detail page opens
/// with the reason, so pressing Create again cannot make a second company.
class AddBusinessScreen extends StatefulWidget {
  const AddBusinessScreen({super.key});

  @override
  State<AddBusinessScreen> createState() => _AddBusinessScreenState();
}

class _AddBusinessScreenState extends State<AddBusinessScreen> {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _address = TextEditingController();
  final _cut = TextEditingController(text: '10');
  final _userName = TextEditingController();
  final _userEmail = TextEditingController();
  final _userPhone = TextEditingController();
  final _userPassword = TextEditingController();

  String _cutType = 'revenue';
  bool _active = true;
  bool _addFirstUser = true;
  String _role = 'owner';
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [
      _name,
      _phone,
      _email,
      _address,
      _cut,
      _userName,
      _userEmail,
      _userPhone,
      _userPassword,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _error = null);
    if (_name.text.trim().isEmpty) {
      setState(() => _error = 'Business name is required');
      return;
    }
    final cut = double.tryParse(_cut.text.trim());
    if (cut == null || cut < 0 || cut > 100) {
      setState(() => _error = 'Cut percent must be between 0 and 100');
      return;
    }
    if (_addFirstUser) {
      if (_userName.text.trim().isEmpty ||
          _userEmail.text.trim().isEmpty ||
          _userPassword.text.isEmpty) {
        setState(
          () => _error = 'Portal user name, email, and password are required',
        );
        return;
      }
      if (_userPassword.text.length < 6) {
        setState(() => _error = 'Password must be at least 6 characters');
        return;
      }
    }

    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: BusinessApi.businesses,
      data: {
        'name': _name.text.trim(),
        'phone': _phone.text.trim(),
        'email': _email.text.trim(),
        'address': _address.text.trim(),
        'cutType': _cutType,
        'cutPercent': cut,
        'isActive': _active,
      },
    );
    if (!mounted) return;
    if (!DioHelper.isOk(res)) {
      setState(() {
        _saving = false;
        _error = DioHelper.errorMessage(res) ?? 'Failed to create business';
      });
      return;
    }
    final data = res.data;
    final biz = data is Map ? data['business'] : null;
    final id = biz is Map ? '${biz['_id'] ?? ''}' : '';
    if (id.isEmpty) {
      setState(() {
        _saving = false;
        _error = 'Business created but ID missing from response';
      });
      return;
    }

    String? userProblem;
    if (_addFirstUser) {
      final u = await DioHelper.postData(
        url: BusinessApi.businessUsers(id),
        data: {
          'name': _userName.text.trim(),
          'email': _userEmail.text.trim(),
          'phone': _userPhone.text.trim(),
          'password': _userPassword.text,
          'role': _role,
        },
      );
      if (!DioHelper.isOk(u)) {
        userProblem = DioHelper.errorMessage(u) ?? 'Failed to create user';
      }
    }
    if (!mounted) return;
    if (userProblem != null) {
      showToast(
        context,
        'Business created, but the portal user was not: $userProblem. '
        'Add the user on this page.',
        error: true,
      );
    } else {
      showToast(context, 'Business created');
    }
    Navigator.of(context).pushReplacementNamed(BusinessApi.businessPath(id));
  }

  @override
  Widget build(BuildContext context) {
    return AdminPageContent(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 48),
      children: [
        const AdminDetailHeader(title: 'Add business'),
        const SizedBox(height: AppSpacing.md),
        AdminCard(
          child: AdminFormSection(
            title: 'Company',
            children: [
              LabeledInput(
                label: 'Name',
                required: true,
                controller: _name,
                hint: 'Partner company name',
                capitalization: TextCapitalization.words,
              ),
              LabeledInput(
                label: 'Phone',
                controller: _phone,
                keyboardType: TextInputType.phone,
              ),
              LabeledInput(
                label: 'Email',
                controller: _email,
                keyboardType: TextInputType.emailAddress,
              ),
              LabeledInput(label: 'Address', controller: _address, maxLines: 3),
              AdminDropdown<String>(
                label: 'Cut type',
                required: true,
                value: _cutType,
                items: const ['revenue', 'profit'],
                itemLabel: (v) => v == 'profit' ? 'Profit' : 'Revenue',
                onChanged: (v) => setState(() => _cutType = v ?? 'revenue'),
              ),
              LabeledInput(
                label: 'Cut percent',
                required: true,
                controller: _cut,
                keyboardType: decimalKeyboard,
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _active,
                activeThumbColor: AppColors.primary,
                title: Text('Active', style: AdminTypography.body),
                onChanged: (v) => setState(() => _active = v),
              ),
              const SizedBox(height: 6),
              Text('Default source', style: AdminTypography.label),
              const SizedBox(height: 6),
              Text(
                'Business Portal',
                style: AdminTypography.body.copyWith(color: AppColors.muted),
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        AdminCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'First portal user',
                      style: AdminTypography.heading,
                    ),
                  ),
                  Text('Create now', style: AdminTypography.caption),
                  Switch(
                    value: _addFirstUser,
                    activeThumbColor: AppColors.primary,
                    onChanged: (v) => setState(() => _addFirstUser = v),
                  ),
                ],
              ),
              if (_addFirstUser) ...[
                const Divider(height: 1, color: AppColors.border),
                const SizedBox(height: AppSpacing.md),
                LabeledInput(
                  label: 'Name',
                  required: true,
                  controller: _userName,
                  capitalization: TextCapitalization.words,
                ),
                AdminDropdown<String>(
                  label: 'Role',
                  value: _role,
                  items: const ['owner', 'staff'],
                  itemLabel: (v) => v == 'owner' ? 'Owner' : 'Staff',
                  onChanged: (v) => setState(() => _role = v ?? 'owner'),
                ),
                LabeledInput(
                  label: 'Email',
                  required: true,
                  controller: _userEmail,
                  keyboardType: TextInputType.emailAddress,
                ),
                LabeledInput(
                  label: 'Phone',
                  controller: _userPhone,
                  keyboardType: TextInputType.phone,
                ),
                LabeledInput(
                  label: 'Password',
                  required: true,
                  controller: _userPassword,
                  hint: 'Share offline with the partner',
                  keyboardType: TextInputType.visiblePassword,
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        if (_error != null) MessageLine(_error!),
        AdminFormActions(
          onCancel: () => Navigator.of(context).maybePop(),
          onSave: _submit,
          saveLabel: 'Create business',
          loading: _saving,
        ),
      ],
    );
  }
}
