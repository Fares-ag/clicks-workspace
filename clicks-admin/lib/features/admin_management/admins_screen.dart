import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../core/components/admin_list_screen.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/filter_chip_bar.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/cubit/paginated_list_cubit.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import 'admin_api.dart';
import 'admin_form_screen.dart';
import 'admin_widgets.dart';

/// Admin Management (website: pages/AdminManagement/AdminManagement.jsx).
/// Search, the website's Status and Role filters, Add New Admin, and per
/// admin: the Active switch, Edit and View.
class AdminsScreen extends StatefulWidget {
  const AdminsScreen({super.key});

  @override
  State<AdminsScreen> createState() => _AdminsScreenState();
}

class _AdminsScreenState extends State<AdminsScreen> {
  /// '' = any, 'true' = Active, 'false' = Inactive (the website's values).
  String _status = '';

  static const _statusLabels = {
    '': 'Any status',
    'true': 'Active',
    'false': 'Inactive',
  };

  Future<void> _add(BuildContext listContext) async {
    final cubit = listContext.read<PaginatedListCubit>();
    final saved = await openAdminForm(context);
    if (saved == true) cubit.load(refresh: true);
  }

  Widget _statusMenu() {
    return Builder(
      builder:
          (listContext) => PopupMenuButton<String>(
            tooltip: 'Status',
            initialValue: _status,
            onSelected: (v) {
              setState(() => _status = v);
              listContext.read<PaginatedListCubit>().setFilter('status', v);
            },
            itemBuilder:
                (_) => [
                  for (final e in _statusLabels.entries)
                    PopupMenuItem(
                      value: e.key,
                      child: Text(e.key.isEmpty ? 'All' : e.value),
                    ),
                ],
            child: Container(
              height: 40,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                color:
                    _status.isEmpty
                        ? AppColors.surface
                        : AppColors.navHighlight,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(
                  color: _status.isEmpty ? AppColors.border : AppColors.primary,
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    _status.isEmpty ? 'Status' : _statusLabels[_status]!,
                    style: AdminTypography.caption.copyWith(
                      fontWeight: FontWeight.w600,
                      color:
                          _status.isEmpty
                              ? AppColors.textMuted
                              : AppColors.primary,
                    ),
                  ),
                  const Icon(
                    Icons.arrow_drop_down,
                    size: 18,
                    color: AppColors.muted,
                  ),
                ],
              ),
            ),
          ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AdminListScreen(
      title: 'Admins',
      endpoint: AdminApi.list,
      emptyMessage: 'No admins match',
      searchHint: 'Name or email',
      filterKey: 'role',
      filterOptions: [
        const FilterChipOption(label: 'All roles', value: ''),
        for (final r in adminRoleOptions) FilterChipOption(label: r, value: r),
      ],
      headerActions: [
        _statusMenu(),
        Builder(
          builder:
              (listContext) => PrimaryButton(
                label: 'Add',
                compact: true,
                icon: const Icon(Icons.add, size: 18, color: Colors.white),
                onPressed: () => _add(listContext),
              ),
        ),
      ],
      cardBuilder:
          (context, item, reload) => AdminCardTile(
            key: ValueKey(item['_id']),
            admin: item,
            reload: reload,
          ),
    );
  }
}

class AdminCardTile extends StatefulWidget {
  const AdminCardTile({super.key, required this.admin, required this.reload});
  final Map<String, dynamic> admin;
  final VoidCallback reload;

  @override
  State<AdminCardTile> createState() => _AdminCardTileState();
}

class _AdminCardTileState extends State<AdminCardTile> {
  bool? _active;
  bool _busy = false;

  @override
  void didUpdateWidget(covariant AdminCardTile old) {
    super.didUpdateWidget(old);
    if (old.admin['isActive'] != widget.admin['isActive']) _active = null;
  }

  String get _id =>
      (widget.admin['_id'] ?? widget.admin['id'])?.toString() ?? '';

  Future<void> _toggle(bool value) async {
    setState(() => _busy = true);
    final result = await setAdminActive(context, widget.admin, value);
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (result != null) _active = result;
    });
    if (result != null) widget.reload();
  }

  Future<void> _edit() async {
    final saved = await openAdminForm(context, admin: widget.admin);
    if (saved == true) widget.reload();
  }

  void _view() {
    if (_id.isEmpty) return;
    Navigator.of(context).pushNamed('/admin-management/$_id');
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.admin;
    String s(String k) => (a[k] ?? '').toString().trim();
    final active = _active ?? (a['isActive'] != false);
    return DispatchCard(
      onTap: _view,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              AdminAvatar(admin: a),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      adminName(a),
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                      overflow: TextOverflow.ellipsis,
                    ),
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
          const SizedBox(height: 4),
          InfoLine(Icons.phone_outlined, s('phone')),
          InfoLine(Icons.mail_outline, s('email')),
          Row(
            children: [
              Expanded(
                child: CardActions(
                  children: [
                    SmallAction(
                      label: 'Edit',
                      icon: Icons.edit_outlined,
                      onPressed: _edit,
                    ),
                    SmallAction(
                      label: 'View',
                      icon: Icons.visibility_outlined,
                      onPressed: _view,
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child:
                    _busy
                        ? const SizedBox(
                          width: 48,
                          height: 32,
                          child: Center(
                            child: SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            ),
                          ),
                        )
                        : Switch(
                          value: active,
                          activeThumbColor: Colors.white,
                          activeTrackColor: AppColors.success,
                          onChanged: _toggle,
                        ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
