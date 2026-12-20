import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_info_list.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'clients_api.dart';

// The website's ClientMemberships, MembershipDetailModal and
// GrantMembershipModal (pages/Memberships), for full admins only.

const _membershipStatus = {
  'active': ('Active', 'active'),
  'pending_payment': ('Pending payment', 'pending'),
  'expired': ('Expired', 'expired'),
  'cancelled': ('Cancelled', 'cancelled'),
  'paid_duplicate': ('Paid duplicate', 'on_hold'),
};

Widget membershipStatusPill(String status) {
  final s = _membershipStatus[status];
  return StatusPill(
    label: s?.$1 ?? (status.isEmpty ? '—' : status),
    status: s?.$2 ?? 'expired',
  );
}

String _vehicleLabel(Map<String, dynamic> v) {
  final model = [
    clientText(v, 'make'),
    clientText(v, 'model'),
    clientText(v, 'year'),
  ].where((e) => e.isNotEmpty).join(' ');
  final parts = [clientText(v, 'plate'), model].where((e) => e.isNotEmpty);
  return parts.isEmpty ? 'Vehicle' : parts.join(' · ');
}

String _subId(Map<String, dynamic> m) =>
    clientText(m, 'id').isNotEmpty ? clientText(m, 'id') : clientText(m, '_id');

Map<String, dynamic>? _vehicleOf(Map<String, dynamic> m) {
  final v = m['vehicle'];
  return v is Map ? Map<String, dynamic>.from(v) : null;
}

String _plateOf(Map<String, dynamic> m) {
  final p = clientText(_vehicleOf(m), 'plate');
  return p.isEmpty ? '—' : p;
}

List<Map<String, dynamic>> _maps(dynamic raw) =>
    raw is List
        ? raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : const [];

List<String> _usageBuckets(Map<String, dynamic> sub) {
  return _maps(sub['included'])
      .map((inc) {
        final b = clientText(inc, 'bucket');
        if (b.isNotEmpty) return b;
        final types = inc['serviceTypes'];
        return types is List && types.isNotEmpty ? '${types.first}'.trim() : '';
      })
      .where((b) => b.isNotEmpty)
      .toList();
}

int _usedFor(Map<String, dynamic> sub, String bucket) {
  for (final u in _maps(sub['usage'])) {
    if (u['bucket'] == bucket || u['serviceType'] == bucket) {
      return int.tryParse('${u['used'] ?? 0}') ?? 0;
    }
  }
  return 0;
}

/// The "Memberships" section of a client's page.
class ClientMembershipsSection extends StatefulWidget {
  const ClientMembershipsSection({super.key, required this.customerId});
  final String customerId;

  @override
  State<ClientMembershipsSection> createState() =>
      _ClientMembershipsSectionState();
}

