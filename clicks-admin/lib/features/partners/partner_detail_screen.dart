import 'package:dio/dio.dart' show Response;
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../businesses/business_api.dart';
import '../businesses/business_widgets.dart';
import 'partner_logic.dart';

/// Partner details (website pages/PartnerManagement/PartnerDetails.jsx):
/// period progress, cap & period terms, withdrawals and earnings.
class PartnerDetailScreen extends StatefulWidget {
  const PartnerDetailScreen({super.key, required this.partnerId});
  final String partnerId;

  @override
  State<PartnerDetailScreen> createState() => _PartnerDetailScreenState();
}

List<Map<String, dynamic>> _maps(dynamic list) =>
    list is List
        ? list
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList()
        : <Map<String, dynamic>>[];

class _PartnerDetailScreenState extends State<PartnerDetailScreen> {
  Map<String, dynamic>? _partner;
  List<Map<String, dynamic>> _earnings = const [];
  List<Map<String, dynamic>> _withdrawals = const [];
  bool _loading = true;
  String? _loadError;

  final _investment = TextEditingController();
  final _profit = TextEditingController();
  final _cap = TextEditingController();
  final _months = TextEditingController();
  final _period = TextEditingController();
  DateTime? _start;
  DateTime? _end;

  bool _edited = false;
  bool _filling = false;
  bool _savingTerms = false;
  bool _starting = false;
  String? _termsError;
  bool _termsSaved = false;
  String? _withdrawalBusy;

  String get _id => widget.partnerId;

  List<TextEditingController> get _termFields => [
    _investment,
    _profit,
    _cap,
    _months,
    _period,
  ];

  @override
  void initState() {
    super.initState();
    for (final c in _termFields) {
      c.addListener(_onTermTyped);
    }
    _load();
  }

  @override
  void dispose() {
    for (final c in _termFields) {
      c.dispose();
    }
    super.dispose();
  }

  void _onTermTyped() {
    if (_filling) return;
    _edited = true;
  }

