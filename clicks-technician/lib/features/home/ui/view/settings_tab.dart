import 'dart:async';

import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/extensions.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/package_sales/data/package_sale.dart';
import 'package:clicks_technician/features/package_sales/data/package_sales_api.dart';
import 'package:clicks_technician/features/package_sales/logic/package_sale_events.dart';
import 'package:clicks_technician/features/package_sales/ui/find_customer_screen.dart';
import 'package:clicks_technician/features/package_sales/ui/my_sales_screen.dart';
import 'package:clicks_technician/features/settings/ui/view/contact_us_screen.dart';
import 'package:clicks_technician/features/settings/ui/view/language_screen.dart';
import 'package:clicks_technician/features/settings/ui/view/profile_edit_screen.dart';
import 'package:clicks_technician/features/settings/ui/view/vehicle_details_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Figma Settings: avatar, profile edit, vehicle, language, contact, delete.
class SettingsTab extends StatefulWidget {
  const SettingsTab({super.key, this.visible = false});

  /// [MainShell] only mounts this after the tab is opened, and keeps it alive.
  /// Profile/vehicle fetches wait until it is actually shown.
  final bool visible;

  @override
  State<SettingsTab> createState() => _SettingsTabState();
}

class _SettingsTabState extends State<SettingsTab> {
  bool _loading = true;
  bool _started = false;
  String? _error;
  Map<String, dynamic>? _profile;
  Map<String, dynamic>? _vehicle;
  String? _vehicleError;

  /// Package selling: shown only when the server says this technician may sell.
  SalesCount _sales = const SalesCount();
  StreamSubscription<String>? _saleEvents;

  @override
  void initState() {
    super.initState();
    _saleEvents = PackageSaleEvents.updates.listen((_) => _loadSales());
    if (widget.visible) _load();
  }

  @override
  void dispose() {
    _saleEvents?.cancel();
    super.dispose();
  }

  Future<void> _loadSales() async {
    final res = await PackageSalesApi.summary();
    if (!mounted || !res.ok) return;
    setState(() => _sales = res.value!);
  }

  Future<void> _openSales(Route<void> route) async {
    await Navigator.of(context).push(route);
    if (mounted) _loadSales();
  }