class _ClientMembershipsSectionState extends State<ClientMembershipsSection> {
  List<Map<String, dynamic>>? _vehicles;
  List<Map<String, dynamic>>? _memberships;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final results = await Future.wait([
      DioHelper.getWithMemory(
        url: ClientsApi.garage(widget.customerId),
        onData: (d) {
          if (mounted && d is Map) {
            setState(() => _vehicles = _maps(d['vehicles']));
          }
        },
      ),
      DioHelper.getWithMemory(
        url: ClientsApi.memberships,
        query: {'customer_id': widget.customerId, 'limit': 50},
        onData: (d) {
          if (mounted && d is Map) {
            setState(() => _memberships = _maps(d['subscriptions']));
          }
        },
      ),
    ]);
    if (!mounted) return;
    final failed = results.where((r) => !DioHelper.isOk(r));
    setState(() {
      _error =
          failed.isEmpty
              ? null
              : (DioHelper.errorMessage(failed.first) ??
                  'The memberships could not be loaded.');
    });
  }

  Map<String, dynamic>? _liveFor(String vehicleId) {
    for (final m in _memberships ?? const <Map<String, dynamic>>[]) {
      final vid =
          clientText(_vehicleOf(m), 'id').isNotEmpty
              ? clientText(_vehicleOf(m), 'id')
              : clientText(m, 'customer_vehicle_id');
      final st = clientText(m, 'status');
      if (vid == vehicleId && (st == 'active' || st == 'pending_payment')) {
        return m;
      }
    }
    return null;
  }

  Future<void> _open(String id) async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
      ),
      builder: (_) => MembershipDetailSheet(membershipId: id),
    );
    // An action inside may have changed it: show the fresh list.
    if (mounted) _load();
  }

  Future<void> _grant() async {
    final granted = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
      ),
      builder: (_) => _GrantMembershipSheet(vehicles: _vehicles ?? const []),
    );
    if (granted == true && mounted) {
      showToast(context, 'Membership granted');
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final vehicles = _vehicles;
    final memberships = _memberships;
    final loading = vehicles == null || memberships == null;
    return AdminCard(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text('Memberships', style: AdminTypography.heading),
              ),
              SmallAction(
                label: 'Grant membership',
                icon: Icons.card_membership_outlined,
                onPressed: vehicles == null ? null : _grant,
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          if (loading && _error == null)
            const Padding(
              padding: EdgeInsets.all(AppSpacing.sm),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            ),
          if (_error != null)
            Text(
              _error!,
              style: AdminTypography.caption.copyWith(color: AppColors.danger),
            ),
          if (!loading && vehicles.isEmpty && memberships.isEmpty)
            Text('No vehicles on this account.', style: AdminTypography.body),
          if (!loading)
            for (final v in vehicles) _vehicleRow(v),
          if (!loading && memberships.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.sm),
            Text(
              'All memberships',
              style: AdminTypography.label.copyWith(color: AppColors.muted),
            ),
            for (final m in memberships)
              InkWell(
                onTap: _subId(m).isEmpty ? null : () => _open(_subId(m)),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    children: [
                      membershipStatusPill(clientText(m, 'status')),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Text(
                          '${clientText(m, 'planName').isNotEmpty ? clientText(m, 'planName') : clientText(m, 'planCode')}'
                          ' · ${_plateOf(m)} · ${QatarDate.formatDay(m['endDate'])}',
                          style: AdminTypography.caption,
                        ),
                      ),
                      const Icon(Icons.chevron_right, color: AppColors.muted),
                    ],
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }

  Widget _vehicleRow(Map<String, dynamic> v) {
    final live = _liveFor(clientText(v, 'id'));
    return InkWell(
      onTap: live == null ? null : () => _open(_subId(live)),
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          border: Border.all(color: AppColors.border),
          borderRadius: BorderRadius.circular(AppRadii.md),
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _vehicleLabel(v),
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    live == null
                        ? 'No active membership'
                        : '${clientText(live, 'planName')} · until ${QatarDate.formatDay(live['endDate'])}',
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ),
            ),
            if (live != null) membershipStatusPill(clientText(live, 'status')),
          ],
        ),
      ),
    );
  }
}

/// One membership: its details, usage, history and refunds, with Extend,
/// Adjust usage, Cancel and Request refund.
class MembershipDetailSheet extends StatefulWidget {
  const MembershipDetailSheet({super.key, required this.membershipId});
  final String membershipId;

  @override
  State<MembershipDetailSheet> createState() => _MembershipDetailSheetState();
}

