import 'package:flutter/material.dart';

import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'money_ui.dart';
import 'payments_api.dart';
import 'refund_detail_sheet.dart';

const _limit = 200;
const _pageSize = 20;

const _filters = [
  ('', 'All', 0),
  ('stale', 'Stale pending (>48h)', 0),
  ('outcome:duplicate_capture', 'Duplicate capture', 0),
  ('outcome:amount_mismatch', 'Amount mismatch', 0),
  ('status:pending', 'Pending', 0),
  ('status:paid', 'Paid', 0),
  ('status:failed', 'Failed', 0),
  ('status:partially_refunded', 'Partially refunded', 0),
  ('status:refunded', 'Refunded', 0),
];

const _statusTone = {
  'pending': Tone.pending,
  'paid': Tone.success,
  'failed': Tone.danger,
  'cancelled': Tone.muted,
  'partially_refunded': Tone.info,
  'refunded': Tone.info,
};

Map<String, dynamic> _queryFor(String filter) {
  if (filter == 'stale') return {'stale': '1'};
  final i = filter.indexOf(':');
  if (i > 0) return {filter.substring(0, i): filter.substring(i + 1)};
  return const {};
}

bool _isStale(Map<String, dynamic> a) {
  if (textOf(a, 'status') != 'pending') return false;
  final created = QatarDate.parse(a['createdAt']);
  return created != null &&
      DateTime.now().difference(created) > const Duration(hours: 48);
}

bool _isFlagged(Map<String, dynamic> a) =>
    textOf(a, 'outcome') == 'duplicate_capture' ||
    textOf(a, 'outcome') == 'amount_mismatch';

Widget _flagBadge(Map<String, dynamic> a) {
  final outcome = textOf(a, 'outcome');
  if (outcome == 'duplicate_capture') {
    return const ToneBadge('DUPLICATE CAPTURE', tone: Tone.danger);
  }
  if (outcome == 'amount_mismatch') {
    return const ToneBadge('AMOUNT MISMATCH', tone: Tone.warning);
  }
  if (_isStale(a)) return const ToneBadge('Stale >48h', tone: Tone.pending);
  if (outcome.isEmpty) return const SizedBox.shrink();
  return ToneBadge(
    outcome,
    tone: outcome == 'applied' ? Tone.success : Tone.muted,
  );
}

/// Every SkipCash payment link and capture. The server sends the latest
/// 200 for a filter; the phone shows them 20 at a time.
class PaymentLedgerScreen extends StatefulWidget {
  const PaymentLedgerScreen({super.key});

  @override
  State<PaymentLedgerScreen> createState() => _PaymentLedgerScreenState();
}

class _PaymentLedgerScreenState extends State<PaymentLedgerScreen> {
  String _filter = '';
  int _shown = _pageSize;
  late final PagedLoader _loader = PagedLoader(
    endpoint: PaymentsApi.attempts,
    listKey: 'attempts',
    limit: _limit,
    paged: false,
  )..refresh();

  // Counted once per answer, not on every build.
  List<Map<String, dynamic>>? _countedFor;
  int _flagged = 0;

  @override
  void dispose() {
    _loader.dispose();
    super.dispose();
  }

  int _flaggedCount() {
    if (!identical(_countedFor, _loader.items)) {
      _countedFor = _loader.items;
      _flagged = _loader.items.where(_isFlagged).length;
    }
    return _flagged;
  }

  Future<void> _openAttempt(Map<String, dynamic> attempt) async {
    final next = await showMoneySheet<String>(
      context,
      title: '${formatMoney(attempt['amount'])} · ${textOf(attempt, 'status')}',
      builder: (_) => _AttemptView(attempt: attempt),
    );
    if (!mounted || next == null) return;
    if (next == 'job') {
      openJob(context, jobIdOf(attempt));
    } else if (next == 'refund') {
      final jobId = jobIdOf(attempt);
      if (jobId == null) return;
      final opened = await requestRefund(
        context,
        jobId: jobId,
        attemptId: textOf(attempt, '_id'),
        label:
            'Duplicate capture ${formatMoney(attempt['amount'])} on ${jobLabel(attempt)}',
      );
      if (opened && mounted) {
        showToast(
          context,
          'Refund requested — awaiting approval by another Super Admin',
        );
        _loader.refresh();
      }
    } else if (next.startsWith('case:')) {
      await showRefundDetail(context, next.substring(5));
      if (mounted) _loader.refresh();
    }
  }

  @override
  Widget build(BuildContext context) {
    return RefreshWhileOpen(
      onRefresh: _loader.refresh,
      child: ListenableBuilder(
        listenable: _loader,
        builder: (context, _) {
          final count = _loader.items.length;
          final flagged = _flaggedCount();
          final note =
              count >= _limit
                  ? 'Showing the latest $_limit attempts. Narrow the filter to see older ones.'
                  : flagged > 0
                  ? '$flagged flagged capture(s) in this list.'
                  : '';
          return PagedCardList(
            loader: _loader,
            visibleCount: _shown,
            emptyMessage: 'No payment attempts here.',
            header: [
              const PageIntro(
                'Every SkipCash payment link and capture. Red cards need a person: a duplicate capture '
                'should be refunded, an amount mismatch reviewed. "Stale" links have been pending for '
                'more than 48 hours.',
              ),
              MoneyTabs(
                tabs: _filters,
                selected: _filter,
                onSelected: (v) {
                  if (v == _filter) return;
                  setState(() {
                    _filter = v;
                    _shown = _pageSize;
                  });
                  _loader.setQuery(_queryFor(v));
                },
              ),
              const SizedBox(height: 10),
            ],
            footer:
                count == 0
                    ? null
                    : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (_shown < count)
                          PrimaryButton(
                            label: 'Show more (${count - _shown} left)',
                            outlined: true,
                            onPressed:
                                () => setState(() => _shown += _pageSize),
                          ),
                        if (note.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: AppSpacing.sm),
                            child: Text(note, style: AdminTypography.caption),
                          ),
                      ],
                    ),
            cardBuilder:
                (context, a) =>
                    _AttemptCard(attempt: a, onTap: () => _openAttempt(a)),
          );
        },
      ),
    );
  }
}