  @override
  void didUpdateWidget(covariant SettingsTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.visible && !_started) _load();
  }

  Future<void> _load() async {
    _started = true;
    unawaited(_loadSales());
    setState(() {
      _loading = true;
      _error = null;
      _vehicleError = null;
    });

    try {
      final profileRes = await DioHelper.getData(url: EndPoints.profile);
      if (profileRes.statusCode == 200 && profileRes.data is Map) {
        _profile = Map<String, dynamic>.from(profileRes.data as Map);
      } else {
        _error =
            DioHelper.errorMessage(profileRes) ?? t('Failed to load profile');
      }
    } catch (_) {
      _error = t('Failed to load profile');
    }

    try {
      final vehicleRes = await DioHelper.getData(url: EndPoints.vehicle);
      if (vehicleRes.statusCode == 200) {
        final v = vehicleRes.data['vehicle'];
        _vehicle = v is Map ? Map<String, dynamic>.from(v) : null;
      } else if (vehicleRes.statusCode == 404) {
        _vehicle = null;
        _vehicleError = t('No vehicle assigned');
      } else {
        _vehicleError =
            DioHelper.errorMessage(vehicleRes) ?? t('Failed to load vehicle');
      }
    } catch (_) {
      _vehicleError = t('Failed to load vehicle');
    }

    if (mounted) setState(() => _loading = false);
  }

  Future<void> _openProfileEdit() async {
    if (_profile == null) return;
    final updated = await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(
        builder: (_) => ProfileEditScreen(profile: _profile!),
      ),
    );
    if (updated == true && mounted) await _load();
  }

  void _openVehicleDetails() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => VehicleDetailsScreen(
          vehicle: _vehicle,
          error: _vehicleError,
        ),
      ),
    );
  }

  Future<void> _confirmLogout() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(t('Logout')),
        content: Text(t('Are you sure you want to logout?')),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(t('Cancel')),
          ),
          _DialogButton(
            label: t('Logout'),
            onPressed: () => Navigator.of(ctx).pop(true),
          ),
        ],
      ),
    );
    if (ok == true && mounted) await _logout();
  }

  Future<void> _logout() async {
    await context.read<HomeCubit>().logout();
    if (mounted) context.offAllNamed(Routes.login);
  }

  Future<void> _confirmDeleteAccount() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(t('Delete Account')),
        content: Text(
          t('This will deactivate your account. This action cannot be undone.'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(t('Cancel')),
          ),
          _DialogButton(
            label: t('Delete'),
            onPressed: () => Navigator.of(ctx).pop(true),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;

    try {
      final res = await DioHelper.postData(
        url: EndPoints.deleteAccount,
        data: {},
      );
      if (res.statusCode == 200) {
        AppSnackBars.successSnackBar(t('Account deactivated'));
        if (mounted) await _logout();
      } else {
        AppSnackBars.errorSnackBar(
          DioHelper.errorMessage(res) ?? t('Failed to delete account'),
        );
      }
    } catch (_) {
      AppSnackBars.errorSnackBar(t('Failed to delete account'));
    }
  }

  @override
  Widget build(BuildContext context) {
    final name = _profile == null
        ? ''
        : '${_profile!['firstName'] ?? ''} ${_profile!['lastName'] ?? ''}'
            .trim();
    final phone = _profile?['phone']?.toString() ?? '';
    final email = _profile?['email']?.toString() ?? '';
    final photo = _profile?['profilePicture']?.toString();

    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: AppBar(
        automaticallyImplyLeading: false,
        backgroundColor: SanadColors.ground,
        titleSpacing: SanadSizes.page.w,
        toolbarHeight: 64.h,
        title: Text(
          t('Settings'),
          style: _text(23, SanadColors.ink, weight: FontWeight.w700),
        ),
      ),
      body: _loading
          ? const Center(
              child: CircularProgressIndicator(color: SanadColors.red),
            )
          : RefreshIndicator(
              color: SanadColors.red,
              onRefresh: _load,
              child: ListView(
                padding: EdgeInsets.fromLTRB(16.w, 4.h, 16.w, 24.h),
                children: [
                  if (_error != null) ...[
                    Text(_error!, style: _text(14, SanadColors.muted)),
                    TextButton(
                      onPressed: _load,
                      child: Text(t('Retry')),
                    ),
                    SizedBox(height: 12.h),
                  ],
                  SanadCard(
                    onTap: _profile == null ? null : _openProfileEdit,
                    padding: EdgeInsets.all(14.w),
                    child: Row(
                      children: [
                        Container(
                          width: 64.r,
                          height: 64.r,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: Colors.white,
                            border: Border.all(
                              color: SanadColors.redLine,
                              width: 2,
                            ),
                          ),
                          child: ClipOval(
                            child: photo != null && photo.isNotEmpty
                                ? Image.network(
                                    photo,
                                    fit: BoxFit.cover,
                                    errorBuilder: (_, __, ___) =>
                                        const _AvatarIcon(),
                                  )
                                : const _AvatarIcon(),
                          ),
                        ),
                        SizedBox(width: 14.w),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                name.isEmpty ? t('Technician') : name,
                                style: _text(15, SanadColors.ink,
                                    weight: FontWeight.w700),
                              ),
                              if (phone.isNotEmpty) ...[
                                SizedBox(height: 2.h),
                                Text(ltrText(phone),
                                    style: _text(12, SanadColors.muted)),
                              ],
                              if (email.isNotEmpty) ...[
                                SizedBox(height: 2.h),
                                Text(
                                  ltrText(email),
                                  style: _text(12, SanadColors.muted),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ],
                              SizedBox(height: 2.h),
                              Text(
                                t('Edit profile'),
                                style: _text(12, SanadColors.red,
                                        weight: FontWeight.w600)
                                    .copyWith(
                                  decoration: TextDecoration.underline,
                                  decorationColor: SanadColors.red,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Icon(Icons.chevron_right,
                            size: 20.r, color: SanadColors.faint),
                      ],
                    ),
                  ),
                  if (_sales.enabled)
                    _Section(
                      label: t('Packages'),
                      rows: [
                        _SettingsRow(
                          icon: Icons.workspace_premium_outlined,
                          label: t('Sell a package'),
                          badge: t('NEW'),
                          onTap: () => _openSales(FindCustomerScreen.route()),
                        ),
                        _SettingsRow(
                          icon: Icons.receipt_long_outlined,
                          label: t('My package sales'),
                          subtitle: _sales.waitingFinance > 0
                              ? t('{n} this month · {m} waiting for finance', {
                                  'n': _sales.monthCount,
                                  'm': _sales.waitingFinance,
                                })
                              : t('{n} this month', {'n': _sales.monthCount}),
                          onTap: () => _openSales(MySalesScreen.route()),
                        ),
                      ],
                    ),
                  _Section(
                    label: t('Vehicle Information'),
                    rows: [
                      _SettingsRow(
                        icon: Icons.directions_car_outlined,
                        label: t('Viewing Vehicle Details'),
                        onTap: _openVehicleDetails,
                      ),
                    ],
                  ),
                  _Section(
                    label: t('General'),
                    rows: [
                      _SettingsRow(
                        icon: Icons.language,
                        label: t('Language'),
                        onTap: () async {
                          await Navigator.of(context).push(
                            MaterialPageRoute<void>(
                                builder: (_) => const LanguageScreen()),
                          );
                          if (mounted) _load();
                        },
                      ),
                    ],
                  ),
                  _Section(
                    label: t('Help & Support'),
                    rows: [
                      _SettingsRow(
                        icon: Icons.support_agent_outlined,
                        label: t('Contact Us'),
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute<void>(
                              builder: (_) => const ContactUsScreen()),
                        ),
                      ),
                      _SettingsRow(
                        icon: Icons.help_outline,
                        label: t("FAQ's"),
                        onTap: () => context.toNamed(Routes.faqs),
                      ),
                    ],
                  ),
                  _Section(
                    label: t('Legal'),
                    rows: [
                      _SettingsRow(
                        icon: Icons.privacy_tip_outlined,
                        label: t('Privacy Policy'),
                        onTap: () => context.toNamed(Routes.privacyPolicy),
                      ),
                      _SettingsRow(
                        icon: Icons.article_outlined,
                        label: t('Terms & Conditions'),
                        onTap: () => context.toNamed(Routes.termsConditions),
                      ),
                    ],
                  ),
                  SizedBox(height: 12.h),
                  _GroupCard(
                    rows: [
                      _SettingsRow(
                        icon: Icons.delete_outline,
                        label: t('Delete Account'),
                        onTap: _confirmDeleteAccount,
                        destructive: true,
                      ),
                    ],
                  ),
                  SizedBox(height: 12.h),
                  AppButton(
                    onPressed: _confirmLogout,
                    label: t('Logout'),
                    margin: 0,
                    width: double.infinity,
                    bgColor: SanadColors.red,
                    textColor: Colors.white,
                  ),
                ],
              ),
            ),
    );
  }
}

