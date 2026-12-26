import 'package:clicks_user/core/components/center_drop_map.dart';
import 'package:clicks_user/core/routing/app_motion.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/welcome/logic/services/welcome_service.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

/// Result of the confirm-location sheet.
class ConfirmedSosLocation {
  final double latitude;
  final double longitude;
  final bool pinMoved;

  /// Of a fix read while the sheet was open; null when it is the one the
  /// sheet opened with.
  final double? accuracyM;
  final DateTime? fixTime;
  const ConfirmedSosLocation({
    required this.latitude,
    required this.longitude,
    required this.pinMoved,
    this.accuracyM,
    this.fixTime,
  });
}

/// True when the map stopped where "Use my location" sent it: that move is
/// the app's, not the customer placing the pin. The map reports its middle a
/// little off the point it was sent to, so a few metres still count.
@visibleForTesting
bool isOwnMapMove(LatLng? sentTo, LatLng stoppedAt) =>
    sentTo != null &&
    Geolocator.distanceBetween(
          sentTo.latitude,
          sentTo.longitude,
          stoppedAt.latitude,
          stoppedAt.longitude,
        ) <
        3;

/// Shows the fix on a map before an SOS is sent (scenario 31). The pin sits
/// in the middle; the customer pans the map under it. When the fix is
/// missing, stale or vague they must move the map before send unlocks.
/// Returns null when dismissed.
Future<ConfirmedSosLocation?> showConfirmLocationSheet(
  BuildContext context,
  SosConfirmLocation fix,
) {
  return showModalBottomSheet<ConfirmedSosLocation>(
    sheetAnimationStyle: AppMotion.sheet,
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.white,
    enableDrag: false,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
    ),
    builder: (_) => _ConfirmLocationSheet(fix: fix),
  );
}

/// Shown when the phone gave no location because it is switched off or not
/// allowed. The pin still works; this offers the quicker fix.
class _LocationOffNotice extends StatelessWidget {
  const _LocationOffNotice({required this.problem});
  final String problem;

  @override
  Widget build(BuildContext context) {
    final gpsOff = problem == 'gps';
    return Container(
      padding: EdgeInsetsDirectional.fromSTEB(12.w, 6.h, 4.w, 6.h),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF7ED),
        borderRadius: BorderRadius.circular(10.r),
        border: Border.all(color: const Color(0xFFFED7AA)),
      ),
      child: Row(
        children: [
          Icon(Icons.location_off_outlined,
              size: 20.sp, color: const Color(0xFF9A3412)),
          SizedBox(width: 8.w),
          Expanded(
            child: Text(
              (gpsOff
                      ? 'dispatch.location_off_gps'
                      : 'dispatch.location_off_permission')
                  .tr(),
              style: TextStyles.font12RegularGrey
                  .copyWith(color: const Color(0xFF9A3412)),
            ),
          ),
          TextButton(
            onPressed: () => gpsOff
                ? Geolocator.openLocationSettings()
                : Geolocator.openAppSettings(),
            child: Text('dispatch.open_settings'.tr()),
          ),
        ],
      ),
    );
  }
}

class _ConfirmLocationSheet extends StatefulWidget {
  const _ConfirmLocationSheet({required this.fix});
  final SosConfirmLocation fix;

  @override
  State<_ConfirmLocationSheet> createState() => _ConfirmLocationSheetState();
}