  Future<void> _load() async {
    final results = await Future.wait([
      DioHelper.getWithMemory(
        url: BusinessApi.partner(_id),
        onData: _onPartner,
      ),
      DioHelper.getWithMemory(
        url: BusinessApi.partnerEarnings(_id),
        onData: (d) {
          if (!mounted || d is! Map) return;
          setState(() => _earnings = _maps(d['earnings']));
        },
      ),
      _loadWithdrawals(),
    ]);
    if (!mounted) return;
    final res = results.first;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(res) && _partner == null) {
        _loadError =
            res.statusCode == 404
                ? 'Partner not found'
                : (DioHelper.errorMessage(res) ??
                    'Could not load this partner');
      }
    });
  }

  Future<Response> _reloadPartner() => DioHelper.getWithMemory(
    url: BusinessApi.partner(_id),
    onData: _onPartner,
  );

  Future<Response> _loadWithdrawals() => DioHelper.getWithMemory(
    url: BusinessApi.partnerWithdrawals(_id),
    onData: (d) {
      if (!mounted || d is! Map) return;
      setState(() => _withdrawals = _maps(d['withdrawals']));
    },
  );

  void _onPartner(dynamic d) {
    if (!mounted || d is! Map || d['partner'] is! Map) return;
    final p = Map<String, dynamic>.from(d['partner'] as Map);
    setState(() {
      _partner = p;
      _loadError = null;
      if (!_edited) _fillTerms(p);
    });
  }

  void _fillTerms(Map<String, dynamic> p) {
    _filling = true;
    _investment.text = numText(p['investmentAmount']);
    _profit.text = numText(p['profitPerPeriod']);
    _cap.text = numText(p['currentPeriodCap'] ?? p['periodCap']);
    _months.text = numText(p['periodMonths'] ?? 2);
    _period.text = numText(p['currentPeriod'] ?? 1);
    _start = QatarDate.parse(p['periodStartedAt']);
    _end = QatarDate.parse(p['periodEndsAt']);
    _filling = false;
  }

  bool get _datesLocked =>
      _partner?['periodStartedAt'] != null && _partner?['periodEndsAt'] != null;

  // --- Terms -------------------------------------------------------------

  void _recalcEnd() {
    if (_datesLocked || _start == null) return;
    final m = int.tryParse(_months.text.trim());
    if (m == null || m < 1) return;
    setState(() => _end = periodEnd(_start!, m));
  }

  Future<void> _pickDate({required bool start}) async {
    final current = (start ? _start : _end) ?? DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: current,
      firstDate: DateTime(2020),
      lastDate: DateTime(2100),
    );
    if (picked == null || !mounted) return;
    setState(() {
      _edited = true;
      _termsSaved = false;
      _termsError = null;
      if (start) {
        _start = picked;
      } else {
        _end = picked;
      }
    });
    if (start) _recalcEnd();
  }

  void _applyFormulaCap() {
    final inv = double.tryParse(_investment.text.trim());
    final profit = double.tryParse(_profit.text.trim());
    if (inv == null || profit == null) return;
    final period =
        int.tryParse(_period.text.trim()) ??
        int.tryParse('${_partner?['currentPeriod'] ?? ''}') ??
        1;
    _cap.text = numText(
      formulaCap(investment: inv, profitPerPeriod: profit, period: period),
    );
    setState(() => _termsSaved = false);
  }

  Future<void> _saveTerms() async {
    setState(() {
      _termsError = null;
      _termsSaved = false;
    });
    final inv = double.tryParse(_investment.text.trim());
    final profit = double.tryParse(_profit.text.trim());
    final cap = double.tryParse(_cap.text.trim());
    final months = double.tryParse(_months.text.trim());
    final period = double.tryParse(_period.text.trim());
    final nums = [inv, profit, cap, months, period];
    if (nums.any((n) => n == null || n < 0)) {
      setState(
        () => _termsError = 'All amounts must be valid non-negative numbers',
      );
      return;
    }
    if (months! < 1 || months != months.roundToDouble()) {
      setState(() => _termsError = 'Period length must be a whole number >= 1');
      return;
    }
    if (period! < 1 || period != period.roundToDouble()) {
      setState(
        () => _termsError = 'Current period # must be a whole number >= 1',
      );
      return;
    }
    final body = <String, dynamic>{
      'investmentAmount': inv,
      'profitPerPeriod': profit,
      'currentPeriodCap': cap,
      'periodMonths': months.toInt(),
      'currentPeriod': period.toInt(),
    };
    if (!_datesLocked) {
      final s = _start;
      final e = _end;
      if (s != null) {
        body['periodStartedAt'] = QatarDate.toServer(
          DateTime(s.year, s.month, s.day),
        );
      }
      if (e != null) {
        body['periodEndsAt'] = QatarDate.toServer(
          DateTime(e.year, e.month, e.day, 23, 59, 59),
        );
      }
      body['recalculatePeriodEnd'] = false;
    }
    setState(() => _savingTerms = true);
    final res = await DioHelper.patchData(
      url: BusinessApi.partner(_id),
      data: body,
    );
    if (!mounted) return;
    setState(() {
      _savingTerms = false;
      if (DioHelper.isOk(res)) {
        _termsSaved = true;
        _edited = false;
      } else {
        _termsError = DioHelper.errorMessage(res) ?? 'Failed to save terms';
      }
    });
    if (DioHelper.isOk(res)) {
      final data = res.data;
      if (data is Map && data['partner'] is Map) {
        _onPartner(data);
      } else {
        _reloadPartner();
      }
    }
  }

  // --- Next period -------------------------------------------------------

  Future<void> _startNext() async {
    final p = _partner;
    if (p == null) return;
    final started = await openFormSheet<bool>(
      context,
      _NextPeriodSheet(partnerId: _id, partner: p),
    );
    if (started == true && mounted) {
      setState(() => _starting = true);
      showToast(context, 'Next period started');
      _edited = false;
      await _reloadPartner();
      if (mounted) setState(() => _starting = false);
    }
  }

  // --- Withdrawals -------------------------------------------------------

  Future<void> _setWithdrawal(String withdrawalId, String status) async {
    String? note;
    if (status == 'approved') {
      final ok = await confirmAction(
        context,
        title: 'Approve this withdrawal?',
        confirm: 'Approve',
      );
      if (!ok) return;
    } else {
      final typed = await askText(
        context,
        title: status == 'paid' ? 'Mark paid' : 'Reject',
        label:
            status == 'paid'
                ? 'Optional admin note (cash settlement)'
                : 'Optional rejection note',
        confirm: status == 'paid' ? 'Mark paid' : 'Reject',
        required: false,
      );
      if (typed == null) return;
      note = typed;
    }
    if (!mounted) return;
    setState(() => _withdrawalBusy = withdrawalId);
    final res = await DioHelper.patchData(
      url: BusinessApi.partnerWithdrawal(_id, withdrawalId),
      data: {
        'status': status,
        if (note != null && note.isNotEmpty) 'adminNote': note,
      },
    );
    if (!mounted) return;
    setState(() => _withdrawalBusy = null);
    if (reportResult(
      context,
      res,
      success:
          status == 'approved'
              ? 'Withdrawal approved'
              : status == 'paid'
              ? 'Withdrawal marked paid'
              : 'Withdrawal rejected',
      failure: 'Failed to update withdrawal',
    )) {
      _loadWithdrawals();
      _reloadPartner();
    }
  }

  // --- Build -------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final p = _partner;
    if (p == null) {
      if (_loading) {
        return const Center(child: CircularProgressIndicator(strokeWidth: 2));
      }
      return AdminEmptyState(
        message: _loadError ?? 'Partner not found',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(label: 'Try again', onPressed: _load),
      );
    }
    final header = _headerSections(p);
    final earnings = _earnings;
    final count = header.length + (earnings.isEmpty ? 1 : earnings.length);
    return RefreshIndicator(
      onRefresh: _load,
      color: AppColors.primary,
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 48),
        itemCount: count,
        itemBuilder: (context, i) {
          if (i < header.length) return header[i];
          if (earnings.isEmpty) {
            return AdminCard(
              child: Text(
                'No attributed jobs yet',
                style: AdminTypography.body.copyWith(color: AppColors.muted),
              ),
            );
          }
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: _EarningCard(earning: earnings[i - header.length]),
          );
        },
      ),
    );
  }

  List<Widget> _headerSections(Map<String, dynamic> p) {
    final status = '${p['status'] ?? ''}';
    final canStartNext = status == 'capped' || status == 'frozen';
    final pct = capPercent(p['accruedTotal'], p['periodCap']);
    final subtitle = [
      'Period #${p['currentPeriod'] ?? ''}',
      status,
      '${p['daysLeft'] ?? 0} days left',
      if (p['periodEndsAt'] != null)
        'ends ${QatarDate.formatDay(p['periodEndsAt'])}',
    ].join(' · ');
    final name = '${p['name'] ?? ''}';

    return [
      AdminDetailHeader(
        showBack: false,
        title: name.isEmpty ? 'Partner' : name,
        subtitle: subtitle,
        trailing: StatusPill(
          label: capitalize(status),
          status: partnerPillStatus(status),
        ),
      ),
      if (canStartNext)
        CardActions(
          children: [
            SmallAction(
              label: 'Start next period',
              icon: Icons.restart_alt,
              primary: true,
              loading: _starting,
              onPressed: _startNext,
            ),
          ],
        ),
      const SizedBox(height: AppSpacing.md),
      StatGrid(
        tiles: [
          StatTile(label: 'Investment', value: money(p['investmentAmount'])),
          StatTile(label: 'Accrued', value: money(p['accruedTotal'])),
          StatTile(label: 'Period cap', value: money(p['periodCap'])),
          StatTile(label: 'Remaining', value: money(p['remainingToCap'])),
        ],
      ),
      const SizedBox(height: AppSpacing.md),
      ClipRRect(
        borderRadius: BorderRadius.circular(6),
        child: LinearProgressIndicator(
          value: pct / 100,
          minHeight: 10,
          color: AppColors.primary,
          backgroundColor: AppColors.border,
        ),
      ),
      const SizedBox(height: 4),
      Text(
        '${pct.toStringAsFixed(0)}% of period cap',
        style: AdminTypography.caption.copyWith(color: AppColors.muted),
      ),
      SectionTitle(
        'Cap & period terms (admin)',
        subtitle:
            'Each partner can have different cap and period length.'
            '${_datesLocked ? ' Period start and end dates are fixed once set — use Start next period to begin a new period with new dates.' : ' Changing start or length updates the end date preview; you can override the end date before saving.'}',
      ),
      _termsCard(p),
      const SectionTitle(
        'Withdrawals',
        subtitle:
            'Partner requests only — cash settlement is handled outside the platform.',
      ),
      if (_withdrawals.isEmpty)
        AdminCard(
          child: Text(
            'No withdrawal requests yet',
            style: AdminTypography.body.copyWith(color: AppColors.muted),
          ),
        )
      else
        for (final w in _withdrawals)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: _WithdrawalCard(
              withdrawal: w,
              busy: _withdrawalBusy == '${w['_id']}',
              onAction: (status) => _setWithdrawal('${w['_id']}', status),
            ),
          ),
      const SectionTitle('Earnings'),
    ];
  }

  Widget _termsCard(Map<String, dynamic> p) {
    final fmt = DateFormat('d MMM y');
    Widget dateField(String label, DateTime? value, {required bool start}) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: AdminTypography.label),
            const SizedBox(height: 6),
            if (_datesLocked)
              Text(
                QatarDate.formatDay(
                  start ? p['periodStartedAt'] : p['periodEndsAt'],
                ),
                style: AdminTypography.body.copyWith(color: AppColors.muted),
              )
            else
              InkWell(
                onTap: () => _pickDate(start: start),
                child: InputDecorator(
                  decoration: const InputDecoration(
                    suffixIcon: Icon(Icons.calendar_today, size: 18),
                  ),
                  child: Text(
                    value == null ? 'Pick a date' : fmt.format(value),
                    style: AdminTypography.body.copyWith(
                      color: value == null ? AppColors.muted : null,
                    ),
                  ),
                ),
              ),
          ],
        ),
      );
    }

    void typed(String _) {
      if (_termsSaved || _termsError != null) {
        setState(() {
          _termsSaved = false;
          _termsError = null;
        });
      }
    }

    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          LabeledInput(
            label: 'Investment (${currentCurrency()})',
            controller: _investment,
            keyboardType: decimalKeyboard,
            onChanged: typed,
          ),
          LabeledInput(
            label: 'Profit per period (${currentCurrency()})',
            controller: _profit,
            keyboardType: decimalKeyboard,
            onChanged: typed,
          ),
          LabeledInput(
            label: 'Current period cap (${currentCurrency()})',
            controller: _cap,
            keyboardType: decimalKeyboard,
            onChanged: typed,
          ),
          LabeledInput(
            label: 'Period length (months)',
            controller: _months,
            keyboardType: TextInputType.number,
            onChanged: (v) {
              typed(v);
              _recalcEnd();
            },
          ),
          LabeledInput(
            label: 'Current period #',
            controller: _period,
            keyboardType: TextInputType.number,
            onChanged: typed,
          ),
          dateField('Period start', _start, start: true),
          dateField('Period end', _end, start: false),
          if (_termsError != null) MessageLine(_termsError!),
          if (_termsSaved)
            const MessageLine('Terms saved — period & cap updated', ok: true),
          Row(
            children: [
              Expanded(
                child: PrimaryButton(
                  label: 'Use formula cap',
                  outlined: true,
                  onPressed: _applyFormulaCap,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: PrimaryButton(
                  label: 'Save terms',
                  loading: _savingTerms,
                  onPressed: _savingTerms ? null : _saveTerms,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _WithdrawalCard extends StatelessWidget {
  const _WithdrawalCard({
    required this.withdrawal,
    required this.busy,
    required this.onAction,
  });

  final Map<String, dynamic> withdrawal;
  final bool busy;
  final void Function(String status) onAction;

  @override
  Widget build(BuildContext context) {
    final w = withdrawal;
    final status = '${w['status'] ?? ''}';
    final notes = [
      w['partnerNote'],
      w['adminNote'],
    ].map((n) => '${n ?? ''}'.trim()).where((n) => n.isNotEmpty).join(' · ');
    return DispatchCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '${withdrawalTypeLabel(w['type']?.toString())} · '
                  '${money(w['totalAmount'])}',
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              StatusPill(label: capitalize(status), status: status),
            ],
          ),
          InfoLine(
            Icons.event_outlined,
            QatarDate.formatDateTime(w['createdAt']),
          ),
          InfoLine(
            Icons.savings_outlined,
            'Investment: ${money(w['investmentAmount'])} · '
            'Earnings: ${money(w['earningsAmount'])}',
          ),
          InfoLine(Icons.timelapse, 'Period #${w['period'] ?? ''}'),
          InfoLine(Icons.notes, notes.isEmpty ? 'Notes: —' : 'Notes: $notes'),
          if (status == 'pending')
            CardActions(
              children: [
                SmallAction(
                  label: 'Approve',
                  primary: true,
                  loading: busy,
                  onPressed: () => onAction('approved'),
                ),
                SmallAction(
                  label: 'Reject',
                  onPressed: busy ? null : () => onAction('rejected'),
                ),
                SmallAction(
                  label: 'Mark paid',
                  onPressed: busy ? null : () => onAction('paid'),
                ),
              ],
            )
          else if (status == 'approved')
            CardActions(
              children: [
                SmallAction(
                  label: 'Mark paid',
                  primary: true,
                  loading: busy,
                  onPressed: () => onAction('paid'),
                ),
                SmallAction(
                  label: 'Reject',
                  onPressed: busy ? null : () => onAction('rejected'),
                ),
              ],
            ),
        ],
      ),
    );
  }
}

