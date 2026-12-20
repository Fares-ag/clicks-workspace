import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_info_list.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/forms/form_fields.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'membership_api.dart';

/// One customer membership: details, usage, history, refunds and the admin
/// actions. Mirrors pages/Memberships/MembershipDetailModal.jsx (a page of
/// its own on the phone).
class MembershipDetailScreen extends StatefulWidget {
  const MembershipDetailScreen({super.key, required this.membershipId});
  final String membershipId;

  @override
  State<MembershipDetailScreen> createState() => _MembershipDetailScreenState();
}

class _MembershipDetailScreenState extends State<MembershipDetailScreen> {
  Map<String, dynamic>? _sub;
  List<Map<String, dynamic>> _refunds = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await DioHelper.getWithMemory(
      url: MembershipApi.subscription(widget.membershipId),
      onData: (data) {
        if (!mounted || data is! Map || data['subscription'] is! Map) return;
        setState(() {
          _sub = Map<String, dynamic>.from(data['subscription'] as Map);
          _refunds = listOfMaps(data['refunds']);
          _loading = false;
          _error = null;
        });
      },
    );
    if (!mounted) return;
    if (!DioHelper.isOk(res)) {
      setState(() {
        _loading = false;
        _error = DioHelper.errorMessage(res) ?? 'Membership not found.';
      });
    }
  }

  Future<void> _start(_Action action) async {
    final sub = _sub;
    if (sub == null) return;
    final done = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
      ),
      builder:
          (_) => _ActionSheet(
            action: action,
            membershipId: widget.membershipId,
            sub: sub,
          ),
    );
    if (done != null && mounted) {
      showToast(context, done);
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.pageBackground,
      body: SafeArea(child: _body()),
    );
  }

  Widget _body() {
    final sub = _sub;
    if (sub == null) {
      return Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            const AdminDetailHeader(title: 'Membership'),
            Expanded(
              child:
                  _loading
                      ? const Center(
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                      : AdminEmptyState(
                        message: _error ?? 'Membership not found.',
                        action: PrimaryButton(
                          label: 'Try again',
                          onPressed: () {
                            setState(() => _loading = true);
                            _load();
                          },
                        ),
                      ),
            ),
          ],
        ),
      );
    }

    final status = str(sub['status']);
    final canExtend = status == 'active' || status == 'expired';
    final canCancel = status == 'active';
    final buckets = usageBuckets(sub);
    final customer = mapOf(sub['customer']);
    final customerId = str(customer['id']);
    final phone = str(customer['phone']);
    final history = listOfMaps(sub['history']).reversed.toList();
    final plan =
        str(sub['planName']).isNotEmpty
            ? str(sub['planName'])
            : (str(sub['planCode']).isNotEmpty ? str(sub['planCode']) : '—');

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 48),
        children: [
          AdminDetailHeader(
            title:
                str(sub['planName']).isEmpty
                    ? 'Membership'
                    : str(sub['planName']),
            trailing: StatusPill(
              label: membershipStatusLabel(status),
              status: membershipStatusTone(status),
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          CardActions(
            children: [
              if (customerId.isNotEmpty)
                SmallAction(
                  label: 'Open client',
                  icon: Icons.person_outline,
                  onPressed:
                      () => Navigator.of(
                        context,
                      ).pushNamed('/clients/$customerId'),
                ),
              if (phone.isNotEmpty)
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  onPressed: () => callNumber(context, phone),
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          AdminCard(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            child: AdminInfoList(
              items: [
                AdminInfoItem(label: 'Customer', value: customerLabel(sub)),
                AdminInfoItem(
                  label: 'Phone',
                  value: phone.isEmpty ? '—' : phone,
                ),
                AdminInfoItem(label: 'Plate', value: plateLabel(sub)),
                AdminInfoItem(
                  label: 'Package',
                  value: '$plan · ${str(sub['interval'])}',
                ),
                AdminInfoItem(
                  label: 'Price',
                  value:
                      sub['comp'] == true
                          ? 'Complimentary'
                          : qar(sub['priceQar'] ?? 0),
                ),
                AdminInfoItem(
                  label: 'Starts',
                  value: QatarDate.formatDay(sub['startDate']),
                ),
                AdminInfoItem(
                  label: 'Ends',
                  value: QatarDate.formatDay(sub['endDate']),
                ),
                if (sub['cancel_at_period_end'] == true)
                  const AdminInfoItem(
                    label: 'Cancel',
                    value: 'Ends at period end',
                  ),
                if (sub['coversEmergency'] == true)
                  const AdminInfoItem(label: 'Emergency', value: 'Covered'),
              ],
            ),
          ),
          if (buckets.isNotEmpty)
            _ListSection(
              title: 'Usage',
              rows: [for (final b in buckets) (b, '${usedFor(sub, b)} used')],
            ),
          if (history.isNotEmpty)
            _ListSection(
              title: 'History',
              rows: [
                for (final h in history)
                  (
                    str(h['action']),
                    [
                      QatarDate.formatDateTime(h['at']),
                      if (str(h['note']).isNotEmpty) str(h['note']),
                    ].join(' · '),
                  ),
              ],
            ),
          if (_refunds.isNotEmpty)
            _ListSection(
              title: 'Refunds',
              intro: Row(
                children: [
                  Text('Approval is on the ', style: AdminTypography.caption),
                  InkWell(
                    onTap: () => Navigator.of(context).pushNamed('/refunds'),
                    child: Text(
                      'Refunds',
                      style: AdminTypography.caption.copyWith(
                        color: AppColors.primary,
                        fontWeight: FontWeight.w600,
                        decoration: TextDecoration.underline,
                      ),
                    ),
                  ),
                  Text(' page.', style: AdminTypography.caption),
                ],
              ),
              rows: [
                for (final r in _refunds)
                  (
                    '${qar(r['amount'] ?? 0)} · ${str(r['status'])}',
                    str(r['reason']),
                  ),
              ],
            ),
          AdminCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Actions', style: AdminTypography.heading),
                CardActions(
                  children: [
                    if (canExtend)
                      SmallAction(
                        label: 'Extend',
                        icon: Icons.update,
                        onPressed: () => _start(_Action.extend),
                      ),
                    if (buckets.isNotEmpty)
                      SmallAction(
                        label: 'Adjust usage',
                        icon: Icons.tune,
                        onPressed: () => _start(_Action.usage),
                      ),
                    if (canCancel) ...[
                      SmallAction(
                        label: 'Cancel at period end',
                        icon: Icons.event_busy,
                        onPressed: () => _start(_Action.cancelPeriodEnd),
                      ),
                      SmallAction(
                        label: 'Cancel immediately',
                        icon: Icons.block,
                        onPressed: () => _start(_Action.cancelImmediate),
                      ),
                    ],
                    SmallAction(
                      label: 'Request refund',
                      icon: Icons.undo,
                      onPressed: () => _start(_Action.refund),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ListSection extends StatelessWidget {
  const _ListSection({required this.title, required this.rows, this.intro});
  final String title;
  final List<(String, String)> rows;
  final Widget? intro;

  @override
  Widget build(BuildContext context) {
    return AdminCard(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: AdminTypography.heading),
          if (intro != null) ...[const SizedBox(height: 4), intro!],
          const SizedBox(height: 4),
          for (var i = 0; i < rows.length; i++) ...[
            if (i > 0) const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    rows[i].$1,
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (rows[i].$2.isNotEmpty)
                    Text(
                      rows[i].$2,
                      style: AdminTypography.caption.copyWith(
                        color: AppColors.muted,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

enum _Action { extend, usage, cancelPeriodEnd, cancelImmediate, refund }

extension on _Action {
  String get title => switch (this) {
    _Action.extend => 'Extend',
    _Action.usage => 'Adjust usage',
    _Action.cancelPeriodEnd => 'Cancel at period end',
    _Action.cancelImmediate => 'Cancel immediately',
    _Action.refund => 'Request refund',
  };

  String get done => switch (this) {
    _Action.extend => 'Membership extended',
    _Action.usage => 'Usage saved',
    _Action.cancelPeriodEnd => 'Membership will end at period end',
    _Action.cancelImmediate => 'Membership cancelled',
    _Action.refund =>
      'Refund requested. Finance approves it on the Refunds page.',
  };
}

/// The form of one action, in a bottom sheet. Pops a success message.
class _ActionSheet extends StatefulWidget {
  const _ActionSheet({
    required this.action,
    required this.membershipId,
    required this.sub,
  });

  final _Action action;
  final String membershipId;
  final Map<String, dynamic> sub;

  @override
  State<_ActionSheet> createState() => _ActionSheetState();
}

class _ActionSheetState extends State<_ActionSheet> {
  final _reason = TextEditingController();
  final _days = TextEditingController(text: '30');
  final _months = TextEditingController();
  final _amount = TextEditingController();
  final _used = TextEditingController();
  late final List<String> _buckets = usageBuckets(widget.sub);
  String _bucket = '';
  String? _error;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    if (widget.action == _Action.usage && _buckets.isNotEmpty) {
      _bucket = _buckets.first;
      _used.text = '${usedFor(widget.sub, _bucket)}';
    }
  }

  @override
  void dispose() {
    for (final c in [_reason, _days, _months, _amount, _used]) {
      c.dispose();
    }
    super.dispose();
  }

  num? _n(TextEditingController c) => num.tryParse(c.text.trim());

  Future<void> _submit() async {
    setState(() => _error = null);
    final reason = _reason.text.trim();
    if (reason.isEmpty) {
      setState(() => _error = 'A reason is required');
      return;
    }
    final id = widget.membershipId;
    late final String url;
    late final Map<String, dynamic> body;
    switch (widget.action) {
      case _Action.extend:
        url = MembershipApi.extend(id);
        body = {
          'reason': reason,
          if (_months.text.trim().isNotEmpty)
            'months': _n(_months)
          else
            'days': _n(_days),
        };
      case _Action.cancelPeriodEnd:
      case _Action.cancelImmediate:
        url = MembershipApi.cancel(id);
        body = {
          'mode':
              widget.action == _Action.cancelImmediate
                  ? 'immediate'
                  : 'period_end',
          'reason': reason,
        };
      case _Action.refund:
        url = MembershipApi.refund(id);
        body = {
          'reason': reason,
          if (_amount.text.trim().isNotEmpty) 'amount': _n(_amount),
        };
      case _Action.usage:
        url = MembershipApi.usage(id);
        body = {'bucket': _bucket, 'used': _n(_used), 'reason': reason};
    }
    setState(() => _saving = true);
    final res = await DioHelper.postData(url: url, data: body);
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(widget.action.done);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Request failed';
    });
  }

  Widget _field(
    String label,
    TextEditingController c, {
    bool decimal = false,
    String? hint,
  }) {
    return AdminLabeledField(
      label: label,
      child: TextField(
        controller: c,
        keyboardType: TextInputType.numberWithOptions(decimal: decimal),
        decoration: InputDecoration(hintText: hint),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.action;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(a.title, style: AdminTypography.heading),
            const SizedBox(height: AppSpacing.md),
            if (a == _Action.extend) ...[
              _field('Days to add', _days),
              _field('Or months (overrides days)', _months),
            ],
            if (a == _Action.usage) ...[
              AdminDropdown<String>(
                label: 'Bucket',
                value: _bucket,
                items: _buckets,
                itemLabel: (b) => b,
                onChanged:
                    (v) => setState(() {
                      _bucket = v ?? _bucket;
                      _used.text = '${usedFor(widget.sub, _bucket)}';
                    }),
              ),
              _field('Used visits', _used),
            ],
            if (a == _Action.refund)
              _field(
                'Amount (${currentCurrency()}) (empty = everything refundable)',
                _amount,
                decimal: true,
              ),
            AdminLabeledField(
              label: 'Reason (required)',
              child: TextField(
                controller: _reason,
                autofocus:
                    a == _Action.cancelPeriodEnd ||
                    a == _Action.cancelImmediate,
                textCapitalization: TextCapitalization.sentences,
              ),
            ),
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
            Row(
              children: [
                Expanded(
                  child: PrimaryButton(
                    label: 'Back',
                    outlined: true,
                    onPressed:
                        _saving ? null : () => Navigator.of(context).pop(),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: PrimaryButton(
                    label: 'Confirm',
                    loading: _saving,
                    onPressed: _saving ? null : _submit,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