class _AttemptCard extends StatelessWidget {
  const _AttemptCard({required this.attempt, required this.onTap});
  final Map<String, dynamic> attempt;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final a = attempt;
    final status = textOf(a, 'status');
    final mismatch = textOf(a, 'outcome') == 'amount_mismatch';
    final refunded = moneyNum(a['refunded_amount']) ?? 0;
    return DispatchCard(
      onTap: onTap,
      highlight: _isFlagged(a),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      jobLabel(a),
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '${textOf(a, 'kind')} · ${QatarDate.formatDateTime(a['createdAt'])}',
                      style: AdminTypography.caption,
                    ),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    formatMoney(a['amount'], currency: textOf(a, 'currency')),
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w700,
                      fontSize: 15,
                      color: mismatch ? AppColors.danger : null,
                    ),
                  ),
                  if (mismatch && a['expected_amount'] != null)
                    Text(
                      'expected ${formatMoney(a['expected_amount'])}',
                      style: AdminTypography.caption,
                    ),
                  if (refunded > 0)
                    Text(
                      'refunded ${formatMoney(refunded)}',
                      style: AdminTypography.caption,
                    ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              ToneBadge(
                status.isEmpty ? '—' : status,
                tone: _statusTone[status] ?? Tone.muted,
              ),
              _flagBadge(a),
            ],
          ),
          InfoLine(
            Icons.tag,
            'SkipCash id ${textOf(a, 'provider_payment_id')}',
          ),
          if (textOf(a, 'transaction_id').isNotEmpty)
            InfoLine(
              Icons.receipt_long_outlined,
              'tx ${textOf(a, 'transaction_id')}',
            ),
        ],
      ),
    );
  }
}

/// One attempt: banners, events (newest first) and what can be done.
/// Pops 'job', 'refund' (request one) or `case:ID` (open the case).
class _AttemptView extends StatelessWidget {
  const _AttemptView({required this.attempt});
  final Map<String, dynamic> attempt;

  @override
  Widget build(BuildContext context) {
    final a = attempt;
    final jobId = jobIdOf(a);
    final caseId = textOf(a, 'refund_case_id');
    final events =
        (a['events'] is List
                ? (a['events'] as List).whereType<Map>().toList()
                : <Map>[])
            .reversed
            .toList();
    final outcome = textOf(a, 'outcome');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Align(alignment: Alignment.centerLeft, child: _flagBadge(a)),
        const SizedBox(height: 6),
        Text(
          '${jobLabel(a)} · SkipCash id ${textOf(a, 'provider_payment_id')}',
          style: AdminTypography.caption,
        ),
        const SizedBox(height: AppSpacing.sm),
        if (outcome == 'duplicate_capture')
          ToneBanner(
            'This capture did not pay the job — the customer was charged twice. '
            '${caseId.isNotEmpty ? 'A refund case is open for it.' : 'Open a refund case for it.'}',
            tone: Tone.danger,
          ),
        if (outcome == 'amount_mismatch')
          ToneBanner(
            'Captured ${formatMoney(a['amount'])} but the job owed ${formatMoney(a['expected_amount'])} '
            'when it was applied. Review the job total.',
            tone: Tone.danger,
          ),
        Text(
          'Events',
          style: AdminTypography.body.copyWith(fontWeight: FontWeight.w700),
        ),
        if (events.isEmpty) Text('No events', style: AdminTypography.caption),
        for (final raw in events) _event(Map<String, dynamic>.from(raw)),
        const SizedBox(height: AppSpacing.md),
        CardActions(
          children: [
            if (jobId != null)
              SmallAction(
                label: 'Open job',
                icon: Icons.work_outline,
                onPressed: () => Navigator.of(context).pop('job'),
              ),
            if (caseId.isNotEmpty)
              SmallAction(
                label: 'Open refund case',
                onPressed: () => Navigator.of(context).pop('case:$caseId'),
              ),
            if (caseId.isEmpty &&
                jobId != null &&
                outcome == 'duplicate_capture')
              SmallAction(
                label: 'Request refund of this capture',
                primary: true,
                onPressed: () => Navigator.of(context).pop('refund'),
              ),
          ],
        ),
      ],
    );
  }

  Widget _event(Map<String, dynamic> e) {
    final amount = textOf(e, 'amount');
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 8),
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '${textOf(e, 'source')} · ${textOf(e, 'status')}${amount.isEmpty ? '' : ' · ${formatMoney(amount)}'}',
            style: AdminTypography.body.copyWith(
              fontWeight: FontWeight.w600,
              fontSize: 13,
            ),
          ),
          Text(
            '${QatarDate.formatDateTime(e['at'])}${textOf(e, 'note').isEmpty ? '' : ' · ${textOf(e, 'note')}'}',
            style: AdminTypography.caption,
          ),
        ],
      ),
    );
  }
}
