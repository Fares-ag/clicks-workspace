import 'package:flutter/material.dart';

import '../../core/components/dispatch_ui.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import 'money_ui.dart';
import 'payments_api.dart';
import 'refund_detail_sheet.dart';

const _filters = [
  ('requested', 'Awaiting approval', 0),
  ('processing', 'Awaiting SkipCash', 0),
  ('failed', 'Failed', 0),
  ('succeeded', 'Refunded', 0),
  ('rejected', 'Rejected', 0),
  ('', 'All', 0),
];

/// Refund cases. A Super Admin other than the requester approves or
/// rejects them (the server holds the same two-person rule).
class RefundsScreen extends StatefulWidget {
  const RefundsScreen({super.key});

  @override
  State<RefundsScreen> createState() => _RefundsScreenState();
}

class _RefundsScreenState extends State<RefundsScreen> {
  String _status = 'requested';
  final String _myId = myAdminId();
  late final PagedLoader _loader = PagedLoader(
    endpoint: PaymentsApi.refunds,
    listKey: 'refunds',
    query: {'status': _status},
  )..refresh();

  @override
  void dispose() {
    _loader.dispose();
    super.dispose();
  }

  Future<void> _open(String id) async {
    await showRefundDetail(context, id);
    if (mounted) _loader.refresh();
  }

  @override
  Widget build(BuildContext context) {
    return RefreshWhileOpen(
      onRefresh: _loader.refresh,
      child: PagedCardList(
        loader: _loader,
        emptyMessage: 'No refund cases here.',
        header: [
          PageIntro(
            iAmRefundApprover
                ? 'Approve or reject cases you did not request yourself. Card refunds stay "Awaiting SkipCash" '
                    'until SkipCash confirms; the credit note is issued then.'
                : 'Refund cases need a Super Admin other than the requester to approve them. '
                    'Request refunds from a paid job.',
          ),
          MoneyTabs(
            tabs: _filters,
            selected: _status,
            onSelected: (v) {
              if (v == _status) return;
              setState(() => _status = v);
              _loader.setQuery({'status': v});
            },
          ),
          const SizedBox(height: 10),
        ],
        cardBuilder:
            (context, row) => RefundCard(
              refund: row,
              myId: _myId,
              onTap: () => _open(textOf(row, '_id')),
            ),
      ),
    );
  }
}

class RefundCard extends StatelessWidget {
  const RefundCard({
    super.key,
    required this.refund,
    required this.myId,
    required this.onTap,
  });
  final Map<String, dynamic> refund;
  final String myId;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final r = refund;
    final st = refundStatus(textOf(r, 'status'));
    return DispatchCard(
      onTap: onTap,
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
                      jobLabel(r),
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (textOf(r, 'kind') == 'membership')
                      Text('Membership', style: AdminTypography.caption),
                  ],
                ),
              ),
              Text(
                formatMoney(r['amount']),
                style: AdminTypography.body.copyWith(
                  fontWeight: FontWeight.w700,
                  fontSize: 15,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          ToneBadge(st.$2, tone: st.$3),
          if (textOf(r, 'status') == 'failed' && textOf(r, 'error').isNotEmpty)
            InfoLine(
              Icons.error_outline,
              textOf(r, 'error'),
              color: AppColors.danger,
            ),
          InfoLine(Icons.notes_outlined, textOf(r, 'reason')),
          InfoLine(
            Icons.payments_outlined,
            '${textOf(r, 'source')} · ${textOf(r, 'method') == 'manual' ? 'manual (cash/portal)' : 'SkipCash'}',
          ),
          InfoLine(
            Icons.person_outline,
            'Requested: ${actorLabel(r['requested_by'], myId)} · ${QatarDate.formatShort(r['createdAt'])}',
          ),
        ],
      ),
    );
  }
}