class _EarningCard extends StatelessWidget {
  const _EarningCard({required this.earning});
  final Map<String, dynamic> earning;

  @override
  Widget build(BuildContext context) {
    final job = earning['job'] is Map ? earning['job'] as Map : const {};
    String j(String k) {
      final v = '${job[k] ?? ''}'.trim();
      return v.isEmpty ? '—' : v;
    }

    return DispatchCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  j('clientName'),
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Text(
                money(earning['amount']),
                style: AdminTypography.body.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          InfoLine(Icons.build_outlined, j('jobType')),
          InfoLine(
            Icons.event_outlined,
            '${QatarDate.formatDateTime(earning['createdAt'])} · '
            'Period #${earning['period'] ?? ''}',
          ),
        ],
      ),
    );
  }
}

/// "Start next period": new cap (ladder suggested) and period length.
class _NextPeriodSheet extends StatefulWidget {
  const _NextPeriodSheet({required this.partnerId, required this.partner});
  final String partnerId;
  final Map<String, dynamic> partner;

  @override
  State<_NextPeriodSheet> createState() => _NextPeriodSheetState();
}

class _NextPeriodSheetState extends State<_NextPeriodSheet> {
  late final double _suggested =
      numOf(widget.partner['periodCap']) +
      numOf(widget.partner['profitPerPeriod']);
  late final _cap = TextEditingController(text: numText(_suggested));
  late final _months = TextEditingController(
    text: numText(widget.partner['periodMonths'] ?? 2),
  );
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _cap.dispose();
    _months.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    setState(() => _error = null);
    final cap = double.tryParse(_cap.text.trim());
    if (cap == null || cap < 0) {
      setState(() => _error = 'Enter a valid non-negative cap');
      return;
    }
    final months = int.tryParse(_months.text.trim());
    if (months == null || months < 1) {
      setState(() => _error = 'Period length must be a whole number >= 1');
      return;
    }
    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: BusinessApi.partnerNextPeriod(widget.partnerId),
      data: {'currentPeriodCap': cap, 'periodMonths': months},
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Failed to start next period';
    });
  }

  @override
  Widget build(BuildContext context) {
    return SheetFrame(
      title: 'Start next period',
      subtitle:
          'Set the new period cap (${currentCurrency()}). '
          'Suggested ladder: ${amount(_suggested)}',
      saveLabel: 'Start next period',
      saving: _saving,
      error: _error,
      onSave: _start,
      children: [
        LabeledInput(
          label: 'New period cap (${currentCurrency()})',
          controller: _cap,
          keyboardType: decimalKeyboard,
        ),
        LabeledInput(
          label: 'Period length in months for the next period',
          controller: _months,
          keyboardType: TextInputType.number,
        ),
      ],
    );
  }
}
