import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/routing/app_motion.dart';
import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/api/end_points.dart';
import 'package:clicks_user/core/config/market.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/features/market/market_switch.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/services/session_resume.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/services/fcm_notification_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/my_cars/my_cars_screen.dart';
import 'package:clicks_user/features/payment_cards/payment_cards_screen.dart';
import 'package:clicks_user/features/settings/ui/cubit/settings_cubit.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/components/app_button.dart';
import '../../../../core/components/clicks_app_header.dart';
import '../../../../core/components/clicks_card.dart';
import '../../../../core/helper/assets_manager.dart';
import '../../../../core/helper/extensions.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/theme/colors_manager.dart';
import '../../../../features/settings/ui/view/contact_us_screen.dart';
import '../../../../features/settings/ui/view/privacy_policy_screen.dart';
import '../../../../features/settings/ui/view/terms_conditions_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import '../../../../core/theme/text_styles.dart';
import 'change_password_screen.dart';
import 'edit_profile_screen.dart';
import 'faqs_screen.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: ColorsManager.canvas,
      appBar: ClicksAppHeader(title: 'settings.settings'.tr()),
      body: BlocConsumer<SettingsCubit, SettingsState>(
        listener: (context, state) async {
          if (state is SuccessDeleteAccountSettingsState) {
            AppSnackBars.successSnackBar('settings.account_deleted'.tr());
            try {
              context.read<SosCubit>().socketService.disconnect();
            } catch (_) {}
            // Same as logout: drop this phone's push token after the
            // account is gone, so the next sign-in does not inherit it.
            try {
              await FCMNotificationService.instance
                  .deleteToken()
                  .timeout(const Duration(seconds: 3));
            } catch (_) {}
            if (context.mounted) context.offAllNamed(Routes.splash);
          } else if (state is ErrorDeleteAccountSettingsState) {
            // Was a silent ErrorSettingsState: the customer believed the
            // account was gone (scenario 5).
            showDeleteBlockedDialog(context, message: state.message, code: state.code);
          }
        },
        builder: (context, state) {
          if (state is LoadingSettingsState) {
            return Center(
              child: CircularProgressIndicator(color: ColorsManager.mainColor),
            );
          }
          return SafeArea(
            child: SingleChildScrollView(
              child: Column(
                children: [
                  SizedBox(height: 20.h),

                  /// Profile Section
                  ProfileCard(
                    name: profileDisplayName(
                      context.read<SettingsCubit>().profile?.firstName,
                      context.read<SettingsCubit>().profile?.lastName,
                    ),
                    phone:
                        context.read<SettingsCubit>().profile?.phoneNumber ?? '',
                  ),

                  SizedBox(height: 12.h),

                  /// Vehicle Information
                  SectionTitle(title: 'settings.vehicle_information'.tr()),
                  BlocBuilder<MembershipCubit, MembershipState>(
                    builder: (context, membership) {
                      return SettingsGroup(
                        children: [
                          SettingsTile(
                            icon: Icons.directions_car_outlined,
                            title: 'settings.my_cars'.tr(),
                            onTap: () {
                              context.pushSmooth(MyCarsScreen());
                            },
                          ),
                          if (membership.enabled)
                            SettingsTile(
                              icon: Icons.workspace_premium_outlined,
                              title: 'settings.membership'.tr(),
                              subtitle: switch (membership.activeList.length) {
                                0 => 'membership.status_none'.tr(),
                                1 => 'membership.status_active'.tr(namedArgs: {
                                    'plan': membership.active!.localizedName(
                                      Localizations.localeOf(context)
                                              .languageCode ==
                                          'ar',
                                    ),
                                  }),
                                final count => 'membership.status_count'
                                    .tr(namedArgs: {'count': '$count'}),
                              },
                              onTap: () =>
                                  context.toNamed(Routes.membershipHub),
                            ),
                        ],
                      );
                    },
                  ),

                  /// General
                  SectionTitle(title: 'settings.general'.tr()),
                  SettingsGroup(
                    children: [
                      SettingsTile(
                        onTap: () {
                          context.toNamed(Routes.changeLanguage);
                        },
                        icon: Icons.translate_outlined,
                        title: 'settings.language'.tr(),
                      ),
                      // Only once the server says customers can keep a card.
                      if (PublicConfig.savedCards)
                        SettingsTile(
                          key: const Key('settings_payment_cards'),
                          icon: Icons.credit_card_outlined,
                          title: 'cards.title'.tr(),
                          onTap: () =>
                              context.pushSmooth(const PaymentCardsScreen()),
                        ),
                    ],
                  ),

                  /// Help & Support
                  SectionTitle(title: 'settings.help_support'.tr()),
                  SettingsGroup(
                    children: [
                      SettingsTile(
                        icon: Icons.chat_bubble_outline,
                        title: 'settings.contact_us'.tr(),
                        onTap: () {
                          context.pushSmooth(ContactUsScreen());
                        },
                      ),
                      SettingsTile(
                        icon: Icons.assignment_outlined,
                        title: 'settings.my_requests'.tr(),
                        onTap: () => context.toNamed(Routes.myRequests),
                      ),
                      SettingsTile(
                        icon: Icons.help_outline,
                        title: 'settings.faqs'.tr(),
                        onTap: () {
                          context.pushSmooth(FaqScreen());
                        },
                      ),
                      // Which country the app is in. Only shown when more
                      // than one is open. It follows where the phone is and
                      // cannot be chosen: a tap looks again and, in another
                      // open country, asks to switch.
                      if (PublicConfig.hasSeveralMarkets)
                        ValueListenableBuilder<Market>(
                          valueListenable: PublicConfig.marketListenable,
                          builder: (context, market, _) => SettingsTile(
                            key: const ValueKey('settings_country'),
                            icon: Icons.public,
                            title: 'market.country'.tr(),
                            subtitle: market.name(arabic: appIsArabic),
                            onTap: () => checkMarketFromSettings(context),
                          ),
                        ),
                    ],
                  ),

                  /// Legal
                  SectionTitle(title: 'settings.legal'.tr()),
                  SettingsGroup(
                    children: [
                      SettingsTile(
                        icon: Icons.privacy_tip_outlined,
                        title: 'settings.privacy_policy'.tr(),
                        onTap: () {
                          context.pushSmooth(PrivacyPolicyScreen());
                        },
                      ),
                      SettingsTile(
                        icon: Icons.description_outlined,
                        title: 'settings.terms_conditions'.tr(),
                        onTap: () {
                          context.pushSmooth(TermsAndConditionsScreen());
                        },
                      ),
                    ],
                  ),

                  SizedBox(height: 24.h),

                  /// Logout Button
                  Padding(
                    padding: EdgeInsets.symmetric(horizontal: 16.w),
                    child: AppButton(
                      onPressed: () {
                        showLogoutBottomSheet(
                          context,
                          onConfirm: () async {
                            try {
                              await DioHelper.postData(
                                url: EndPoints.logout,
                                data: {},
                                auth: true,
                              );
                            } catch (_) {}
                            if (context.mounted) {
                              try {
                                context
                                    .read<SosCubit>()
                                    .socketService
                                    .disconnect();
                                context.read<SosCubit>().reset();
                                context.read<SettingsCubit>().clearProfile();
                                context.read<MembershipCubit>().reset();
                              } catch (_) {}
                            }
                            await CacheHelper.clear();
                            // Invalidate this device's FCM token AFTER the
                            // session is gone, so the refreshed token can no
                            // longer be posted back onto the account we are
                            // leaving. Without this the next account signing
                            // in here inherits this account's pushes.
                            // Guarded and bounded, like every other sign-out
                            // path: when Firebase is not initialised (push
                            // not set up on this build) merely reaching the
                            // push service throws, and an uncaught error here
                            // left the customer on Settings with the session
                            // already gone.
                            try {
                              await FCMNotificationService.instance
                                  .deleteToken()
                                  .timeout(const Duration(seconds: 3));
                            } catch (_) {}

                            if (context.mounted) {
                              AppSnackBars.successSnackBar(
                                  'settings.signed_out'.tr());
                              context.offAllNamed(Routes.login);
                            }
                          },
                        );
                      },
                      label: 'settings.logout'.tr(),
                      bgColor: ColorsManager.mainColor,
                      textColor: Colors.white,
                      margin: 0,
                      width: double.infinity,
                      height: 48.h,
                      radius: 10.r,
                    ),
                  ),

                  // The stores require account deletion to be easy to find:
                  // one tap from Settings, not inside the profile menu only.
                  SizedBox(height: 8.h),
                  TextButton(
                    onPressed: () => startDeleteAccount(context),
                    child: Text(
                      'settings.delete_account'.tr(),
                      style: TextStyle(
                        color: Colors.red.shade700,
                        fontSize: 14.sp,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),

                  SizedBox(height: 16.h),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

/// First and last name without the "null null" a missing profile used to
/// print; empty when neither is known yet.
String profileDisplayName(String? first, String? last) => [first, last]
    .map((p) => (p ?? '').trim())
    .where((p) => p.isNotEmpty)
    .join(' ');

class ProfileCard extends StatelessWidget {
  final String name;
  final String phone;

  const ProfileCard({
    super.key,
    required this.name,
    required this.phone,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: EdgeInsets.symmetric(horizontal: 16.w),
      padding: EdgeInsets.all(12.w),
      decoration: BoxDecoration(
        color: ColorsManager.card,
        borderRadius: BorderRadius.circular(12.r),
        border: Border.all(color: ColorsManager.cardBorder),
      ),
      child: Row(
        children: [
          CircleAvatar(
            radius: 28.r,
            backgroundImage: AssetImage(AssetsManager.homeProfileImage),
          ),
          SizedBox(width: 12.w),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  name.trim().isEmpty ? '—' : name.trim(),
                  style: TextStyles.font16RegularBlack
                      .copyWith(fontWeight: FontWeight.w700),
                ),
                SizedBox(height: 4.h),
                Text(ltrText(phone), style: TextStyles.font12RegularGrey),
              ],
            ),
          ),
          InkWell(
            onTap: () => showProfileDialog(context),
            borderRadius: BorderRadius.circular(10.r),
            child: const ClicksIconWell(icon: Icons.manage_accounts_outlined),
          ),
        ],
      ),
    );
  }
}

class SectionTitle extends StatelessWidget {
  final String title;
  const SectionTitle({super.key, required this.title});

  @override
  Widget build(BuildContext context) {
    return Container(
      alignment: AlignmentDirectional.centerStart,
      padding: EdgeInsets.fromLTRB(16.w, 16.h, 16.w, 6.h),
      child: Text(
        title,
        style: TextStyles.font16RegularBlack.copyWith(
          fontWeight: FontWeight.w700,
          fontSize: 15.sp,
        ),
      ),
    );
  }
}

class SettingsGroup extends StatelessWidget {
  final List<Widget> children;
  const SettingsGroup({super.key, required this.children});

  @override
  Widget build(BuildContext context) {
    if (children.isEmpty) return const SizedBox.shrink();

    return Padding(
      padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 4.h),
      child: Container(
        decoration: BoxDecoration(
          color: ColorsManager.card,
          borderRadius: BorderRadius.circular(12.r),
          border: Border.all(color: ColorsManager.cardBorder),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          children: [
            for (var i = 0; i < children.length; i++) ...[
              if (i > 0)
                Divider(
                  height: 1,
                  thickness: 1,
                  color: ColorsManager.divider,
                  indent: 48.w,
                ),
              children[i],
            ],
          ],
        ),
      ),
    );
  }
}

class SettingsTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String? subtitle;

  final void Function()? onTap;
  const SettingsTile({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 12.w, vertical: 4.h),
          child: ListTile(
            contentPadding: EdgeInsets.zero,
            leading: ClicksIconWell(icon: icon),
            title: Text(
              title,
              style: TextStyles.font14RegularGrey.copyWith(
                color: ColorsManager.blackColor,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: subtitle == null
                ? null
                : Text(
                    subtitle!,
                    style: TextStyles.font14RegularGrey.copyWith(fontSize: 12.sp),
                  ),
            trailing: Icon(
              Icons.arrow_forward,
              size: 22.sp,
              color: ColorsManager.listTileArrowForward,
            ),
          ),
        ),
      ),
    );
  }
}

void showProfileDialog(BuildContext context) {
  // Capture profile data from the outer context before entering the dialog
  final cubit = context.read<SettingsCubit>();
  final fullName = '${cubit.profile?.firstName ?? ''} ${cubit.profile?.lastName ?? ''}'.trim();
  final email = cubit.profile?.email ?? '';

  showDialog(
    context: context,
    builder: (BuildContext ctx) {
      return Dialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              /// Name & Email
              Text(
                fullName.isNotEmpty ? fullName : '—',
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 4),
              Text(
                email.isNotEmpty ? email : '—',
                style: TextStyle(color: Colors.grey[600]),
              ),

              const SizedBox(height: 16),

              /// Edit Profile
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.person_outline),
                title: Text('settings.edit_profile'.tr()),
                onTap: () {
                  Navigator.pop(ctx);
                  context.pushSmooth(EditProfileScreen());
                },
              ),

              /// Change Password
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.lock_outline),
                title: Text('settings.change_password'.tr()),
                onTap: () {
                  Navigator.pop(ctx);
                  context.pushSmooth(ChangePasswordScreen());
                },
              ),

              const Divider(),

              /// Delete Account
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.delete_outline, color: Colors.red),
                title: Text(
                  'settings.delete_account'.tr(),
                  style: const TextStyle(color: Colors.red),
                ),
                onTap: () {
                  Navigator.pop(ctx);
                  startDeleteAccount(context);
                },
              ),
            ],
          ),
        ),
      );
    },
  );
}

