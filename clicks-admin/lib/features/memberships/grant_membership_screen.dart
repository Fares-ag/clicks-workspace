import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/forms/form_fields.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'membership_api.dart';

/// Grant a complimentary membership to a customer's vehicle.
/// Mirrors pages/Memberships/GrantMembershipModal.jsx. Pops `true` when granted.
class GrantMembershipScreen extends StatefulWidget {
  const GrantMembershipScreen({super.key});

  @override
  State<GrantMembershipScreen> createState() => _GrantMembershipScreenState();
}

class _GrantMembershipScreenState extends State<GrantMembershipScreen> {
  final _months = TextEditingController();
  final _reason = TextEditingController();
  Timer? _debounce;
  int _searchSeq = 0;

  String _term = '';
  bool _searching = false;
  List<Map<String, dynamic>> _vehicles = const [];
  Map<String, dynamic>? _vehicle;

  List<Map<String, dynamic>> _plans = MembershipApi.rememberedPlans();
  String _planId = '';
  String _interval = 'month';
  String? _error;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    DioHelper.getWithMemory(
      url: MembershipApi.plans,
      query: MembershipApi.plansQuery,
      onData: (data) {
        if (mounted) setState(() => _plans = MembershipApi.plansFrom(data));
      },
    );
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _months.dispose();
    _reason.dispose();
    super.dispose();
  }

  void _onSearch(String value) {
    setState(() {
      _term = value;
      _vehicle = null;
    });
    _debounce?.cancel();
    if (value.trim().length < 2) {
      setState(() {
        _vehicles = const [];
        _searching = false;
      });
      return;
    }
    _debounce = Timer(
      const Duration(milliseconds: 350),
      () => _search(value.trim()),
    );
  }

  Future<void> _search(String term) async {
    final seq = ++_searchSeq;
    setState(() => _searching = true);
    final res = await DioHelper.getData(
      url: MembershipApi.customerVehicles,
      query: {'limit': 20, 'search': term},
    );
    if (!mounted || seq != _searchSeq) return;
    final list =
        DioHelper.isOk(res) && res.data is Map
            ? listOfMaps((res.data as Map)['vehicles'])
            : const <Map<String, dynamic>>[];
    setState(() {
      _searching = false;
      _vehicles = list;
      if (!DioHelper.isOk(res)) _error = DioHelper.errorMessage(res);
      if (_vehicle == null && list.length == 1) _vehicle = list.first;
    });
  }

  Map<String, dynamic>? get _selectedPlan {
    for (final p in _plans) {
      if (str(p['id']) == _planId || str(p['_id']) == _planId) return p;
    }
    return null;
  }

  List<String> get _intervals {
    final list =
        listOfMaps(
          _selectedPlan?['intervals'],
        ).map((r) => str(r['interval'])).where((s) => s.isNotEmpty).toList();
    return list.isEmpty ? const ['month', 'year'] : list;
  }

  void _pickPlan(String? id) {
    setState(() {
      _planId = id ?? '';
      final first = listOfMaps(_selectedPlan?['intervals']).firstOrNull;
      if (first != null && str(first['interval']).isNotEmpty) {
        _interval = str(first['interval']);
      }
    });
  }

  Future<void> _submit() async {
    setState(() => _error = null);
    final vehicleId = str(_vehicle?['id']);
    if (vehicleId.isEmpty) return setState(() => _error = 'Pick a vehicle');
    if (_planId.isEmpty) return setState(() => _error = 'Pick a package');
    final reason = _reason.text.trim();
    if (reason.isEmpty) return setState(() => _error = 'A reason is required');
    final months = _months.text.trim();
    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: MembershipApi.subscriptions,
      data: {
        'customer_vehicle_id': vehicleId,
        'plan_id': _planId,
        'interval':
            _intervals.contains(_interval) ? _interval : _intervals.first,
        if (months.isNotEmpty) 'months': num.tryParse(months),
        'reason': reason,
      },
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Could not grant membership';
    });
  }

  @override
  Widget build(BuildContext context) {
    final vehicle = _vehicle;
    final showNone =
        !_searching && _vehicles.isEmpty && _term.trim().length >= 2;
    final interval =
        _intervals.contains(_interval) ? _interval : _intervals.first;

    return LeaveFormGuard(
      child: Scaffold(
        backgroundColor: AppColors.pageBackground,
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 48),
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            children: [
              const AdminDetailHeader(
                title: 'Grant membership',
                subtitle:
                    'Complimentary — no payment. The vehicle cannot already have an active membership.',
              ),
              const SizedBox(height: AppSpacing.md),
              AdminCard(
                margin: const EdgeInsets.only(bottom: AppSpacing.md),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    AdminLabeledField(
                      label: 'Find vehicle (phone or plate)',
                      child: TextField(
                        onChanged: _onSearch,
                        textInputAction: TextInputAction.search,
                        decoration: const InputDecoration(
                          hintText: 'e.g. 50011111 or ABC123',
                          prefixIcon: Icon(Icons.search),
                        ),
                      ),
                    ),
                    if (_searching)
                      Text(
                        'Searching…',
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.muted,
                        ),
                      ),
                    if (showNone)
                      Text(
                        'No vehicles found.',
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.muted,
                        ),
                      ),
                    for (final v in _vehicles)
                      Padding(
                        padding: const EdgeInsets.only(top: 8),
                        child: DispatchCard(
                          highlight: str(vehicle?['id']) == str(v['id']),
                          onTap:
                              () => setState(() {
                                _vehicle = v;
                                _error = null;
                              }),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      vehicleLabel(v),
                                      style: AdminTypography.body.copyWith(
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    if (mapOf(v['customer']).isNotEmpty)
                                      Text(
                                        '${str(mapOf(v['customer'])['name'])} · ${str(mapOf(v['customer'])['phone'])}',
                                        style: AdminTypography.caption.copyWith(
                                          color: AppColors.muted,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              if (str(vehicle?['id']) == str(v['id']))
                                const Icon(
                                  Icons.check_circle,
                                  color: AppColors.primary,
                                ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              if (vehicle != null)
                AdminCard(
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      AdminDropdown<String>(
                        label: 'Package',
                        value: _planId.isEmpty ? null : _planId,
                        items:
                            _plans
                                .map((p) => str(p['id'] ?? p['_id']))
                                .toList(),
                        itemLabel: (id) {
                          final p = _plans.firstWhere(
                            (p) => str(p['id'] ?? p['_id']) == id,
                            orElse: () => const {},
                          );
                          return '${str(p['name_en'])}${p['active'] == false ? ' (off sale)' : ''}';
                        },
                        onChanged: _pickPlan,
                      ),
                      if (_plans.isEmpty)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 14),
                          child: Text(
                            'No packages yet. Create one on Membership Packages first.',
                            style: AdminTypography.caption.copyWith(
                              color: AppColors.muted,
                            ),
                          ),
                        ),
                      AdminDropdown<String>(
                        label: 'Interval',
                        value: interval,
                        items: _intervals,
                        itemLabel: intervalLabel,
                        onChanged:
                            (v) => setState(() => _interval = v ?? _interval),
                      ),
                      AdminLabeledField(
                        label: 'Months (empty = plan length)',
                        child: TextField(
                          controller: _months,
                          keyboardType: TextInputType.number,
                        ),
                      ),
                      AdminLabeledField(
                        label: 'Reason (required)',
                        child: TextField(
                          controller: _reason,
                          textCapitalization: TextCapitalization.sentences,
                          decoration: const InputDecoration(
                            hintText: 'e.g. Launch goodwill',
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                  child: Text(
                    _error!,
                    style: AdminTypography.body.copyWith(
                      color: AppColors.danger,
                    ),
                  ),
                ),
              AdminFormActions(
                onCancel: () => Navigator.of(context).maybePop(),
                onSave: _submit,
                saveLabel: 'Grant',
                loading: _saving,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