class _AvatarIcon extends StatelessWidget {
  const _AvatarIcon();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Icon(Icons.person_outline_rounded,
          color: SanadColors.muted, size: 30.r),
    );
  }
}

/// A small grey section label and its rows in one card.
class _Section extends StatelessWidget {
  const _Section({required this.label, required this.rows});

  final String label;
  final List<_SettingsRow> rows;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(top: 14.h),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SanadLabel(label),
          SizedBox(height: 6.h),
          _GroupCard(rows: rows),
        ],
      ),
    );
  }
}

/// Rows of one section in a light grey card, a hairline between rows.
class _GroupCard extends StatelessWidget {
  const _GroupCard({required this.rows});

  final List<_SettingsRow> rows;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: SanadColors.card,
        borderRadius: BorderRadius.circular(SanadRadius.card.r),
        border: Border.all(color: SanadColors.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: Material(
        color: Colors.transparent,
        child: Column(
          children: [
            for (var i = 0; i < rows.length; i++) ...[
              if (i > 0)
                Padding(
                  padding: EdgeInsets.symmetric(horizontal: 14.w),
                  child: const Divider(height: 1, color: SanadColors.line),
                ),
              rows[i],
            ],
          ],
        ),
      ),
    );
  }
}

class _SettingsRow extends StatelessWidget {
  const _SettingsRow({
    required this.icon,
    required this.label,
    required this.onTap,
    this.destructive = false,
    this.subtitle,
    this.badge,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool destructive;
  final String? subtitle;
  final String? badge;

  @override
  Widget build(BuildContext context) {
    final fg = destructive ? SanadColors.danger : SanadColors.ink;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 11.h),
        child: Row(
          children: [
            Container(
              width: 36.r,
              height: 36.r,
              decoration: BoxDecoration(
                color: destructive ? SanadColors.dangerBg : Colors.white,
                borderRadius: BorderRadius.circular(SanadRadius.button.r),
              ),
              child: Icon(icon, size: 20.r, color: fg),
            ),
            SizedBox(width: 12.w),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    label,
                    style: _text(
                      14,
                      fg,
                      weight: destructive ? FontWeight.w700 : FontWeight.w400,
                    ),
                  ),
                  if (subtitle != null)
                    Text(
                      localDigits(subtitle!),
                      style: _text(12, SanadColors.muted),
                    ),
                ],
              ),
            ),
            if (badge != null)
              Container(
                margin: EdgeInsetsDirectional.only(end: 6.w),
                padding: EdgeInsets.symmetric(horizontal: 7.w, vertical: 2.h),
                decoration: BoxDecoration(
                  color: SanadColors.red,
                  borderRadius: BorderRadius.circular(SanadRadius.round),
                ),
                child: Text(
                  badge!,
                  style: _text(10, Colors.white, weight: FontWeight.w700),
                ),
              ),
            Icon(
              Icons.chevron_right,
              size: 20.r,
              color: destructive ? SanadColors.danger : SanadColors.faint,
            ),
          ],
        ),
      ),
    );
  }
}

/// The red, filled confirm button of the Logout and Delete Account dialogs.
class _DialogButton extends StatelessWidget {
  const _DialogButton({required this.label, required this.onPressed});

  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return FilledButton(
      onPressed: onPressed,
      style: FilledButton.styleFrom(
        minimumSize: Size(64, SanadSizes.buttonHeightSmall.h),
        padding: EdgeInsets.symmetric(horizontal: 16.w),
      ),
      child: Text(label),
    );
  }
}

TextStyle _text(
  double size,
  Color color, {
  FontWeight weight = FontWeight.w400,
}) =>
    TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
    );