Future<bool?> showLogoutBottomSheet(
  BuildContext context, {
  VoidCallback? onConfirm,
}) {
  return showModalBottomSheet<bool>(
    sheetAnimationStyle: AppMotion.sheet,
    context: context,
    useSafeArea: true,
    isScrollControlled: false,
    backgroundColor: Colors.white,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
    ),
    builder: (ctx) {
      final theme = Theme.of(ctx);
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Drag handle
            Container(
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: Colors.grey.shade300,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            const SizedBox(height: 16),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text(
                'settings.logout'.tr(),
                style: theme.textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            const SizedBox(height: 16),
            const Divider(height: 1),
            const SizedBox(height: 16),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text('settings.logout_confirm'.tr()),
            ),
            const SizedBox(height: 50),
            SizedBox(
              width: double.infinity,
              height: 48,
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF982B2B), // deep red
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                onPressed: () {
                  Navigator.of(ctx).pop(true);
                  onConfirm?.call();
                },
                child: Text('settings.confirm_logout'.tr()),
              ),
            ),
            const SizedBox(height: 50),
          ],
        ),
      );
    },
  );
}

class DeleteAccountResult {
  final String?
  reason; // 'no_longer_needed' | 'switching' | 'privacy' | 'other'
  final String? note; // text area content when 'other' or any extra notes
  DeleteAccountResult({this.reason, this.note});
}