class _MembershipDetailSheetState extends State<MembershipDetailSheet> {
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
      url: ClientsApi.membership(widget.membershipId),
      onData: (d) {
        if (!mounted || d is! Map || d['subscription'] is! Map) return;
        setState(() {
          _sub = Map<String, dynamic>.from(d['subscription'] as Map);
          _refunds = _maps(d['refunds']);
        });
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      _error =
          DioHelper.isOk(res)
              ? null
              : (DioHelper.errorMessage(res) ?? 'Membership not found.');
    });
  }

  Future<void> _act(String action) async {
    final sub = _sub;
    if (sub == null) return;
    final done = await showDialog<bool>(
      context: context,
      builder:
          (_) => _MembershipActionDialog(
            membershipId: widget.membershipId,
            action: action,
            sub: sub,
          ),
    );
    if (done == true && mounted) {
      showToast(context, 'Saved');
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final sub = _sub;
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.85,
      maxChildSize: 0.95,
      builder: (context, scroll) {
        if (sub == null) {
          return Center(
            child:
                _loading
                    ? const CircularProgressIndicator(strokeWidth: 2)
                    : Text(_error ?? 'Membership not found.'),
          );
        }
        return ListView(
          controller: scroll,
          padding: const EdgeInsets.all(AppSpacing.md),
          children: _details(sub),
        );
      },
    );
  }

  List<Widget> _details(Map<String, dynamic> sub) {
    final status = clientText(sub, 'status');
    final buckets = _usageBuckets(sub);
    final customer =
        sub['customer'] is Map
            ? Map<String, dynamic>.from(sub['customer'] as Map)
            : null;
    final customerLabel =
        clientText(customer, 'name').isNotEmpty
            ? clientText(customer, 'name')
            : (clientText(customer, 'phone').isNotEmpty
                ? clientText(customer, 'phone')
                : '—');
    final history = _maps(sub['history']).reversed.toList();
    TextStyle sectionStyle = AdminTypography.label.copyWith(
      color: AppColors.muted,
      fontWeight: FontWeight.w700,
    );
    return [
      Row(
        children: [
          Expanded(
            child: Text(
              clientText(sub, 'planName').isEmpty
                  ? 'Membership'
                  : clientText(sub, 'planName'),
              style: AdminTypography.heading,
            ),
          ),
          membershipStatusPill(status),
        ],
      ),
      if (_error != null)
        Text(
          _error!,
          style: AdminTypography.caption.copyWith(color: AppColors.danger),
        ),
      const SizedBox(height: AppSpacing.sm),
      AdminInfoList(
        items: [
          AdminInfoItem(label: 'Customer', value: customerLabel),
          AdminInfoItem(
            label: 'Phone',
            value:
                clientText(customer, 'phone').isEmpty
                    ? '—'
                    : clientText(customer, 'phone'),
          ),
          AdminInfoItem(label: 'Plate', value: _plateOf(sub)),
          AdminInfoItem(
            label: 'Package',
            value:
                '${clientText(sub, 'planName').isNotEmpty ? clientText(sub, 'planName') : (clientText(sub, 'planCode').isNotEmpty ? clientText(sub, 'planCode') : '—')} · ${clientText(sub, 'interval')}',
          ),
          AdminInfoItem(
            label: 'Price',
            value:
                sub['comp'] == true
                    ? 'Complimentary'
                    : formatQar(sub['priceQar']),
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
            const AdminInfoItem(label: 'Cancel', value: 'Ends at period end'),
          if (sub['coversEmergency'] == true)
            const AdminInfoItem(label: 'Emergency', value: 'Covered'),
        ],
      ),
      if (buckets.isNotEmpty) ...[
        const SizedBox(height: AppSpacing.md),
        Text('Usage', style: sectionStyle),
        for (final b in buckets)
          InfoLine(Icons.check_circle_outline, '$b: ${_usedFor(sub, b)} used'),
      ],
      if (history.isNotEmpty) ...[
        const SizedBox(height: AppSpacing.md),
        Text('History', style: sectionStyle),
        for (final h in history)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  clientText(h, 'action'),
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                Text(
                  [
                    QatarDate.formatDateTime(h['at']),
                    if (clientText(h, 'note').isNotEmpty) clientText(h, 'note'),
                  ].join(' · '),
                  style: AdminTypography.caption.copyWith(
                    color: AppColors.muted,
                  ),
                ),
              ],
            ),
          ),
      ],
      if (_refunds.isNotEmpty) ...[
        const SizedBox(height: AppSpacing.md),
        Text('Refunds', style: sectionStyle),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton(
            onPressed: () => Navigator.of(context).pushNamed('/refunds'),
            child: const Text('Approve on the Refunds page'),
          ),
        ),
        for (final r in _refunds)
          InfoLine(
            Icons.undo,
            '${formatQar(r['amount'])} · ${clientText(r, 'status')}'
            '${clientText(r, 'reason').isEmpty ? '' : '\n${clientText(r, 'reason')}'}',
          ),
      ],
      const SizedBox(height: AppSpacing.sm),
      CardActions(
        children: [
          if (status == 'active' || status == 'expired')
            SmallAction(
              label: 'Extend',
              icon: Icons.update,
              onPressed: () => _act('extend'),
            ),
          if (buckets.isNotEmpty)
            SmallAction(
              label: 'Adjust usage',
              icon: Icons.tune,
              onPressed: () => _act('usage'),
            ),
          if (status == 'active') ...[
            SmallAction(
              label: 'Cancel at period end',
              icon: Icons.event_busy_outlined,
              onPressed: () => _act('cancel_period_end'),
            ),
            SmallAction(
              label: 'Cancel immediately',
              icon: Icons.cancel_outlined,
              onPressed: () => _act('cancel_immediate'),
            ),
          ],
          SmallAction(
            label: 'Request refund',
            icon: Icons.undo,
            onPressed: () => _act('refund'),
          ),
        ],
      ),
      const SizedBox(height: AppSpacing.md),
      PrimaryButton(
        label: 'Close',
        outlined: true,
        onPressed: () => Navigator.pop(context),
      ),
    ];
  }
}

class _MembershipActionDialog extends StatefulWidget {
  const _MembershipActionDialog({
    required this.membershipId,
    required this.action,
    required this.sub,
  });

  final String membershipId;
  final String action;
  final Map<String, dynamic> sub;

