import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'finance_user_form.dart';

/// Finance Users (website: pages/FinanceUsers/FinanceUsers.jsx): the people
/// who sign in to the finance portal. Add, Edit (name, phone, role, active)
/// and Reset password.
class FinanceUsersScreen extends StatefulWidget {
  const FinanceUsersScreen({super.key});

  @override
  State<FinanceUsersScreen> createState() => _FinanceUsersScreenState();
}

class _FinanceUsersScreenState extends State<FinanceUsersScreen> {
  List<Map<String, dynamic>>? _users;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await DioHelper.getWithMemory(
      url: FinanceUsersApi.list,
      onData: (data) {
        if (!mounted || data is! Map) return;
        final list = data['users'];
        setState(() {
          _users =
              list is List
                  ? list
                      .whereType<Map>()
                      .map((e) => Map<String, dynamic>.from(e))
                      .toList()
                  : const [];
          _loading = false;
          _error = null;
        });
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(res)) {
        _error =
            DioHelper.errorMessage(res) ??
            'Failed to load finance users. Full admin access is required.';
      }
    });
  }

  Future<void> _openForm([Map<String, dynamic>? user]) async {
    final saved = await openFinanceUserForm(context, user: user);
    if (saved == true) _load();
  }

  @override
  Widget build(BuildContext context) {
    final users = _users;
    return RefreshIndicator(
      onRefresh: _load,
      child: AdminPageContent(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 96),
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  users == null
                      ? ''
                      : '${users.length} finance user${users.length == 1 ? '' : 's'}',
                  style: AdminTypography.caption.copyWith(
                    color: AppColors.muted,
                  ),
                ),
              ),
              PrimaryButton(
                label: 'Add finance user',
                compact: true,
                icon: const Icon(Icons.add, size: 18, color: Colors.white),
                onPressed: () => _openForm(),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          if (_error != null && users != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                _error!,
                style: AdminTypography.caption.copyWith(
                  color: AppColors.danger,
                ),
              ),
            ),
          if (users == null && _loading)
            const Padding(
              padding: EdgeInsets.all(40),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            )
          else if (users == null)
            AdminCard(
              child: SizedBox(
                height: 220,
                child: AdminEmptyState(
                  message: _error ?? 'Failed to load finance users.',
                  iconAsset: 'assets/icons/warning.svg',
                  action: PrimaryButton(label: 'Try again', onPressed: _load),
                ),
              ),
            )
          else if (users.isEmpty)
            const AdminCard(
              child: SizedBox(
                height: 200,
                child: AdminEmptyState(message: 'No finance users yet'),
              ),
            )
          else
            for (final u in users)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _FinanceUserCard(
                  user: u,
                  onEdit: () => _openForm(u),
                  onReset: () => resetFinanceUserPassword(context, u),
                ),
              ),
        ],
      ),
    );
  }
}

class _FinanceUserCard extends StatelessWidget {
  const _FinanceUserCard({
    required this.user,
    required this.onEdit,
    required this.onReset,
  });

  final Map<String, dynamic> user;
  final VoidCallback onEdit;
  final VoidCallback onReset;

  @override
  Widget build(BuildContext context) {
    String s(String k) => (user[k] ?? '').toString().trim();
    final active = user['isActive'] == true;
    return DispatchCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  s('name').isEmpty ? '—' : s('name'),
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              StatusPill(
                label: active ? 'Active' : 'Inactive',
                status: active ? 'active' : 'inactive',
              ),
            ],
          ),
          InfoLine(Icons.mail_outline, s('email')),
          InfoLine(Icons.phone_outlined, s('phone').isEmpty ? '—' : s('phone')),
          InfoLine(
            Icons.badge_outlined,
            'Role: ${financeRoleLabel(s('role'))}',
          ),
          CardActions(
            children: [
              SmallAction(
                label: 'Edit',
                icon: Icons.edit_outlined,
                onPressed: onEdit,
              ),
              SmallAction(
                label: 'Reset password',
                icon: Icons.lock_reset,
                onPressed: onReset,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
