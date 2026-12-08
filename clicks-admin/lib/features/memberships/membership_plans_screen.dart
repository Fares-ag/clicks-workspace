import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'membership_api.dart';
import 'membership_plan_editor.dart';
import 'plan_form.dart';

/// Full-admin: the membership packages customers can buy.
/// Mirrors pages/Memberships/MembershipPlans.jsx.
class MembershipPlansScreen extends StatefulWidget {
  const MembershipPlansScreen({super.key});

  @override
  State<MembershipPlansScreen> createState() => _MembershipPlansScreenState();
}

class _MembershipPlansScreenState extends State<MembershipPlansScreen> {
  List<Map<String, dynamic>>? _plans;
  Map<String, dynamic>? _meta;
  String? _error;
  String? _toggling;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final results = await Future.wait([
      DioHelper.getWithMemory(
        url: MembershipApi.plans,
        query: MembershipApi.plansQuery,
        onData: (data) {
          if (mounted) setState(() => _plans = MembershipApi.plansFrom(data));
        },
      ),
      DioHelper.getWithMemory(
        url: MembershipApi.planMeta,
        onData: (data) {
          if (mounted && data is Map) {
            setState(() => _meta = Map<String, dynamic>.from(data));
          }
        },
      ),
    ]);
    if (!mounted) return;
    final res = results.first;
    setState(() {
      _error =
          DioHelper.isOk(res)
              ? null
              : (DioHelper.errorMessage(res) ?? 'Failed to load packages');
    });
  }

  int get _nextSortOrder {
    var m = 0;
    for (final p in _plans ?? const <Map<String, dynamic>>[]) {
      final s = p['sortOrder'];
      final n = s is num ? s.toInt() : int.tryParse('$s') ?? 0;
      if (n > m) m = n;
    }
    return m + 1;
  }

  Future<void> _openEditor(Map<String, dynamic>? plan) async {
    final saved = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder:
            (_) => MembershipPlanEditor(
              plan: plan,
              meta: _meta,
              nextSortOrder: _nextSortOrder,
            ),
      ),
    );
    if (saved == true && mounted) {
      showToast(context, plan == null ? 'Package created' : 'Package saved');
      _load();
    }
  }

  Future<void> _setOnSale(Map<String, dynamic> plan, bool active) async {
    if (!active) {
      final members = (plan['activeMembers'] as num?)?.toInt() ?? 0;
      final ok = await confirmAction(
        context,
        title: 'Take ${str(plan['name_en'])} off sale?',
        message:
            'Customers will no longer see it in the app. '
            '${members == 0 ? 'It has no active members.' : '${members == 1 ? '1 active member keeps' : '$members active members keep'} their membership until it ends.'}',
        confirm: 'Take off sale',
        cancel: 'Keep on sale',
      );
      if (!ok || !mounted) return;
    }
    final id = str(plan['id'] ?? plan['_id']);
    setState(() => _toggling = id);
    final res = await DioHelper.patchData(
      url: MembershipApi.plan(id),
      data: {'active': active},
    );
    if (!mounted) return;
    setState(() => _toggling = null);
    if (reportResult(
      context,
      res,
      success: active ? 'Package on sale' : 'Package taken off sale',
      failure: 'Could not change the package',
    )) {
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final plans = _plans;
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 96),
        children: [
          Text(
            'The packages customers can buy in the app. Edits apply to new '
            'purchases; members keep what they bought.',
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: AppSpacing.sm),
          PrimaryButton(
            label: 'New package',
            icon: const Icon(Icons.add, size: 18, color: Colors.white),
            onPressed: () => _openEditor(null),
          ),
          const SizedBox(height: AppSpacing.md),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.sm),
              child: Text(
                _error!,
                style: AdminTypography.caption.copyWith(
                  color: AppColors.danger,
                ),
              ),
            ),
          if (plans == null && _error == null)
            const Padding(
              padding: EdgeInsets.all(AppSpacing.xl),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            )
          else if (plans == null || plans.isEmpty)
            DispatchCard(
              child: SizedBox(
                height: 200,
                child: AdminEmptyState(
                  message:
                      plans == null
                          ? 'Packages could not be loaded. Pull down to try again.'
                          : 'No packages yet. Create the first membership package '
                              'customers can buy in the app.',
                ),
              ),
            )
          else
            for (final plan in plans) ...[
              _PackageCard(
                plan: plan,
                busy: _toggling == str(plan['id'] ?? plan['_id']),
                onEdit: () => _openEditor(plan),
                onToggle: (v) => _setOnSale(plan, v),
              ),
              const SizedBox(height: 10),
            ],
        ],
      ),
    );
  }
}

class _PackageCard extends StatelessWidget {
  const _PackageCard({
    required this.plan,
    required this.busy,
    required this.onEdit,
    required this.onToggle,
  });

