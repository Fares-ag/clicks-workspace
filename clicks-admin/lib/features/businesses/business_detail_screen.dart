import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/forms/form_fields.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../partners/partner_logic.dart';
import 'business_api.dart';
import 'business_user_sheets.dart';
import 'business_widgets.dart';

/// Business details (website pages/BusinessManagement/BusinessDetails.jsx):
/// job counts, the company form, status, and the portal users.
class BusinessDetailScreen extends StatefulWidget {
  const BusinessDetailScreen({super.key, required this.businessId});
  final String businessId;

  @override
  State<BusinessDetailScreen> createState() => _BusinessDetailScreenState();
}

class _BusinessDetailScreenState extends State<BusinessDetailScreen> {
  Map<String, dynamic>? _business;
  List<Map<String, dynamic>> _users = const [];
  Map<String, dynamic>? _stats;
  bool _loading = true;
  String? _loadError;

  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _address = TextEditingController();
  final _cut = TextEditingController();
  String _cutType = 'revenue';

  /// Set once the person types in the form: a fresh answer arriving later
  /// must not overwrite what they typed.
  bool _edited = false;
  bool _saving = false;
  bool _toggling = false;
  String? _saveError;
  String? _saveOk;
  String? _userBusy;

  String get _id => widget.businessId;

  @override
  void initState() {
    super.initState();
    for (final c in [_name, _phone, _email, _address, _cut]) {
      c.addListener(_markEdited);
    }
    _load();
  }

  @override
  void dispose() {
    for (final c in [_name, _phone, _email, _address, _cut]) {
      c.dispose();
    }
    super.dispose();
  }

  bool _filling = false;
  void _markEdited() {
    if (!_filling) _edited = true;
  }

