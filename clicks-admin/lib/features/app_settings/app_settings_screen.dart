import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'settings_cards.dart';
import 'settings_form.dart';

/// App Settings (website: pages/AppSettings/AppSettings.jsx): support and
/// on-call numbers, customer phone countries, service areas and service
/// bookings. These change the live apps, so every save first shows exactly
/// what will change and asks.
class AppSettingsScreen extends StatefulWidget {
  const AppSettingsScreen({super.key});

  @override
  State<AppSettingsScreen> createState() => _AppSettingsScreenState();
}

class _AppSettingsScreenState extends State<AppSettingsScreen> {
  Map<String, dynamic>? _settings;
  List<DialCountry> _countries = const [];
  List<Map<String, dynamic>> _presets = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  Future<void> _loadAll() async {
    await Future.wait([_loadSettings(), _loadMeta()]);
  }

  Future<void> _loadSettings() async {
    final res = await DioHelper.getWithMemory(
      url: OpsSettingsApi.settings,
      onData: (data) {
        if (!mounted || data is! Map || data['settings'] is! Map) return;
        setState(() {
          _settings = Map<String, dynamic>.from(data['settings'] as Map);
          _loading = false;
          _error = null;
        });
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(res)) {
        _error = DioHelper.errorMessage(res) ?? 'Failed to load settings';
      }
    });
  }

  Future<void> _loadMeta() async {
    await DioHelper.getWithMemory(
      url: OpsSettingsApi.meta,
      onData: (data) {
        if (!mounted || data is! Map) return;
        final dial = data['dial_codes'];
        final presets = data['service_area_presets'];
        setState(() {
          _countries =
              dial is List
                  ? dial
                      .map(DialCountry.fromJson)
                      .whereType<DialCountry>()
                      .toList()
                  : const [];
          _presets =
              presets is List
                  ? presets
                      .whereType<Map>()
                      .map((e) => Map<String, dynamic>.from(e))
                      .toList()
                  : const [];
        });
      },
    );
  }

  /// Saves one part after showing what changes. Returns true when saved.
  Future<bool> _save({
    required String what,
    required List<String> changes,
    required Map<String, dynamic> body,
    required String okText,
    String? warning,
  }) async {
    if (changes.isEmpty) {
      showToast(context, 'Nothing has changed.');
      return false;
    }
    final message =
        StringBuffer()
          ..writeln('This changes the live apps:')
          ..writeln()
          ..writeAll(changes.map((c) => '• $c'), '\n');
    if (warning != null) {
      message
        ..writeln()
        ..writeln()
        ..write(warning);
    }
    final ok = await confirmAction(
      context,
      title: 'Save $what?',
      message: message.toString(),
      confirm: warning != null ? 'Save anyway' : 'Save',
      danger: warning != null,
    );
    if (!ok || !mounted) return false;
    final res = await DioHelper.putData(
      url: OpsSettingsApi.settings,
      data: body,
    );
    if (!mounted) return false;
    final done = reportResult(
      context,
      res,
      success: okText,
      failure: 'Could not save',
    );
    if (done) await _loadSettings();
    return done;
  }

  @override
  Widget build(BuildContext context) {
    final s = _settings;
    if (s == null) {
      if (_loading) {
        return const Center(child: CircularProgressIndicator(strokeWidth: 2));
      }
      return AdminEmptyState(
        message: _error ?? 'Failed to load settings',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(label: 'Try again', onPressed: _loadAll),
      );
    }
    Map? part(String k) => s[k] is Map ? s[k] as Map : null;
    return RefreshIndicator(
      onRefresh: _loadAll,
      child: AdminPageContent(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 96),
        children: [
          Text(
            'Who can sign up and where the service is offered. Changes apply '
            'without a new app release.',
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                _error!,
                style: AdminTypography.caption.copyWith(
                  color: AppColors.danger,
                ),
              ),
            ),
          const SizedBox(height: AppSpacing.md),
          SupportNumbersCard(
            support: part('support_phone'),
            oncall: part('oncall_phones'),
            onSave: _save,
          ),
          PhoneCountriesCard(
            setting: part('phone_countries'),
            countries: _countries,
            onSave: _save,
          ),
          ServiceAreasCard(
            setting: part('service_areas'),
            presets: _presets,
            onSave: _save,
          ),
          ServiceBookingCard(setting: part('service_booking'), onSave: _save),
        ],
      ),
    );
  }
}
