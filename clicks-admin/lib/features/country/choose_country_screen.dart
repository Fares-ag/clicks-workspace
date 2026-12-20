import 'package:flutter/material.dart';

import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/app_list.dart';
import '../../core/helper/assets_manager.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../main/admin_header.dart';
import '../main/logout.dart';
import 'country_session.dart';

/// "Which country?": for a login that works in several countries, after
/// sign-in (or when the chosen country was taken off it), and from More
/// ("Switch country", [switching]). Each country shows the person's role
/// there; the app then works in that country with that role.
class ChooseCountryScreen extends StatefulWidget {
  const ChooseCountryScreen({super.key, this.switching = false});

  /// Opened from inside the app: Back returns to it unchanged.
  final bool switching;

  @override
  State<ChooseCountryScreen> createState() => _ChooseCountryScreenState();
}

class _ChooseCountryScreenState extends State<ChooseCountryScreen> {
  String? _opening;

  @override
  void initState() {
    super.initState();
    if (!widget.switching) CountrySession.instance.leftApp();
    _refresh();
  }

  /// Reads the list again (a country may have been added or taken off).
  /// After sign-in, one country left means no question: straight in.
  Future<void> _refresh() async {
    await CountrySession.instance.refreshProfile();
    if (!mounted) return;
    if (!widget.switching && _opening == null && !StaffCountries.needsPick()) {
      setState(() => _opening = StaffCountries.current()?.code ?? '');
      await CountrySession.instance.enterApp();
      return;
    }
    setState(() {});
  }

  Future<void> _open(StaffCountry country) async {
    if (_opening != null) return;
    final now = StaffCountries.chosen();
    if (widget.switching && now?.code == country.code) {
      Navigator.of(context).maybePop();
      return;
    }
    setState(() => _opening = country.code);
    await CountrySession.instance.enterCountry(country.code);
  }

  String _subtitle(StaffCountry c) => [
    AdminRoles.displayName(c.role.isEmpty ? null : c.role),
    if (c.home) 'Home country',
    if (!c.active) 'Not open yet',
  ].join(' · ');

  @override
  Widget build(BuildContext context) {
    final countries = StaffCountries.list();
    final now = StaffCountries.chosen();

    return Scaffold(
      backgroundColor: AppColors.pageBackground,
      body: SafeArea(
        child: Column(
          children: [
            if (widget.switching)
              AdminNavBar(
                title: 'Country',
                backLabel: 'More',
                onBack: () => Navigator.of(context).maybePop(),
              ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.only(bottom: 28),
                children: [
                  Padding(
                    padding: EdgeInsets.fromLTRB(
                      20,
                      widget.switching ? 8 : 24,
                      20,
                      0,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (!widget.switching) ...[
                          Image.asset(
                            AssetsManager.brandLogo,
                            height: 30,
                            fit: BoxFit.contain,
                          ),
                          const SizedBox(height: 44),
                        ],
                        Text(
                          'Which country?',
                          style: AdminTypography.pageTitle.copyWith(
                            fontSize: 30,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          widget.switching
                              ? 'Pages, alerts and amounts follow the country you choose.'
                              : 'You work in more than one country. Choose where '
                                  'you work now; you can switch later from More.',
                          style: AdminTypography.body.copyWith(
                            color: AppColors.muted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SectionLabel('Your countries'),
                  if (countries.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 32),
                      child: Text(
                        'Loading your countries…',
                        style: AdminTypography.body.copyWith(
                          color: AppColors.greyText,
                        ),
                      ),
                    )
                  else
                    ListGroup(
                      children: [
                        for (final c in countries)
                          ListRow(
                            leading: IconSquare(
                              icon: Icons.public_rounded,
                              color:
                                  now?.code == c.code
                                      ? AppColors.primary
                                      : null,
                            ),
                            title: c.name,
                            subtitle: _subtitle(c),
                            value: c.currency.isEmpty ? null : c.currency,
                            trailing:
                                _opening == c.code
                                    ? const SizedBox(
                                      width: 18,
                                      height: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: AppColors.primary,
                                      ),
                                    )
                                    : now?.code == c.code
                                    ? const Icon(
                                      Icons.check_rounded,
                                      size: 22,
                                      color: AppColors.primary,
                                    )
                                    : null,
                            chevron: now?.code != c.code && _opening == null,
                            onTap: _opening == null ? () => _open(c) : null,
                          ),
                      ],
                    ),
                  if (!widget.switching) ...[
                    const SizedBox(height: 24),
                    ListGroup(
                      children: [
                        ListRow(
                          leading: const IconSquare(
                            icon: Icons.logout_rounded,
                            color: AppColors.primary,
                          ),
                          title: 'Logout',
                          danger: true,
                          chevron: false,
                          onTap:
                              _opening == null
                                  ? () => confirmLogout(context)
                                  : null,
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
