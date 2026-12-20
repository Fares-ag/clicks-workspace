import 'package:flutter/material.dart';

import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/app_list.dart';
import '../../core/helper/cache_helper.dart';
import '../../core/routing/routes.dart';
import '../../core/session/dispatch_session.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import 'admin_tab_bar.dart';
import 'logout.dart';
import 'main_frame.dart';

/// More: who is signed in, every page that is not a tab (in the website's
/// groups: Dispatch, Customers, Team, ...), and Logout.
class MoreScreen extends StatelessWidget {
  const MoreScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final user = CacheHelper.getUserProfileSync();
    // The role in the country the app works in.
    final role = AdminRoles.currentRole();
    final country = StaffCountries.current();
    final name =
        '${user?['firstName'] ?? ''} ${user?['lastName'] ?? ''}'.trim();
    final email = user?['email']?.toString() ?? '';
    final shown = name.isNotEmpty ? name : (email.isNotEmpty ? email : 'Admin');
    final sections = moreSectionsForRole(role);

    return ValueListenableBuilder<DispatchCounts>(
      valueListenable: DispatchSession.instance.counts,
      builder:
          (context, counts, _) => ListView(
            padding: const EdgeInsets.only(top: 4, bottom: 28),
            children: [
              ListGroup(
                children: [
                  Padding(
                    padding: const EdgeInsets.all(14),
                    child: Row(
                      children: [
                        InitialsCircle(
                          name: shown,
                          size: 52,
                          background: AppColors.primary,
                          foreground: Colors.white,
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                shown,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: AdminTypography.body.copyWith(
                                  fontSize: 17,
                                  height: 1.3,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              if (name.isNotEmpty && email.isNotEmpty)
                                Text(
                                  email,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: AdminTypography.body.copyWith(
                                    fontSize: 14,
                                    color: AppColors.greyText,
                                  ),
                                ),
                              Text(
                                StaffCountries.withCountry(
                                  AdminRoles.displayName(role),
                                ),
                                style: AdminTypography.body.copyWith(
                                  fontSize: 14,
                                  color: AppColors.greyText,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              // A login in several countries: where the app works now, and
              // the way to another one.
              if (StaffCountries.isMultiCountry) ...[
                const SectionLabel('Country'),
                ListGroup(
                  children: [
                    ListRow(
                      leading: const IconSquare(icon: Icons.public_rounded),
                      title: 'Switch country',
                      value: country?.name,
                      onTap:
                          () => Navigator.of(context).pushNamed(
                            Routes.chooseCountry,
                            arguments: const {'switching': true},
                          ),
                    ),
                  ],
                ),
              ],
              for (final s in sections) ...[
                SectionLabel(s.label ?? 'Pages'),
                ListGroup(
                  children: [
                    for (final item in s.items)
                      ListRow(
                        leading: IconSquare(svg: item.iconAsset),
                        title: item.label,
                        badge: counts.badgeFor(item.badge),
                        onTap: () => openMenuPage(item.path),
                      ),
                  ],
                ),
              ],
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
                    onTap: () => confirmLogout(context),
                  ),
                ],
              ),
            ],
          ),
    );
  }
}
