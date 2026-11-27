import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/cache_helper.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/permissions/background_location_disclosure.dart';
import 'package:clicks_technician/core/permissions/technician_permissions.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Guided step-by-step permission wizard. Re-checks on resume after Settings.
class PermissionsSetupSheet extends StatefulWidget {
  const PermissionsSetupSheet({
    super.key,
    required this.steps,
    this.onComplete,
  });

  final List<PermissionSetupStep> steps;
  final VoidCallback? onComplete;

  static const String _snoozeKey = 'permissions_setup_snoozed_until';

  /// "Not now" at app start holds for this long. Going Online still asks.
  static const Duration _snooze = Duration(hours: 24);

  /// Shows the wizard when anything required is missing. Returns true if ready.
  ///
  /// [atAppStart] is the unprompted check when the app opens. It used to come
  /// back on every start after "Not now", in front of a job in progress; it
  /// now waits a day. Going Online always asks, whatever was answered before.
  static Future<bool> showIfNeeded(
    BuildContext context, {
    bool atAppStart = false,
  }) async {
    final missing = await TechnicianPermissions.missingSteps();
    if (missing.isEmpty) return true;
    if (atAppStart) {
      final until = int.tryParse('${CacheHelper.get(_snoozeKey) ?? ''}') ?? 0;
      if (DateTime.now().millisecondsSinceEpoch < until) return false;
    }
    if (!context.mounted) return false;

    final result = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      isDismissible: false,
      enableDrag: false,
      backgroundColor: SanadColors.ground,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(SanadRadius.sheet.r),
        ),
      ),
      builder: (_) => PermissionsSetupSheet(steps: missing),
    );
    if (result != true && atAppStart) {
      await CacheHelper.save(
        _snoozeKey,
        DateTime.now().add(_snooze).millisecondsSinceEpoch,
      );
    }
    return result == true;
  }

  @override
  State<PermissionsSetupSheet> createState() => _PermissionsSetupSheetState();
}

class _PermissionsSetupSheetState extends State<PermissionsSetupSheet>
    with WidgetsBindingObserver {
  late int _index;
  bool _busy = false;

  PermissionSetupStep get _current => widget.steps[_index];

  @override
  void initState() {
    super.initState();
    _index = 0;
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _recheckAfterExternalSettings();
    }
  }

  /// Back from Settings, a system dialog, a phone call or the status bar:
  /// look at what is granted now, and nothing more. This used to run the step
  /// again, which reopened Settings or the battery dialog every time the
  /// technician came back without granting, with no way to reach "Not now".
  Future<void> _recheckAfterExternalSettings() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final ok = await TechnicianPermissions.isGranted(_current);
      if (!mounted) return;
      if (ok) {
        _advanceOrFinish();
      } else {
        setState(() {});
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _advanceOrFinish() {
    if (_index + 1 >= widget.steps.length) {
      widget.onComplete?.call();
      Navigator.of(context).pop(true);
      return;
    }
    setState(() => _index += 1);
  }

  Future<bool> _ensureBackgroundLocationDisclosure() async {
    if (_current != PermissionSetupStep.locationAlways) return true;
    return BackgroundLocationDisclosure.ensureAccepted(context);
  }

  Future<void> _onPrimaryPressed() async {
    setState(() => _busy = true);
    try {
      if (!await _ensureBackgroundLocationDisclosure()) {
        return;
      }
      final ok = await TechnicianPermissions.runStep(_current);
      if (!mounted) return;
      if (ok) {
        _advanceOrFinish();
      } else if (_current.opensExternalSettings) {
        // User was sent to Settings — wait for resume to re-check.
        setState(() {});
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  IconData _iconFor(PermissionSetupStep step) {
    switch (step) {
      case PermissionSetupStep.notifications:
        return Icons.notifications_active_outlined;
      case PermissionSetupStep.locationAlways:
        return Icons.location_on_outlined;
      case PermissionSetupStep.doNotDisturb:
        return Icons.do_not_disturb_off_outlined;
      case PermissionSetupStep.fullScreenAlerts:
        return Icons.lock_open_outlined;
      case PermissionSetupStep.battery:
        return Icons.battery_charging_full_outlined;
    }
  }

  @override
  Widget build(BuildContext context) {
    final step = _current;
    final total = widget.steps.length;

    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 14.h),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SanadSheetHandle(),
            SizedBox(height: 4.h),
            Row(
              children: [
                Expanded(
                  child: Text(
                    t('Setup required'),
                    style: _text(
                      size: 12,
                      weight: FontWeight.w700,
                      color: SanadColors.red,
                    ),
                  ),
                ),
                Text(
                  t('Step {step} of {total}',
                      {'step': _index + 1, 'total': total}),
                  style: _text(size: 12, color: SanadColors.muted),
                ),
              ],
            ),
            SizedBox(height: 14.h),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Container(
                width: 60.r,
                height: 60.r,
                decoration: BoxDecoration(
                  color: SanadColors.redWash,
                  shape: BoxShape.circle,
                  border: Border.all(color: SanadColors.redLine),
                ),
                child: Icon(_iconFor(step), size: 28.r, color: SanadColors.red),
              ),
            ),
            SizedBox(height: 14.h),
            Text(
              step.title,
              style: _text(size: 23, weight: FontWeight.w700, height: 1.2),
            ),
            SizedBox(height: 8.h),
            Text(
              step.body,
              style: _text(size: 14, color: SanadColors.muted, height: 1.45),
            ),
            if (_busy) ...[
              SizedBox(height: 16.h),
              const Center(
                child: CircularProgressIndicator(color: SanadColors.red),
              ),
            ],
            SizedBox(height: 18.h),
            AppButton(
              onPressed: _busy ? null : _onPrimaryPressed,
              label: step.actionLabel,
              width: double.infinity,
              margin: 0,
              bgColor: SanadColors.red,
              textColor: Colors.white,
            ),
            if (step.opensExternalSettings) ...[
              SizedBox(height: 10.h),
              Text(
                t('Return here after changing the setting — we\'ll continue automatically.'),
                textAlign: TextAlign.center,
                style: _text(size: 12, color: SanadColors.muted, height: 1.4),
              ),
            ],
            SizedBox(height: 4.h),
            TextButton(
              onPressed: _busy ? null : () => Navigator.of(context).pop(false),
              style: TextButton.styleFrom(
                minimumSize: Size.fromHeight(SanadSizes.buttonHeight.h),
              ),
              child: Text(
                t('Not now'),
                style: _text(
                  size: 15,
                  weight: FontWeight.w600,
                  color: _busy ? SanadColors.faint : SanadColors.red,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  TextStyle _text({
    required double size,
    FontWeight weight = FontWeight.w400,
    Color color = SanadColors.ink,
    double? height,
  }) =>
      TextStyle(
        fontFamily: 'Poppins',
        fontSize: size.sp,
        fontWeight: weight,
        color: color,
        height: height,
      );
}