  @override
  State<_MembershipActionDialog> createState() =>
      _MembershipActionDialogState();
}

class _MembershipActionDialogState extends State<_MembershipActionDialog> {
  final _reason = TextEditingController();
  final _days = TextEditingController(text: '30');
  final _months = TextEditingController();
  final _amount = TextEditingController();
  late final _buckets = _usageBuckets(widget.sub);
  late String _bucket = _buckets.isEmpty ? '' : _buckets.first;
  late final _used = TextEditingController(
    text: '${_usedFor(widget.sub, _bucket)}',
  );
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_reason, _days, _months, _amount, _used]) {
      c.dispose();
    }
    super.dispose();
  }

  String get _title => switch (widget.action) {
    'extend' => 'Extend',
    'usage' => 'Adjust usage',
    'cancel_period_end' => 'Cancel at period end',
    'cancel_immediate' => 'Cancel immediately',
    _ => 'Request refund',
  };

  Future<void> _submit() async {
    final reason = _reason.text.trim();
    if (reason.isEmpty) {
      setState(() => _error = 'A reason is required');
      return;
    }
    final id = widget.membershipId;
    late final String url;
    final body = <String, dynamic>{'reason': reason};
    switch (widget.action) {
      case 'extend':
        url = ClientsApi.membershipExtend(id);
        if (_months.text.trim().isNotEmpty) {
          body['months'] = num.tryParse(_months.text.trim());
        } else {
          body['days'] = num.tryParse(_days.text.trim());
        }
      case 'usage':
        url = ClientsApi.membershipUsage(id);
        body['bucket'] = _bucket;
        body['used'] = num.tryParse(_used.text.trim());
      case 'cancel_period_end':
      case 'cancel_immediate':
        url = ClientsApi.membershipCancel(id);
        body['mode'] =
            widget.action == 'cancel_immediate' ? 'immediate' : 'period_end';
      default:
        url = ClientsApi.membershipRefund(id);
        if (_amount.text.trim().isNotEmpty) {
          body['amount'] = num.tryParse(_amount.text.trim());
        }
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final res = await DioHelper.postData(url: url, data: body);
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.pop(context, true);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Request failed';
    });
  }

  Widget _number(
    TextEditingController c,
    String label, {
    bool decimal = false,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: TextField(
        controller: c,
        keyboardType: TextInputType.numberWithOptions(decimal: decimal),
        inputFormatters: [
          FilteringTextInputFormatter.allow(
            decimal ? RegExp(r'[0-9.]') : RegExp(r'[0-9]'),
          ),
        ],
        decoration: InputDecoration(labelText: label),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(_title),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (widget.action == 'extend') ...[
              _number(_days, 'Days to add'),
              _number(_months, 'Or months (overrides days)'),
            ],
            if (widget.action == 'usage') ...[
              DropdownButtonFormField<String>(
                initialValue: _bucket,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Bucket'),
                items: [
                  for (final b in _buckets)
                    DropdownMenuItem(value: b, child: Text(b)),
                ],
                onChanged:
                    (b) => setState(() {
                      _bucket = b ?? _bucket;
                      _used.text = '${_usedFor(widget.sub, _bucket)}';
                    }),
              ),
              const SizedBox(height: AppSpacing.sm),
              _number(_used, 'Used visits'),
            ],
            if (widget.action == 'refund')
              _number(
                _amount,
                'Amount (${currentCurrency()}) (empty = everything refundable)',
                decimal: true,
              ),
            TextField(
              controller: _reason,
              decoration: const InputDecoration(labelText: 'Reason (required)'),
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
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : () => Navigator.pop(context),
          child: const Text('Back'),
        ),
        FilledButton(
          onPressed: _saving ? null : _submit,
          child: Text(_saving ? 'Saving…' : 'Confirm'),
        ),
      ],
    );
  }
}

/// "Grant membership": complimentary, no payment, for one of the client's
/// cars that has no active membership yet.
class _GrantMembershipSheet extends StatefulWidget {
  const _GrantMembershipSheet({required this.vehicles});
  final List<Map<String, dynamic>> vehicles;

  @override
  State<_GrantMembershipSheet> createState() => _GrantMembershipSheetState();
}