  final Map<String, dynamic> plan;
  final bool busy;
  final VoidCallback onEdit;
  final ValueChanged<bool> onToggle;

  @override
  Widget build(BuildContext context) {
    final active = plan['active'] == true;
    final rows = listOfMaps(plan['intervals']);
    Map<String, dynamic>? rowFor(String key) =>
        rows.where((r) => r['interval'] == key).firstOrNull;
    final offered = [
      for (final def in planIntervals)
        if (rowFor(def.key) != null) (def.label, rowFor(def.key)!),
    ];
    final discount = (plan['discountPercent'] as num?) ?? 0;
    final eligible = (plan['eligibleServiceTypes'] as List?)?.length ?? 0;
    final members = plan['activeMembers'] as num?;
    final nameAr = str(plan['name_ar']);

    return Opacity(
      opacity: active ? 1 : 0.75,
      child: DispatchCard(
        onTap: onEdit,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        str(plan['name_en']),
                        style: AdminTypography.heading,
                      ),
                      const SizedBox(height: 2),
                      Wrap(
                        spacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          if (nameAr.isNotEmpty)
                            Text(
                              nameAr,
                              textDirection: TextDirection.rtl,
                              style: AdminTypography.caption,
                            ),
                          _CodeTag(str(plan['code'])),
                        ],
                      ),
                    ],
                  ),
                ),
                Column(
                  children: [
                    Switch(
                      value: active,
                      activeThumbColor: AppColors.primary,
                      onChanged: busy ? null : onToggle,
                    ),
                    Text(
                      active ? 'On sale' : 'Off sale',
                      style: AdminTypography.caption.copyWith(
                        color: active ? AppColors.success : AppColors.muted,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            Row(
              children: [
                for (final def in planIntervals) ...[
                  if (def != planIntervals.first) const SizedBox(width: 8),
                  Expanded(
                    child: _PriceTile(label: def.label, row: rowFor(def.key)),
                  ),
                ],
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            _Fact(
              'Included',
              offered.isEmpty
                  ? 'No billing option yet'
                  : offered
                      .map(
                        (o) =>
                            offered.length > 1
                                ? '${o.$1}: ${includedSummary(o.$2)}'
                                : includedSummary(o.$2),
                      )
                      .join('\n'),
            ),
            _Fact(
              'Discount',
              discount > 0
                  ? '$discount% off ${plural(eligible, 'service')}'
                  : 'None',
            ),
            _Fact(
              'Emergency',
              plan['coversEmergency'] == true
                  ? 'Covered by the membership'
                  : 'Charged in full',
            ),
            const Divider(height: 20),
            Row(
              children: [
                Expanded(
                  child: Text(
                    members == null
                        ? ''
                        : members == 0
                        ? 'No active members'
                        : '$members active member${members == 1 ? '' : 's'}',
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.muted,
                    ),
                  ),
                ),
                SmallAction(
                  label: 'Edit package',
                  icon: Icons.edit_outlined,
                  onPressed: onEdit,
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _CodeTag extends StatelessWidget {
  const _CodeTag(this.code);
  final String code;

  @override
  Widget build(BuildContext context) {
    if (code.isEmpty) return const SizedBox.shrink();
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(
        color: AppColors.selection,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        code,
        style: AdminTypography.caption.copyWith(
          fontFamily: 'monospace',
          fontSize: 12,
        ),
      ),
    );
  }
}

class _PriceTile extends StatelessWidget {
  const _PriceTile({required this.label, required this.row});
  final String label;
  final Map<String, dynamic>? row;

  @override
  Widget build(BuildContext context) {
    final r = row;
    final months =
        r == null
            ? 1
            : ((r['durationMonths'] as num?)?.toInt() ?? 1).clamp(1, 1000);
    final price = r == null ? null : num.tryParse('${r['priceQar']}');
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: r == null ? AppColors.pageBackground : AppColors.primaryTint,
        borderRadius: BorderRadius.circular(AppRadii.md),
        border: Border.all(
          color: r == null ? AppColors.border : AppColors.primaryLine,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: AdminTypography.label.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: 4),
          if (r == null)
            Text(
              'Not offered',
              style: AdminTypography.body.copyWith(color: AppColors.muted),
            )
          else ...[
            Text(
              qar(price),
              style: AdminTypography.body.copyWith(fontWeight: FontWeight.w700),
            ),
            Text(
              months == 1 ? 'for 1 month' : 'for $months months',
              style: AdminTypography.caption,
            ),
            if (months > 1 && price != null)
              Text(
                '${qar(price / months)} a month',
                style: AdminTypography.caption,
              ),
          ],
        ],
      ),
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 84,
            child: Text(
              label,
              style: AdminTypography.label.copyWith(color: AppColors.muted),
            ),
          ),
          Expanded(child: Text(value, style: AdminTypography.body)),
        ],
      ),
    );
  }
}
