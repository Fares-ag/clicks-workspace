import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_list_screen.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/filter_chip_bar.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../businesses/business_api.dart';
import '../businesses/business_widgets.dart';
import 'partner_logic.dart';

/// Partner Management (website pages/PartnerManagement/Partners.jsx).
class PartnersScreen extends StatefulWidget {
  const PartnersScreen({super.key});

  @override
  State<PartnersScreen> createState() => _PartnersScreenState();
}

class _PartnersScreenState extends State<PartnersScreen> {
  int _generation = 0;

  Future<void> _add() async {
    final created = await openFormSheet<bool>(context, const AddPartnerSheet());
    if (created == true && mounted) {
      showToast(context, 'Partner created');
      setState(() => _generation++);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
          child: Text(
            'Acquisition partners · Google source · period caps in ${currentCurrency()}',
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
        ),
        Expanded(
          child: AdminListScreen(
            key: ValueKey(_generation),
            title: 'Partner Management',
            endpoint: BusinessApi.partners,
            emptyMessage: 'No partners found',
            searchHint: 'Search name, email, phone',
            filterKey: 'status',
            filterOptions: const [
              FilterChipOption(label: 'All', value: ''),
              FilterChipOption(label: 'Active', value: 'active'),
              FilterChipOption(label: 'Capped', value: 'capped'),
              FilterChipOption(label: 'Frozen', value: 'frozen'),
              FilterChipOption(label: 'Inactive', value: 'inactive'),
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
                    PartnerCard(partner: item, reload: reload),
          ),
        ),
      ],
    );
  }
}

class PartnerCard extends StatelessWidget {
  const PartnerCard({super.key, required this.partner, required this.reload});
  final Map<String, dynamic> partner;
  final VoidCallback reload;

  @override
  Widget build(BuildContext context) {
    String s(String k) => (partner[k] ?? '').toString().trim();
    final id = s('_id');
    final status = s('status');
    final contact =
        s('email').isNotEmpty
            ? s('email')
            : (s('phone').isNotEmpty ? s('phone') : '—');
    return DispatchCard(
      onTap:
          id.isEmpty
              ? null
              : () async {
                await Navigator.of(
                  context,
                ).pushNamed(BusinessApi.partnerPath(id));
                reload();
              },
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
                label: capitalize(status),
                status: partnerPillStatus(status),
              ),
            ],
          ),
          InfoLine(Icons.alternate_email, contact),
          InfoLine(
            Icons.savings_outlined,
            'Investment: ${money(partner['investmentAmount'])}',
          ),
          InfoLine(
            Icons.timelapse,
            'Period #${s('currentPeriod')} · '
            '${partner['daysLeft'] ?? '—'} days left',
          ),
          InfoLine(
            Icons.trending_up,
            'Accrued / Cap: ${money(partner['accruedTotal'])} / '
            '${amount(partner['periodCap'])}',
          ),
        ],
      ),
    );
  }
}

/// "Add partner" (website Partners.jsx modal). Pops `true` when created.
class AddPartnerSheet extends StatefulWidget {
  const AddPartnerSheet({super.key});

  @override
  State<AddPartnerSheet> createState() => _AddPartnerSheetState();
}

class _AddPartnerSheetState extends State<AddPartnerSheet> {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _investment = TextEditingController(text: '10000');
  final _profit = TextEditingController(text: '4000');
  final _cap = TextEditingController(text: '14000');
  final _months = TextEditingController(text: '2');
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [
      _name,
      _phone,
      _email,
      _password,
      _investment,
      _profit,
      _cap,
      _months,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  /// As on the website: the cap follows investment + profit while either
  /// changes; it can still be typed over.
  void _syncCap(String _) {
    final inv = double.tryParse(_investment.text.trim());
    final profit = double.tryParse(_profit.text.trim());
    if (inv != null && profit != null) _cap.text = numText(inv + profit);
  }

  Future<void> _create() async {
    setState(() => _error = null);
    if (_name.text.trim().isEmpty) {
      setState(() => _error = 'Enter the name');
      return;
    }
    if (_password.text.length < 6) {
      setState(() => _error = 'App password must be at least 6 characters');
      return;
    }
    final inv = double.tryParse(_investment.text.trim());
    final profit = double.tryParse(_profit.text.trim());
    final cap = double.tryParse(_cap.text.trim());
    final months = int.tryParse(_months.text.trim());
    if (inv == null ||
        profit == null ||
        cap == null ||
        inv < 0 ||
        profit < 0 ||
        cap < 0) {
      setState(() => _error = 'Amounts must be numbers of 0 or more');
      return;
    }
    if (months == null || months < 1) {
      setState(
        () => _error = 'Period length must be a whole number of 1 or more',
      );
      return;
    }
    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: BusinessApi.partners,
      data: {
        'name': _name.text.trim(),
        'phone': _phone.text.trim(),
        'email': _email.text.trim(),
        'password': _password.text,
        'investmentAmount': inv,
        'profitPerPeriod': profit,
        'currentPeriodCap': cap,
        'periodMonths': months,
      },
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Failed to create partner';
    });
  }

  @override
  Widget build(BuildContext context) {
    return SheetFrame(
      title: 'Add partner',
      subtitle:
          'Creates Google sub-source with this exact name for job attribution.',
      saveLabel: 'Create',
      saving: _saving,
      error: _error,
      onSave: _create,
      children: [
        LabeledInput(
          label: 'Name (sub-source)',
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
          label: 'App password',
          required: true,
          controller: _password,
          obscure: true,
        ),
        LabeledInput(
          label: 'Investment (${currentCurrency()})',
          controller: _investment,
          keyboardType: decimalKeyboard,
          onChanged: _syncCap,
        ),
        LabeledInput(
          label: 'Profit per period (${currentCurrency()})',
          controller: _profit,
          keyboardType: decimalKeyboard,
          onChanged: _syncCap,
        ),
        LabeledInput(
          label: 'Period cap (${currentCurrency()})',
          controller: _cap,
          keyboardType: decimalKeyboard,
        ),
        LabeledInput(
          label: 'Period length (months)',
          controller: _months,
          keyboardType: TextInputType.number,
        ),
      ],
    );
  }
}
