import 'package:flutter/material.dart';

import '../../core/components/admin_list_screen.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/filter_chip_bar.dart';
import '../../core/components/status_pill.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import 'grant_membership_screen.dart';
import 'membership_api.dart';
import 'membership_detail_screen.dart';

/// Live memberships on customer vehicles: grant complimentary cover, extend,
/// cancel, or open a refund for finance to approve.
/// Mirrors pages/Memberships/CustomerMemberships.jsx.
class CustomerMembershipsScreen extends StatefulWidget {
  const CustomerMembershipsScreen({super.key});

  @override
  State<CustomerMembershipsScreen> createState() =>
      _CustomerMembershipsScreenState();
}

class _CustomerMembershipsScreenState extends State<CustomerMembershipsScreen> {
  // A new key reloads the list after a grant.
  int _generation = 0;

  Future<void> _grant() async {
    final granted = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => const GrantMembershipScreen()),
    );
    if (granted == true && mounted) {
      showToast(context, 'Membership granted');
      setState(() => _generation++);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AdminListScreen(
      key: ValueKey(_generation),
      title: 'Customer Memberships',
      endpoint: MembershipApi.subscriptions,
      emptyMessage: 'No memberships',
      searchHint: 'Search plan, phone or plate',
      filterKey: 'status',
      initialFilter: 'active',
      filterOptions: const [
        FilterChipOption(label: 'Active', value: 'active'),
        FilterChipOption(label: 'Pending payment', value: 'pending_payment'),
        FilterChipOption(label: 'Expired', value: 'expired'),
        FilterChipOption(label: 'Cancelled', value: 'cancelled'),
        FilterChipOption(label: 'Paid duplicate', value: 'paid_duplicate'),
        FilterChipOption(label: 'All', value: ''),
      ],
      floatingAction: FloatingActionButton.extended(
        heroTag: 'grant-membership',
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        onPressed: _grant,
        icon: const Icon(Icons.card_giftcard),
        label: const Text('Grant membership'),
      ),
      cardBuilder:
          (context, item, reload) =>
              _MembershipCard(item: item, reload: reload),
    );
  }
}

class _MembershipCard extends StatelessWidget {
  const _MembershipCard({required this.item, required this.reload});
  final Map<String, dynamic> item;
  final VoidCallback reload;

  @override
  Widget build(BuildContext context) {
    final status = str(item['status']);
    final phone = str(mapOf(item['customer'])['phone']);
    final plan =
        str(item['planName']).isNotEmpty
            ? str(item['planName'])
            : (str(item['planCode']).isNotEmpty ? str(item['planCode']) : '—');
    final id = str(item['id'] ?? item['_id']);

    return DispatchCard(
      onTap: () async {
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => MembershipDetailScreen(membershipId: id),
          ),
        );
        reload();
      },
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
                      customerLabel(item),
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (phone.isNotEmpty)
                      Text(
                        phone,
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.muted,
                        ),
                      ),
                  ],
                ),
              ),
              StatusPill(
                label: membershipStatusLabel(status),
                status: membershipStatusTone(status),
              ),
            ],
          ),
          InfoLine(
            Icons.card_membership,
            '$plan · ${intervalLabel(item['interval'])}',
          ),
          InfoLine(Icons.directions_car_outlined, 'Plate ${plateLabel(item)}'),
          InfoLine(Icons.event, 'Ends ${QatarDate.formatDay(item['endDate'])}'),
          if (item['comp'] == true) const InfoLine(Icons.card_giftcard, 'comp'),
          if (item['cancel_at_period_end'] == true)
            const InfoLine(
              Icons.event_busy,
              'ends at period end',
              color: AppColors.warning,
            ),
        ],
      ),
    );
  }
}
