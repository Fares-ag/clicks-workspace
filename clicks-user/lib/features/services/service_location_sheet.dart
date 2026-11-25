import 'dart:async';

import 'package:clicks_user/core/constants/map_style.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/welcome/logic/services/welcome_service.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:geocoding/geocoding.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:clicks_user/core/config/public_config.dart';

/// Where a booked service should happen.
class BookingPlace {
  final double latitude;
  final double longitude;

  /// The street address of the point, when it could be looked up.
  final String address;

  /// True when the customer chose the point on the map; false when it is
  /// simply where the phone is.
  final bool pinned;

  const BookingPlace({
    required this.latitude,
    required this.longitude,
    this.address = '',
    this.pinned = false,
  });
}

/// The address of a point ("Street 840, Al Waab, Doha"), or '' when the
/// phone cannot look it up (no connection, or no geocoder on the device).
Future<String> placeLabel(double latitude, double longitude) async {
  try {
    final marks = await placemarkFromCoordinates(latitude, longitude)
        .timeout(const Duration(seconds: 6));
    if (marks.isEmpty) return '';
    final m = marks.first;
    final parts = <String>[];
    for (final part in [m.street, m.subLocality, m.locality]) {
      final text = (part ?? '').trim();
      // Plus codes ("7GXHX4HM+2V") are not an address anyone reads.
      if (text.isEmpty || text.contains('+') || parts.contains(text)) continue;
      parts.add(text);
    }
    return parts.join(', ');
  } catch (_) {
    return '';
  }
}

/// A map with a pin the customer moves to where the service should happen.
/// Returns null when dismissed.
Future<BookingPlace?> showServiceLocationSheet(
  BuildContext context, {
  BookingPlace? initial,
}) {
  return showModalBottomSheet<BookingPlace>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.white,
    enableDrag: false,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
    ),
    builder: (_) => _ServiceLocationSheet(initial: initial),
  );
}

class _ServiceLocationSheet extends StatefulWidget {
  const _ServiceLocationSheet({this.initial});
  final BookingPlace? initial;

  @override
  State<_ServiceLocationSheet> createState() => _ServiceLocationSheetState();
}

class _ServiceLocationSheetState extends State<_ServiceLocationSheet> {
  /// The centre of the country the app is in (central Doha for Qatar),
  /// used only until the customer places the pin.
  static LatLng get _marketCentre =>
      LatLng(PublicConfig.market.mapLat, PublicConfig.market.mapLng);

  GoogleMapController? _map;
  late LatLng _pin;
  late bool _placed;
  String _address = '';
  bool _looking = false;
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    final initial = widget.initial;
    _placed = initial != null;
    _pin = initial == null
        ? _marketCentre
        : LatLng(initial.latitude, initial.longitude);
    _address = initial?.address ?? '';
    if (_placed && _address.isEmpty) _lookUp();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  void _movePin(LatLng next) {
    setState(() {
      _pin = next;
      _placed = true;
      _looking = true;
      // The old address belongs to the old spot: confirming before the new
      // one is found must not send it with the new pin.
      _address = '';
    });
    // A dragged pin reports many points; look up the last one.
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 500), _lookUp);
  }

  Future<void> _lookUp() async {
    final at = _pin;
    if (mounted) setState(() => _looking = true);
    final label = await placeLabel(at.latitude, at.longitude);
    if (!mounted || at != _pin) return;
    setState(() {
      _address = label;
      _looking = false;
    });
  }

  Future<void> _useMyLocation() async {
    try {
      final p = await WelcomeService.determinePosition()
          .timeout(const Duration(seconds: 12));
      final here = LatLng(p.latitude, p.longitude);
      _movePin(here);
      await _map?.animateCamera(CameraUpdate.newLatLngZoom(here, 17));
    } catch (_) {
      // The pin still works; nothing to add.
    }
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: MediaQuery.sizeOf(context).height * 0.82,
      child: Padding(
        padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 16.h),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'services.location_sheet_title'.tr(),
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
              'services.location_sheet_body'.tr(),
              style: TextStyles.font14RegularGrey,
            ),
            SizedBox(height: 12.h),
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(12.r),
                child: Stack(
                  children: [
                    GoogleMap(
                      initialCameraPosition: CameraPosition(
                        target: _pin,
                        zoom: _placed ? 17 : 12,
                      ),
                      style: kMapStyle,
                      onMapCreated: (c) => _map = c,
                      myLocationEnabled: false,
                      myLocationButtonEnabled: false,
                      zoomControlsEnabled: true,
                      mapToolbarEnabled: false,
                      onTap: _movePin,
                      gestureRecognizers:
                          <Factory<OneSequenceGestureRecognizer>>{
                        Factory<OneSequenceGestureRecognizer>(
                          () => EagerGestureRecognizer(),
                        ),
                      },
                      markers: {
                        if (_placed)
                          Marker(
                            markerId: const MarkerId('service_pin'),
                            position: _pin,
                            draggable: true,
                            onDragEnd: _movePin,
                          ),
                      },
                    ),
                    PositionedDirectional(
                      top: 10.h,
                      end: 10.w,
                      child: Material(
                        color: Colors.white,
                        shape: const StadiumBorder(
                          side: BorderSide(color: ColorsManager.cardBorder),
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: InkWell(
                          onTap: _useMyLocation,
                          child: Padding(
                            padding: EdgeInsets.symmetric(
                              horizontal: 12.w,
                              vertical: 8.h,
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  Icons.my_location,
                                  size: 16.sp,
                                  color: ColorsManager.mainColor,
                                ),
                                SizedBox(width: 6.w),
                                Text(
                                  'services.use_my_location'.tr(),
                                  style: TextStyles.font12RegularGrey.copyWith(
                                    color: ColorsManager.blackColor,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            SizedBox(height: 10.h),
            Row(
              children: [
                Icon(
                  Icons.place_outlined,
                  size: 18.sp,
                  color: ColorsManager.mainColor,
                ),
                SizedBox(width: 6.w),
                Expanded(
                  child: Text(
                    !_placed
                        ? 'services.tap_map_to_place'.tr()
                        : _looking
                            ? 'services.locating'.tr()
                            : _address.isEmpty
                                ? 'services.pin_placed'.tr()
                                : _address,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyles.font14Medium,
                  ),
                ),
              ],
            ),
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
                onPressed: _placed
                    ? () => Navigator.pop(
                          context,
                          BookingPlace(
                            latitude: _pin.latitude,
                            longitude: _pin.longitude,
                            address: _address,
                            pinned: true,
                          ),
                        )
                    : null,
                child: Text(
                  'services.use_this_location'.tr(),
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
