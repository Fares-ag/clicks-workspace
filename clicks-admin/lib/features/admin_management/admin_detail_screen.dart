import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_info_list.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'admin_api.dart';
import 'admin_form_screen.dart';
import 'admin_widgets.dart';

/// Admin Details (website: pages/AdminManagement/AdminDetails.jsx):
/// photo, name, role, Personal Information and Edit. The Active switch from
/// the list is here too.
class AdminDetailScreen extends StatefulWidget {
  const AdminDetailScreen({super.key, required this.adminId});
  final String adminId;

  @override
  State<AdminDetailScreen> createState() => _AdminDetailScreenState();
}

class _AdminDetailScreenState extends State<AdminDetailScreen> {
  Map<String, dynamic>? _admin;
  bool _loading = true;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await DioHelper.getWithMemory(
      url: AdminApi.one(widget.adminId),
      onData: (data) {
        if (!mounted || data is! Map || data['admin'] is! Map) return;
        setState(() {
          _admin = Map<String, dynamic>.from(data['admin'] as Map);
          _loading = false;
          _error = null;
        });
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(res) && _admin == null) {
        _error =
            res.statusCode == 404
                ? 'Admin not found'
                : (DioHelper.errorMessage(res) ?? 'Admin not found');
      }
    });
  }

  Future<void> _edit() async {
    final saved = await openAdminForm(context, admin: _admin);
    if (saved == true) _load();
  }

  Future<void> _toggle() async {
    final admin = _admin;
    if (admin == null) return;
    setState(() => _busy = true);
    final result = await setAdminActive(
      context,
      admin,
      admin['isActive'] == false,
    );
    if (!mounted) return;
    setState(() => _busy = false);
    if (result != null) _load();
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _admin == null) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    final a = _admin;
    if (a == null) {
      return AdminEmptyState(
        message: _error ?? 'Admin not found',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(label: 'Try again', onPressed: _load),
      );
    }
    String s(String k) => (a[k] ?? '').toString().trim();
    String dash(String v) => v.isEmpty ? '—' : v;
    final active = a['isActive'] != false;
    final twoStep =
        a['twoStep'] is Map ? (a['twoStep'] as Map)['enabledAt'] : null;

    return RefreshIndicator(
      onRefresh: _load,
      child: AdminPageContent(
        children: [
          // The top bar already says "Admin Details": no second heading.
          AdminCard(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            child: Row(
              children: [
                AdminAvatar(admin: a, size: 64),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(adminName(a), style: AdminTypography.heading),
                      const SizedBox(height: 2),
                      Text(
                        s('role'),
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.muted,
                        ),
                      ),
                    ],
                  ),
                ),
                StatusPill(
                  label: active ? 'Active' : 'Inactive',
                  status: active ? 'active' : 'inactive',
                ),
              ],
            ),
          ),
          CardActions(
            children: [
              SmallAction(
                label: 'Edit',
                icon: Icons.edit_outlined,
                primary: true,
                onPressed: _edit,
              ),
              SmallAction(
                label: active ? 'Deactivate' : 'Activate',
                icon: active ? Icons.block : Icons.check_circle_outline,
                loading: _busy,
                onPressed: _toggle,
              ),
              if (s('phone').isNotEmpty)
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  onPressed: () => callNumber(context, s('phone')),
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          AdminCard(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Personal Information', style: AdminTypography.heading),
                const SizedBox(height: AppSpacing.sm),
                AdminInfoList(
                  items: [
                    AdminInfoItem(
                      label: 'First Name',
                      value: dash(s('firstName')),
                    ),
                    AdminInfoItem(
                      label: 'Last Name',
                      value: dash(s('lastName')),
                    ),
                    AdminInfoItem(
                      label: 'Email address',
                      value: dash(s('email')),
                    ),
                    AdminInfoItem(label: 'Phone', value: dash(s('phone'))),
                    AdminInfoItem(label: 'Role', value: dash(s('role'))),
                    AdminInfoItem(
                      label: 'Status',
                      value: active ? 'Active' : 'Inactive',
                    ),
                    AdminInfoItem(
                      label: 'Last sign-in',
                      value: QatarDate.formatDateTime(
                        a['lastLoginAt'],
                        empty: 'Never',
                      ),
                    ),
                    AdminInfoItem(
                      label: 'Two-step sign-in',
                      value:
                          twoStep == null
                              ? 'Off'
                              : 'On since ${QatarDate.formatShort(twoStep)}',
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  'Passwords and two-step sign-in are reset from the head office '
                  'portal, not here (same as the admin website).',
                  style: AdminTypography.caption.copyWith(
                    color: AppColors.muted,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