/// Pay-now from a refused deletion: resume the session, which opens the
/// unpaid job's payment screen (scenario 5).
Future<void> openPayNow(BuildContext context) async {
  try {
    final session = await SessionService.getCustomerSession();
    if (!context.mounted) return;
    // An unpaid job is opened over this screen, the way its Home card opens
    // it. Routed the default way it only goes to Home (already underneath),
    // so "Pay now" did nothing.
    final overHome = SessionResume.resolve(session).overHome;
    await SessionResume.go(context, session, replace: !overHome);
  } catch (_) {
    AppSnackBars.errorSnackBar('errors.generic'.tr());
  }
}

/// Explains why the account cannot be deleted yet, with Pay now when the
/// blocker is an unpaid job.
Future<void> showDeleteBlockedDialog(
  BuildContext context, {
  required String message,
  String? code,
}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text('errors.delete_blocked_title'.tr()),
      content: Text(message),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx),
          child: Text('common.close'.tr()),
        ),
        if (code == 'UNPAID_JOB_HOLD')
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: ColorsManager.mainColor),
            onPressed: () {
              Navigator.pop(ctx);
              openPayNow(context);
            },
            child: Text('errors.pay_now'.tr()),
          ),
      ],
    ),
  );
}

/// Delete-account entry point: check blockers first, then ask for a reason
/// (with the membership-forfeit warning when one is active).
Future<void> startDeleteAccount(BuildContext context) async {
  final cubit = context.read<SettingsCubit>();
  final check = await cubit.checkDeletion();
  if (!context.mounted) return;
  final blockers = check?['blockers'];
  if (blockers is List && blockers.isNotEmpty && blockers.first is Map) {
    final first = Map<String, dynamic>.from(blockers.first as Map);
    final code = first['code']?.toString();
    await showDeleteBlockedDialog(
      context,
      message: errorMessageForCode(code),
      code: code,
    );
    return;
  }
  await showDeleteAccountSheet(
    context,
    membershipWarning: check?['active_membership'] == true,
    onConfirm: (result) =>
        cubit.deleteAccount(reason: result.reason, note: result.note),
  );
}

