import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'clients_api.dart';

/// "Edit User Information", as the website's EditClientModal: first and last
/// name, an optional email; the phone cannot be changed. Returns true when
/// saved.
Future<bool> showEditClientSheet(
  BuildContext context,
  Map<String, dynamic> client,
) async {
  final saved = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
    ),
    builder: (_) => _EditClientSheet(client: client),
  );
  if (saved == true && context.mounted) {
    showToast(context, 'The client was successfully updated.');
  }
  return saved == true;
}

class _EditClientSheet extends StatefulWidget {
  const _EditClientSheet({required this.client});
  final Map<String, dynamic> client;

  @override
  State<_EditClientSheet> createState() => _EditClientSheetState();
}

class _EditClientSheetState extends State<_EditClientSheet> {
  late final _first = TextEditingController(
    text: clientText(widget.client, 'first_name'),
  );
  late final _last = TextEditingController(
    text: clientText(widget.client, 'last_name'),
  );
  late final _email = TextEditingController(
    text: clientText(widget.client, 'email'),
  );
  final _form = GlobalKey<FormState>();
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _first.dispose();
    _last.dispose();
    _email.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!(_form.currentState?.validate() ?? false)) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    // Email is optional: many clients come from a phone call and have none.
    final res = await DioHelper.putData(
      url: ClientsApi.customer(clientText(widget.client, '_id')),
      data: {
        'first_name': _first.text.trim(),
        'last_name': _last.text.trim(),
        'email': _email.text.trim(),
      },
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.pop(context, true);
      return;
    }
    setState(() {
      _saving = false;
      _error =
          DioHelper.errorMessage(res) ??
          'The client could not be saved. Please try again.';
    });
  }

  String? _required(String? v) => (v ?? '').trim().isEmpty ? 'Required' : null;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Form(
          key: _form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('Edit User Information', style: AdminTypography.heading),
              const SizedBox(height: 4),
              Text(
                'Update the details to keep the profile up-to-date.',
                style: AdminTypography.caption.copyWith(color: AppColors.muted),
              ),
              const SizedBox(height: AppSpacing.md),
              TextFormField(
                controller: _first,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'First Name*'),
                validator: _required,
              ),
              const SizedBox(height: AppSpacing.sm),
              TextFormField(
                controller: _last,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(labelText: 'Last Name*'),
                validator: _required,
              ),
              const SizedBox(height: AppSpacing.sm),
              TextFormField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'Email Address (optional)',
                  hintText: 'No email',
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              TextFormField(
                initialValue: clientText(widget.client, 'phone_number'),
                enabled: false,
                decoration: const InputDecoration(
                  labelText: 'Phone*',
                  helperText: 'The phone number cannot be changed.',
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: AppSpacing.sm),
                Text(
                  _error!,
                  style: AdminTypography.caption.copyWith(
                    color: AppColors.danger,
                  ),
                ),
              ],
              const SizedBox(height: AppSpacing.md),
              PrimaryButton(
                label: _saving ? 'Saving...' : 'Save Changes',
                loading: _saving,
                onPressed: _saving ? null : _save,
              ),
              const SizedBox(height: AppSpacing.sm),
              PrimaryButton(
                label: 'Cancel',
                outlined: true,
                onPressed: _saving ? null : () => Navigator.pop(context),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
