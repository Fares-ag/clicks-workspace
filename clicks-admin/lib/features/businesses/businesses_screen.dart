import 'package:flutter/material.dart';

import '../../core/components/admin_list_screen.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/filter_chip_bar.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../partners/partner_logic.dart';
import 'business_api.dart';

/// Business Management (website pages/BusinessManagement/Businesses.jsx).
class BusinessesScreen extends StatefulWidget {
  const BusinessesScreen({super.key});

  @override
  State<BusinessesScreen> createState() => _BusinessesScreenState();
}

class _BusinessesScreenState extends State<BusinessesScreen> {
  /// Bumped after a business is added, so the list reads again (it shows
  /// the remembered page at once and refreshes in place).
  int _generation = 0;

  Future<void> _add() async {
    await Navigator.of(context).pushNamed(BusinessApi.businessNewPath);
    if (mounted) setState(() => _generation++);
  }

  @override
  Widget build(BuildContext context) {
    return AdminListScreen(
      key: ValueKey(_generation),
      title: 'Business Management',
      endpoint: BusinessApi.businesses,
      emptyMessage: 'No businesses found',
      searchHint: 'Search businesses',
      filterKey: 'isActive',
      filterOptions: const [
        FilterChipOption(label: 'All', value: ''),
        FilterChipOption(label: 'Active', value: 'true'),
        FilterChipOption(label: 'Inactive', value: 'false'),
      ],
      headerActions: [
        PrimaryButton(
          label: 'Add',
          compact: true,
          icon: const Icon(Icons.add, size: 18, color: Colors.white),
          onPressed: _add,
        ),
      ],
      cardBuilder:
          (context, item, reload) =>
              BusinessCard(business: item, reload: reload),
    );
  }
}

class BusinessCard extends StatelessWidget {
  const BusinessCard({super.key, required this.business, required this.reload});
  final Map<String, dynamic> business;
  final VoidCallback reload;

  @override
  Widget build(BuildContext context) {
    String s(String k) => (business[k] ?? '').toString().trim();
    final id = s('_id');
    final active = business['isActive'] != false;
    final users = business['userCount'];
    return DispatchCard(
      onTap:
          id.isEmpty
              ? null
              : () async {
                await Navigator.of(
                  context,
                ).pushNamed(BusinessApi.businessPath(id));
                reload();
              },
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  s('name').isEmpty ? 'Business' : s('name'),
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
          InfoLine(Icons.phone_outlined, s('phone')),
          InfoLine(Icons.mail_outline, s('email')),
          InfoLine(Icons.percent, 'Cut: ${formatCut(business)}'),
          InfoLine(
            Icons.people_outline,
            'Users: ${users == null ? '—' : '$users'}',
          ),
          InfoLine(
            Icons.event_outlined,
            'Created ${QatarDate.formatDay(business['createdAt'])}',
          ),
        ],
      ),
    );
  }
}