Future<DeleteAccountResult?> showDeleteAccountSheet(
  BuildContext context, {
  void Function(DeleteAccountResult result)? onConfirm,
  bool membershipWarning = false,
}) {
  String? selected; // one of keys below
  final noteCtrl = TextEditingController();
  return showModalBottomSheet<DeleteAccountResult>(
    sheetAnimationStyle: AppMotion.sheet,
    context: context,
    useSafeArea: true,
    isScrollControlled: true,
    backgroundColor: Colors.white,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
    ),
    builder: (sheetCtx) => StatefulBuilder(builder: (ctx, setSheetState) {
      Widget reasonTile(String key, String label) {
        final checked = selected == key;
        return InkWell(
          onTap: () {
            setSheetState(() => selected = checked ? null : key);
          },
          borderRadius: BorderRadius.circular(8),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              children: [
                Checkbox(
                  value: checked,
                  onChanged: (_) {
                    setSheetState(() => selected = checked ? null : key);
                  },
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
                const SizedBox(width: 6),
                Expanded(child: Text(label)),
              ],
            ),
          ),
        );
      }

      final bottomInset = MediaQuery.of(ctx).viewInsets.bottom;

      return Padding(
        padding: EdgeInsets.fromLTRB(16, 8, 16, 16 + bottomInset),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // dragHandle(),
            // const SizedBox(height: 12),
            InkWell(
              onTap: () {
                Navigator.pop(ctx);
              },
              child: Align(
                alignment: AlignmentDirectional.centerEnd,
                child: CircleAvatar(
                  backgroundColor: Colors.grey.shade100,
                  child: Icon(Icons.close, color: Colors.grey),
                ),
              ),
            ),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text(
                'settings.delete_my_account'.tr(),
                style: Theme.of(
                  ctx,
                ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w600),
              ),
            ),
            const SizedBox(height: 8),
            const Divider(height: 1),
            const SizedBox(height: 12),
            if (membershipWarning) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF4E6),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  'settings.delete_membership_warning'.tr(),
                  style: const TextStyle(color: Color(0xFF93370D)),
                ),
              ),
              const SizedBox(height: 12),
            ],
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text('settings.provide_reason'.tr()),
            ),
            const SizedBox(height: 4),

            // Reasons (single-select checkboxes to match screenshot)
            reasonTile('no_longer_needed', 'settings.no_longer_needed'.tr()),
            reasonTile('switching', 'settings.switching_service'.tr()),
            reasonTile('privacy', 'settings.privacy_concerns'.tr()),
            reasonTile('other', 'settings.other'.tr()),

            const SizedBox(height: 8),

            // Text area (enabled always; you can gate by selected == 'other')
            TextField(
              controller: noteCtrl,
              maxLines: 3,
              decoration: InputDecoration(
                hintText: 'settings.enter_reason'.tr(),
                filled: true,
                fillColor: Colors.grey.shade50,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
                enabledBorder: OutlineInputBorder(
                  borderSide: BorderSide(color: Colors.grey.shade300),
                  borderRadius: BorderRadius.circular(12),
                ),
                contentPadding: const EdgeInsets.all(12),
              ),
            ),

            const SizedBox(height: 16),

            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: Colors.black87,
                      side: BorderSide(color: Colors.grey.shade300),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                      minimumSize: const Size.fromHeight(48),
                    ),
                    onPressed: () => Navigator.of(ctx).pop(null),
                    child: Text('common.cancel'.tr()),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: ColorsManager.mainColor,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                      minimumSize: const Size.fromHeight(48),
                    ),
                    onPressed: () {
                      final result = DeleteAccountResult(
                        reason: selected ?? 'not_specified',
                        note: noteCtrl.text,
                      );
                      Navigator.of(ctx).pop(result);
                      onConfirm?.call(result);
                    },
                    child: Text('common.submit'.tr()),
                  ),
                ),
              ],
            ),
          ],
        ),
      );
    }),
  );
}