class _GrantMembershipSheetState extends State<_GrantMembershipSheet> {
  List<Map<String, dynamic>>? _plans;
  Map<String, dynamic>? _vehicle;
  String _planId = '';
  String _interval = 'month';
  final _months = TextEditingController();
  final _reason = TextEditingController();
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.vehicles.length == 1) _vehicle = widget.vehicles.first;
    DioHelper.getWithMemory(
      url: ClientsApi.plans,
      query: {'limit': 100},
      onData: (d) {
        if (mounted && d is Map) setState(() => _plans = _maps(d['plans']));
      },
    ).then((res) {
      if (mounted && !DioHelper.isOk(res) && _plans == null) {
        setState(() {
          _plans = const [];
          _error =
              DioHelper.errorMessage(res) ??
              'The packages could not be loaded.';
        });
      }
    });
  }

  @override
  void dispose() {
    _months.dispose();
    _reason.dispose();
    super.dispose();
  }

  String _planKey(Map<String, dynamic> p) =>
      clientText(p, 'id').isNotEmpty
          ? clientText(p, 'id')
          : clientText(p, '_id');

  Map<String, dynamic>? get _plan {
    for (final p in _plans ?? const <Map<String, dynamic>>[]) {
      if (_planKey(p) == _planId) return p;
    }
    return null;
  }

  List<String> get _intervals {
    final list =
        _maps(_plan?['intervals'])
            .map((r) => clientText(r, 'interval'))
            .where((i) => i.isNotEmpty)
            .toList();
    return list.isEmpty ? const ['month', 'year'] : list;
  }

  Future<void> _submit() async {
    setState(() => _error = null);
    final vid = clientText(_vehicle, 'id');
    if (vid.isEmpty) {
      setState(() => _error = 'Pick a vehicle');
      return;
    }
    if (_planId.isEmpty) {
      setState(() => _error = 'Pick a package');
      return;
    }
    if (_reason.text.trim().isEmpty) {
      setState(() => _error = 'A reason is required');
      return;
    }
    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: ClientsApi.memberships,
      data: {
        'customer_vehicle_id': vid,
        'plan_id': _planId,
        'interval': _interval,
        if (_months.text.trim().isNotEmpty)
          'months': num.tryParse(_months.text.trim()),
        'reason': _reason.text.trim(),
      },
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.pop(context, true);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Could not grant membership';
    });
  }

  @override
  Widget build(BuildContext context) {
    final plans = _plans;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('Grant membership', style: AdminTypography.heading),
            const SizedBox(height: 4),
            Text(
              'Complimentary — no payment. The vehicle cannot already have an active membership.',
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
            const SizedBox(height: AppSpacing.md),
            if (widget.vehicles.isEmpty)
              Text('No vehicles found.', style: AdminTypography.body),
            for (final v in widget.vehicles)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: DispatchCard(
                  highlight: clientText(_vehicle, 'id') == clientText(v, 'id'),
                  onTap:
                      () => setState(() {
                        _vehicle = v;
                        _error = null;
                      }),
                  child: Text(
                    _vehicleLabel(v),
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
            if (_vehicle != null) ...[
              const SizedBox(height: AppSpacing.sm),
              if (plans == null)
                const Center(child: CircularProgressIndicator(strokeWidth: 2))
              else
                DropdownButtonFormField<String>(
                  initialValue: _planId.isEmpty ? null : _planId,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Package'),
                  hint: const Text('Select a package'),
                  items: [
                    for (final p in plans)
                      DropdownMenuItem(
                        value: _planKey(p),
                        child: Text(
                          '${clientText(p, 'name_en')}${p['active'] == false ? ' (off sale)' : ''}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                  ],
                  onChanged:
                      (id) => setState(() {
                        _planId = id ?? '';
                        final first = _intervals.first;
                        _interval = first;
                      }),
                ),
              const SizedBox(height: AppSpacing.sm),
              DropdownButtonFormField<String>(
                key: ValueKey('interval:$_planId'),
                initialValue:
                    _intervals.contains(_interval)
                        ? _interval
                        : _intervals.first,
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Interval'),
                items: [
                  for (final i in _intervals)
                    DropdownMenuItem(
                      value: i,
                      child: Text(i == 'year' ? 'Yearly' : 'Monthly'),
                    ),
                ],
                onChanged: (i) => setState(() => _interval = i ?? _interval),
              ),
              const SizedBox(height: AppSpacing.sm),
              TextField(
                controller: _months,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: const InputDecoration(
                  labelText: 'Months (empty = plan length)',
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              TextField(
                controller: _reason,
                decoration: const InputDecoration(
                  labelText: 'Reason (required)',
                  hintText: 'e.g. Launch goodwill',
                ),
              ),
            ],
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
              label: _saving ? 'Granting…' : 'Grant',
              loading: _saving,
              onPressed: _saving ? null : _submit,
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
    );
  }
}