class _ConfirmLocationSheetState extends State<_ConfirmLocationSheet>
    with WidgetsBindingObserver {
  late LatLng _pin;
  bool _moved = false;

  /// A good fix read while this sheet was open: the customer switched
  /// location on, or tapped "Use my location". It counts like the fix the
  /// sheet opens with, so Send unlocks without placing the pin by hand.
  Position? _found;
  bool _finding = false;
  GoogleMapController? _map;

  /// Where "Use my location" sent the map. The pin is the map's middle, so
  /// the map reports the end of that move like a pan; it is not the customer
  /// placing the pin by hand.
  LatLng? _flyingTo;

  @override
  void initState() {
    super.initState();
    _pin = LatLng(widget.fix.latitude, widget.fix.longitude);
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Back from the phone's settings, where location may now be on.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed &&
        widget.fix.locationProblem != null &&
        _found == null &&
        !_moved) {
      _useMyLocation(ask: false);
    }
  }

  Future<void> _useMyLocation({bool ask = true}) async {
    if (_finding) return;
    setState(() => _finding = true);
    Position? position;
    try {
      if (ask) {
        await WelcomeService.ensureLocationAllowed();
      } else if (await SosCubit.locationProblem() != null) {
        return;
      }
      position = await WelcomeService.currentPosition().timeout(
        SosCubit.fixTimeout,
      );
    } catch (_) {
      // Said below: the pin still works.
    } finally {
      if (mounted) setState(() => _finding = false);
    }
    if (!mounted) return;
    if (position == null || !SosCubit.isReliableFix(position)) {
      if (ask) AppSnackBars.errorSnackBar('dispatch.location_not_found'.tr());
      return;
    }
    final here = LatLng(position.latitude, position.longitude);
    setState(() {
      _found = position;
      _pin = here;
      _moved = false;
    });
    _flyingTo = here;
    _map?.animateCamera(CameraUpdate.newLatLngZoom(here, 17));
  }

  void _movePin(LatLng next) {
    if (_pin == next) return;
    final flying = _flyingTo;
    _flyingTo = null;
    if (isOwnMapMove(flying, next)) return;
    setState(() {
      _pin = next;
      _moved = true;
    });
  }

  @override
  Widget build(BuildContext context) {
    final reliable = widget.fix.reliable || _found != null;
    final canSend = reliable || _moved;
    final accuracy = _found?.accuracy ?? widget.fix.accuracyM;

    return SizedBox(
      height: MediaQuery.sizeOf(context).height * 0.78,
      child: Padding(
        padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 16.h),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'dispatch.confirm_location_title'.tr(),
                    style: TextStyles.font16RegularBlack.copyWith(
                      fontWeight: FontWeight.w700,
                      fontSize: 18.sp,
                    ),
                  ),
                ),
                IconButton(
                  onPressed: () => Navigator.pop(context),
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
            Text(
              reliable
                  ? 'dispatch.confirm_location_body'.tr()
                  : 'dispatch.poor_fix_body'.tr(),
              style: TextStyles.font14RegularGrey.copyWith(
                color: reliable ? null : ColorsManager.mainColor,
                fontWeight: reliable ? null : FontWeight.w600,
              ),
            ),
            if (widget.fix.locationProblem != null && _found == null) ...[
              SizedBox(height: 8.h),
              _LocationOffNotice(problem: widget.fix.locationProblem!),
            ],
            if (accuracy != null) ...[
              SizedBox(height: 4.h),
              Text(
                'dispatch.accuracy_label'.tr(
                  namedArgs: {'meters': accuracy.round().toString()},
                ),
                style: TextStyles.font12RegularGrey,
              ),
            ],
            SizedBox(height: 12.h),
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(12.r),
                child: CenterDropMap(
                  onMapCreated: (controller) => _map = controller,
                  initialCamera: CameraPosition(
                    target: _pin,
                    zoom: reliable ? 17 : 13,
                  ),
                  onCenterChanged: _movePin,
                ),
              ),
            ),
            if (!reliable) ...[
              SizedBox(height: 8.h),
              TextButton.icon(
                key: const Key('sos_use_my_location'),
                onPressed: _finding ? null : _useMyLocation,
                style: TextButton.styleFrom(
                  foregroundColor: ColorsManager.mainColor,
                  minimumSize: Size(0, 44.h),
                ),
                icon: _finding
                    ? SizedBox(
                        width: 16.w,
                        height: 16.w,
                        child: const CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.my_location),
                label: Text('dispatch.use_my_location'.tr()),
              ),
              SizedBox(height: 4.h),
            ] else
              SizedBox(height: 12.h),
            SizedBox(
              height: 50.h,
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: ColorsManager.mainColor,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(10.r),
                  ),
                ),
                onPressed: canSend
                    ? () => Navigator.pop(
                          context,
                          ConfirmedSosLocation(
                            latitude: _pin.latitude,
                            longitude: _pin.longitude,
                            pinMoved: _moved,
                            accuracyM: _found?.accuracy,
                            fixTime: _found?.timestamp,
                          ),
                        )
                    : null,
                child: Text(
                  canSend
                      ? 'dispatch.send_sos'.tr()
                      : 'dispatch.move_pin_first'.tr(),
                  style: TextStyles.font14Medium.copyWith(color: Colors.white),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