  Future<void> _load() async {
    final results = await Future.wait([
      DioHelper.getWithMemory(
        url: BusinessApi.business(_id),
        onData: _onBusiness,
      ),
      DioHelper.getWithMemory(
        url: BusinessApi.businessStats(_id),
        onData: (d) {
          if (!mounted || d is! Map) return;
          setState(() => _stats = Map<String, dynamic>.from(d));
        },
      ),
    ]);
    if (!mounted) return;
    final res = results.first;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(res) && _business == null) {
        _loadError =
            res.statusCode == 404
                ? 'Business not found'
                : 'Could not load this business. Please try again.';
      }
    });
  }

  Future<void> _reloadBusiness() async {
    await DioHelper.getWithMemory(
      url: BusinessApi.business(_id),
      onData: _onBusiness,
    );
  }

  void _onBusiness(dynamic d) {
    if (!mounted || d is! Map || d['business'] is! Map) return;
    final biz = Map<String, dynamic>.from(d['business'] as Map);
    final users =
        d['users'] is List
            ? (d['users'] as List)
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList()
            : <Map<String, dynamic>>[];
    setState(() {
      _business = biz;
      _users = users;
      _loadError = null;
      if (!_edited) _fill(biz);
    });
  }

  void _fill(Map<String, dynamic> b) {
    _filling = true;
    _name.text = '${b['name'] ?? ''}';
    _phone.text = '${b['phone'] ?? ''}';
    _email.text = '${b['email'] ?? ''}';
    _address.text = '${b['address'] ?? ''}';
    _cut.text = numText(b['cutPercent'] ?? 0);
    _cutType = b['cutType'] == 'profit' ? 'profit' : 'revenue';
    _filling = false;
  }

  bool get _active => _business?['isActive'] != false;

  Future<void> _save() async {
    setState(() {
      _saveError = null;
      _saveOk = null;
    });
    if (_name.text.trim().isEmpty) {
      setState(() => _saveError = 'Name is required');
      return;
    }
    final cut = double.tryParse(_cut.text.trim());
    if (cut == null || cut < 0 || cut > 100) {
      setState(() => _saveError = 'Cut percent must be between 0 and 100');
      return;
    }
    setState(() => _saving = true);
    final res = await DioHelper.patchData(
      url: BusinessApi.business(_id),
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
    setState(() {
      _saving = false;
      if (DioHelper.isOk(res)) {
        _saveOk = 'Saved';
        _edited = false;
      } else {
        _saveError = DioHelper.errorMessage(res) ?? 'Failed to save';
      }
    });
    if (DioHelper.isOk(res)) _reloadBusiness();
  }

  Future<void> _toggleActive() async {
    final next = !_active;
    final ok = await confirmAction(
      context,
      title: next ? 'Reactivate this business?' : 'Deactivate this business?',
      confirm: next ? 'Reactivate' : 'Deactivate',
      danger: !next,
    );
    if (!ok || !mounted) return;
    setState(() => _toggling = true);
    final res = await DioHelper.patchData(
      url: BusinessApi.business(_id),
      data: {'isActive': next},
    );
    if (!mounted) return;
    setState(() => _toggling = false);
    if (reportResult(
      context,
      res,
      success: next ? 'Business activated' : 'Business deactivated',
      failure: 'Failed to update status',
    )) {
      setState(() => _business = {...?_business, 'isActive': next});
      _reloadBusiness();
    }
  }

  Future<void> _toggleUser(Map<String, dynamic> u) async {
    final uid = '${u['_id'] ?? ''}';
    setState(() => _userBusy = uid);
    final res = await DioHelper.patchData(
      url: BusinessApi.businessUser(_id, uid),
      data: {'isActive': u['isActive'] == false},
    );
    if (!mounted) return;
    setState(() => _userBusy = null);
    if (reportResult(context, res, failure: 'Failed to update user')) {
      _reloadBusiness();
    }
  }

  Future<void> _addUser() async {
    final created = await openFormSheet<bool>(
      context,
      AddPortalUserSheet(businessId: _id),
    );
    if (created == true && mounted) {
      showToast(context, 'Portal user created');
      _reloadBusiness();
    }
  }

  void _resetPassword(Map<String, dynamic> u) {
    openFormSheet<void>(context, ResetPasswordSheet(businessId: _id, user: u));
  }

  @override
  Widget build(BuildContext context) {
    final biz = _business;
    if (biz == null) {
      if (_loading) {
        return const Center(child: CircularProgressIndicator(strokeWidth: 2));
      }
      return AdminEmptyState(
        message: _loadError ?? 'Business not found',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(label: 'Try again', onPressed: _load),
      );
    }
    final stats = _stats;
    final source = biz['defaultSource'];
    final sourceName =
        source is Map && '${source['mainSourceName'] ?? ''}'.isNotEmpty
            ? '${source['mainSourceName']}'
            : 'Business Portal';
    final name = '${biz['name'] ?? ''}'.trim();

    return RefreshIndicator(
      onRefresh: _load,
      color: AppColors.primary,
      child: AdminPageContent(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 48),
        children: [
          AdminDetailHeader(
            showBack: false,
            title: name.isEmpty ? 'Business' : name,
            trailing: StatusPill(
              label: _active ? 'Active' : 'Inactive',
              status: _active ? 'active' : 'inactive',
            ),
          ),
          CardActions(
            children: [
              SmallAction(
                label: 'View jobs',
                icon: Icons.work_outline,
                // As on the website: the Jobs list searched by the name.
                onPressed:
                    () => Navigator.of(context).pushNamed(
                      '/jobs?search=${Uri.encodeQueryComponent(name)}',
                    ),
              ),
              SmallAction(
                label: _active ? 'Deactivate' : 'Reactivate',
                icon: _active ? Icons.block : Icons.check_circle_outline,
                loading: _toggling,
                onPressed: _toggleActive,
              ),
            ],
          ),
          if (stats != null) ...[
            const SizedBox(height: AppSpacing.md),
            StatGrid(
              tiles: [
                StatTile(label: 'Open', value: '${stats['jobsOpen'] ?? 0}'),
                StatTile(
                  label: 'In progress',
                  value: '${stats['jobsInProgress'] ?? 0}',
                ),
                StatTile(
                  label: 'Completed',
                  value: '${stats['jobsCompleted'] ?? 0}',
                ),
                StatTile(
                  label: 'Est. cut earnings',
                  value: money(stats['estimatedEarnings'] ?? 0),
                ),
              ],
            ),
          ],
          const SectionTitle('Company'),
          AdminCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                LabeledInput(
                  label: 'Name',
                  required: true,
                  controller: _name,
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
                LabeledInput(
                  label: 'Address',
                  controller: _address,
                  maxLines: 3,
                ),
                AdminDropdown<String>(
                  label: 'Cut type',
                  value: _cutType,
                  items: const ['revenue', 'profit'],
                  itemLabel: (v) => v == 'profit' ? 'Profit' : 'Revenue',
                  onChanged:
                      (v) => setState(() {
                        _cutType = v ?? 'revenue';
                        _edited = true;
                      }),
                ),
                LabeledInput(
                  label: 'Cut percent',
                  controller: _cut,
                  keyboardType: decimalKeyboard,
                ),
                Text('Default source', style: AdminTypography.label),
                const SizedBox(height: 6),
                Text(
                  sourceName,
                  style: AdminTypography.body.copyWith(color: AppColors.muted),
                ),
                const SizedBox(height: AppSpacing.md),
                if (_saveError != null) MessageLine(_saveError!),
                if (_saveOk != null) MessageLine(_saveOk!, ok: true),
                PrimaryButton(
                  label: 'Save changes',
                  loading: _saving,
                  onPressed: _saving ? null : _save,
                ),
              ],
            ),
          ),
          SectionTitle(
            'Portal users',
            trailing: SmallAction(
              label: 'Add user',
              icon: Icons.person_add_alt,
              primary: true,
              onPressed: _addUser,
            ),
          ),
          if (_users.isEmpty)
            AdminCard(
              child: Text(
                'No portal users yet',
                style: AdminTypography.body.copyWith(color: AppColors.muted),
              ),
            )
          else
            for (final u in _users)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _UserCard(
                  user: u,
                  busy: _userBusy == '${u['_id']}',
                  onToggle: () => _toggleUser(u),
                  onReset: () => _resetPassword(u),
                ),
              ),
        ],
      ),
    );
  }
}

class _UserCard extends StatelessWidget {
  const _UserCard({
    required this.user,
    required this.busy,
    required this.onToggle,
    required this.onReset,
  });

  final Map<String, dynamic> user;
  final bool busy;
  final VoidCallback onToggle;
  final VoidCallback onReset;

  @override
  Widget build(BuildContext context) {
    String s(String k) => (user[k] ?? '').toString().trim();
    final active = user['isActive'] != false;
    return DispatchCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  s('name'),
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
          InfoLine(Icons.badge_outlined, 'Role: ${capitalize(s('role'))}'),
          CardActions(
            children: [
              SmallAction(
                label: active ? 'Deactivate' : 'Activate',
                loading: busy,
                onPressed: onToggle,
              ),
              SmallAction(label: 'Reset password', onPressed: onReset),
            ],
          ),
        ],
      ),
    );
  }
}
