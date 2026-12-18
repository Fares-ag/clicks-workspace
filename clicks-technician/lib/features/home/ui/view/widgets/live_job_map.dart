import 'dart:ui' as ui;

import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/config/device_capability.dart';
import 'package:clicks_technician/core/constants/map_style.dart';
import 'package:clicks_technician/core/helper/maps_api_key.dart';
import 'package:clicks_technician/core/helper/maps_launcher.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/colors_manager.dart';
import 'package:clicks_technician/core/theme/text_styles.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_polyline_points/flutter_polyline_points.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import '../../../../../core/config/tech_market.dart';

/// Uber-style live map for Active Job — tech + customer markers, route, fit bounds.
class LiveJobMap extends StatefulWidget {
  const LiveJobMap({
    super.key,
    required this.jobId,
    required this.locationLabel,
    this.techLat,
    this.techLng,
    this.bottomPadding = 220,
  });

  final String? jobId;
  final String locationLabel;
  final double? techLat;
  final double? techLng;

  /// Logical pixels reserved for the bottom job sheet (camera padding).
  final double bottomPadding;

  /// Tests only: when set, built instead of the Google map, which cannot
  /// render without a phone.
  @visibleForTesting
  static WidgetBuilder? debugPlaceholder;

  @override
  State<LiveJobMap> createState() => _LiveJobMapState();
}

class _LiveJobMapState extends State<LiveJobMap> {
  /// Where the map opens before the phone or the job gives a place: the
  /// centre of the technician's own market (Doha for Qatar, as before).
  static LatLng get _marketCenter =>
      LatLng(TechMarket.mapLat, TechMarket.mapLng);
  static final Map<String, LatLng> _geocodeCache = {};

  /// Minimum wall-clock spacing between billed Directions calls while driving.
  Duration get _routeMinInterval => DeviceCapability.isLowEnd
      ? const Duration(seconds: 60)
      : const Duration(seconds: 30);

  /// Minimum origin movement (metres) before a new Directions call is worth it.
  double get _routeMinMove => DeviceCapability.isLowEnd ? 250 : 150;

  GoogleMapController? _controller;
  BitmapDescriptor? _vanIcon;
  LatLng? _destination;
  LatLng? _localTechPos;
  List<LatLng> _routePoints = [];
  bool _fetchingRoute = false;
  DateTime? _lastRouteAt;
  LatLng? _lastRouteOrigin;
  LatLng? _lastRouteDest;
  bool _geocoding = false;
  bool _mapReady = false;
  String? _error;
  String _mapsKey = '';

  bool get _hasKey => _mapsKey.trim().isNotEmpty;

  LatLng? get _techPos {
    if (_localTechPos != null) return _localTechPos;
    if (widget.techLat != null && widget.techLng != null) {
      return LatLng(widget.techLat!, widget.techLng!);
    }
    return null;
  }

  @override
  void initState() {
    super.initState();
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    _mapsKey = await MapsApiKey.resolve();
    if (!mounted) return;
    await Future.wait([
      if (!DeviceCapability.isLowEnd) _loadVanIcon(),
      _geocodeDestination(),
      _ensureLocalGps(),
    ]);
  }

  @override
  void didUpdateWidget(covariant LiveJobMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.locationLabel != widget.locationLabel ||
        oldWidget.jobId != widget.jobId) {
      _geocodeDestination();
    }
    // Prefer fresh cubit GPS when local not yet ready.
    if (_localTechPos == null &&
        widget.techLat != null &&
        widget.techLng != null &&
        (oldWidget.techLat != widget.techLat ||
            oldWidget.techLng != widget.techLng)) {
      setState(() {
        _localTechPos = LatLng(widget.techLat!, widget.techLng!);
      });
      if (_destination != null) {
        _fetchRoute(_localTechPos!);
      }
      _fitBounds();
    } else if (oldWidget.techLat != widget.techLat ||
        oldWidget.techLng != widget.techLng) {
      // Keep the van marker moving. Do not animate the camera or refit bounds
      // on later ticks — that was three camera animations per GPS update and
      // hitching the Active Job screen. Route refresh stays on its own timer.
      if (widget.techLat != null && widget.techLng != null) {
        setState(() {
          _localTechPos = LatLng(widget.techLat!, widget.techLng!);
        });
        if (_destination != null && !_fetchingRoute) {
          _fetchRoute(_localTechPos!);
        }
      }
    }
    if (oldWidget.bottomPadding != widget.bottomPadding) {
      _fitBounds();
    }
  }

  @override
  void dispose() {
    // Web: disposing before buildView() throws in google_maps_flutter_web.
    if (_mapReady) {
      _controller?.dispose();
    }
    _controller = null;
    super.dispose();
  }

  Future<void> _ensureLocalGps() async {
    try {
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        if (mounted && _techPos == null) {
          setState(
            () => _error = t('Enable location to see yourself on the map'),
          );
        }
        return;
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings:
            const LocationSettings(accuracy: LocationAccuracy.high),
      );
      if (!mounted) return;
      setState(() {
        _localTechPos = LatLng(position.latitude, position.longitude);
        _error = null;
      });
      if (_destination != null) {
        await _fetchRoute(_localTechPos!);
      }
      await _fitBounds();
    } catch (_) {
      if (mounted && _techPos == null) {
        setState(() => _error = t('Could not get your GPS position'));
      }
    }
  }

  Future<void> _loadVanIcon() async {
    try {
      final data = await rootBundle.load('assets/images/map_icon.png');
      final bytes = data.buffer.asUint8List();
      final codec = await ui.instantiateImageCodec(
        bytes,
        targetWidth: 120,
        targetHeight: 120,
      );
      final frame = await codec.getNextFrame();
      final resized =
          await frame.image.toByteData(format: ui.ImageByteFormat.png);
      if (resized != null && mounted) {
        setState(() {
          _vanIcon = BitmapDescriptor.bytes(resized.buffer.asUint8List());
        });
      }
    } catch (_) {}
  }

  static LatLng? _tryParseLatLng(String raw) {
    final m = RegExp(
      r'^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$',
    ).firstMatch(raw.trim());
    if (m == null) return null;
    final lat = double.tryParse(m.group(1)!);
    final lng = double.tryParse(m.group(2)!);
    if (lat == null || lng == null) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return LatLng(lat, lng);
  }

  Future<void> _applyDestination(LatLng dest) async {
    // Key on the resolved address, never on the job id: dispatch can correct a
    // job's location and the new label must not read back the old coordinates.
    final cacheKey = widget.locationLabel.trim();
    if (cacheKey.isNotEmpty) _geocodeCache[cacheKey] = dest;
    if (!mounted) return;
    setState(() {
      _destination = dest;
      _error = null;
    });
    final tech = _techPos;
    if (tech != null) await _fetchRoute(tech);
    await _fitBounds();
  }

  Future<void> _geocodeDestination() async {
    final label = widget.locationLabel.trim();
    if (label.isEmpty || label == 'Location not provided') {
      if (mounted) {
        setState(
          () => _error = t('Customer location missing on this job'),
        );
      }
      return;
    }

    final cached = _geocodeCache[label];
    if (cached != null) {
      await _applyDestination(cached);
      return;
    }

    final parsed = _tryParseLatLng(label);
    if (parsed != null) {
      await _applyDestination(parsed);
      return;
    }

    if (_geocoding) return;
    _geocoding = true;
    try {
      final res = await DioHelper.getData(
        url: EndPoints.mapsGeocode,
        query: {
          'address': label,
          'region': TechMarket.code.toLowerCase(),
        },
      );
      final data = res.data;
      final results = data is Map ? data['results'] : null;
      if (results is List && results.isNotEmpty) {
        final loc = results.first['geometry']?['location'];
        if (loc is Map) {
          final lat = (loc['lat'] as num?)?.toDouble();
          final lng = (loc['lng'] as num?)?.toDouble();
          if (lat != null && lng != null) {
            await _applyDestination(LatLng(lat, lng));
            return;
          }
        }
      }
      if (mounted) setState(() => _error = t('Could not locate customer'));
    } catch (_) {
      if (mounted) setState(() => _error = t('Map geocode failed'));
    } finally {
      _geocoding = false;
    }
  }

  void _setStraightRoute(LatLng techPos, LatLng dest) {
    if (!mounted) return;
    setState(() {
      _routePoints = [techPos, dest];
    });
  }

  /// True when a billed Directions call for [techPos] → [dest] is worth making.
  ///
  /// The GPS stream re-emits every ~5 m, which would otherwise fire a Directions
  /// request back-to-back for the whole en-route leg. Once a route is drawn we
  /// only redraw it when the destination changed, or the tech has both moved a
  /// meaningful distance and enough time has passed.
  bool _shouldRefreshRoute(LatLng techPos, LatLng dest) {
    final lastAt = _lastRouteAt;
    final lastOrigin = _lastRouteOrigin;
    final lastDest = _lastRouteDest;
    if (lastAt == null || lastOrigin == null || lastDest == null) return true;
    if (lastDest.latitude != dest.latitude ||
        lastDest.longitude != dest.longitude) {
      return true;
    }
    if (DateTime.now().difference(lastAt) < _routeMinInterval) return false;
    final moved = Geolocator.distanceBetween(
      lastOrigin.latitude,
      lastOrigin.longitude,
      techPos.latitude,
      techPos.longitude,
    );
    return moved >= _routeMinMove;
  }

  Future<void> _fetchRoute(LatLng techPos, {bool force = false}) async {
    final dest = _destination;
    if (dest == null) return;
    if (_fetchingRoute && !force) return;
    if (!force && !_shouldRefreshRoute(techPos, dest)) return;

    // Always show a connector immediately so En Route never looks empty
    // while Directions is in flight (or if the dart-define key is missing).
    if (_routePoints.length < 2) {
      _setStraightRoute(techPos, dest);
    }

    _fetchingRoute = true;
    _lastRouteAt = DateTime.now();
    _lastRouteOrigin = techPos;
    _lastRouteDest = dest;
    try {
      final res = await DioHelper.getData(
        url: EndPoints.mapsDirections,
        query: {
          'origin': '${techPos.latitude},${techPos.longitude}',
          'destination': '${dest.latitude},${dest.longitude}',
          'mode': 'driving',
        },
      );
      if (res.statusCode == 404 || res.statusCode == 503) {
        await _fetchRouteDirect(techPos, dest);
        // Both ends in view here too, as after the usual answer.
        await _fitBounds();
        return;
      }
      final data = res.data;
      final status = (data is Map ? data['status'] : null)?.toString() ?? '';
      final routes = data is Map ? data['routes'] : null;
      if (status == 'OK' && routes is List && routes.isNotEmpty) {
        final encoded =
            routes.first['overview_polyline']?['points']?.toString() ?? '';
        if (encoded.isNotEmpty) {
          final decoded = PolylinePoints().decodePolyline(encoded);
          if (decoded.isNotEmpty && mounted) {
            setState(() {
              _routePoints = decoded
                  .map((p) => LatLng(p.latitude, p.longitude))
                  .toList();
            });
            await _fitBounds();
            return;
          }
        }
      }
      // Directions denied / zero results → keep straight connector.
      _setStraightRoute(techPos, dest);
      await _fitBounds();
    } catch (_) {
      await _fetchRouteDirect(techPos, dest);
      if (_routePoints.length < 2) {
        _setStraightRoute(techPos, dest);
      }
      await _fitBounds();
    } finally {
      _fetchingRoute = false;
    }
  }

  /// Fallback when the server maps proxy is missing (e.g. prod not deployed yet).
  Future<void> _fetchRouteDirect(LatLng techPos, LatLng dest) async {
    if (_mapsKey.isEmpty) return;
    try {
      final result = await PolylinePoints().getRouteBetweenCoordinates(
        googleApiKey: _mapsKey,
        request: PolylineRequest(
          origin: PointLatLng(techPos.latitude, techPos.longitude),
          destination: PointLatLng(dest.latitude, dest.longitude),
          mode: TravelMode.driving,
        ),
      );
      if (result.points.isNotEmpty && mounted) {
        setState(() {
          _routePoints = result.points
              .map((p) => LatLng(p.latitude, p.longitude))
              .toList();
        });
      }
    } catch (_) {}
  }

  /// Brings the technician and the customer into view together.
  Future<void> _fitBounds() async {
    final c = _controller;
    if (c == null) return;
    final tech = _techPos;
    final dest = _destination;

    if (tech != null && dest != null) {
      final sw = LatLng(
        tech.latitude < dest.latitude ? tech.latitude : dest.latitude,
        tech.longitude < dest.longitude ? tech.longitude : dest.longitude,
      );
      final ne = LatLng(
        tech.latitude > dest.latitude ? tech.latitude : dest.latitude,
        tech.longitude > dest.longitude ? tech.longitude : dest.longitude,
      );
      // Identical points → zoom on that spot.
      if ((sw.latitude - ne.latitude).abs() < 0.00005 &&
          (sw.longitude - ne.longitude).abs() < 0.00005) {
        await c.animateCamera(CameraUpdate.newLatLngZoom(tech, 15));
        return;
      }
      // ONE move. Three used to be sent in a row here (fit, fit again with
      // a margin, then a small nudge). A camera move answers before it has
      // finished, so each cut the one before short and the map ended where
      // the last small nudge left it: on the technician, with the customer
      // off the screen. The map's own padding (see `padding:` below) already
      // keeps both ends clear of the job sheet and the buttons at the top.
      final update = CameraUpdate.newLatLngBounds(
        LatLngBounds(southwest: sw, northeast: ne),
        56,
      );
      try {
        await c.animateCamera(update);
      } catch (_) {
        // The map has no size yet: once more when it has been laid out.
        await Future<void>.delayed(const Duration(milliseconds: 350));
        if (!mounted || !identical(_controller, c)) return;
        try {
          await c.animateCamera(update);
        } catch (_) {
          await c.animateCamera(CameraUpdate.newLatLngZoom(tech, 13));
        }
      }
    } else if (tech != null) {
      await c.animateCamera(CameraUpdate.newLatLngZoom(tech, 15));
    } else if (dest != null) {
      await c.animateCamera(CameraUpdate.newLatLngZoom(dest, 15));
    }
  }

  Set<Marker> get _markers {
    final markers = <Marker>{};
    final dest = _destination;
    if (dest != null) {
      markers.add(
        Marker(
          markerId: const MarkerId('destination'),
          position: dest,
          icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueRed),
          infoWindow: InfoWindow(title: t('Customer')),
          zIndexInt: 1,
        ),
      );
    }
    final tech = _techPos;
    if (tech != null) {
      markers.add(
        Marker(
          markerId: const MarkerId('technician'),
          position: tech,
          icon: _vanIcon ??
              BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueAzure),
          anchor: const Offset(0.5, 0.5),
          infoWindow: InfoWindow(title: t('You')),
          zIndexInt: 2,
        ),
      );
    }
    return markers;
  }

  Set<Polyline> get _polylines {
    if (_routePoints.length < 2) return {};
    // Outline + brand stroke so the route stays visible on light road tiles.
    return {
      Polyline(
        polylineId: const PolylineId('route_outline'),
        points: _routePoints,
        color: Colors.white,
        width: 10,
        geodesic: true,
        startCap: Cap.roundCap,
        endCap: Cap.roundCap,
        jointType: JointType.round,
        zIndex: 0,
      ),
      Polyline(
        polylineId: const PolylineId('route'),
        points: _routePoints,
        color: const Color(0xFFC01048),
        width: 6,
        geodesic: true,
        startCap: Cap.roundCap,
        endCap: Cap.roundCap,
        jointType: JointType.round,
        zIndex: 1,
      ),
    };
  }

  @override
  Widget build(BuildContext context) {
    final placeholder = LiveJobMap.debugPlaceholder;
    if (placeholder != null) return placeholder(context);
    if (!_hasKey) {
      return _FallbackMap(
        location: widget.locationLabel,
        message: t('Maps key missing — rebuild with GOOGLE_MAPS_API_KEY'),
      );
    }

    final initial = _techPos ?? _destination ?? _marketCenter;
    final bottomPad = widget.bottomPadding;

    return Stack(
      fit: StackFit.expand,
      children: [
        GoogleMap(
          key: ValueKey('live_map_${widget.jobId ?? widget.locationLabel}'),
          initialCameraPosition: CameraPosition(target: initial, zoom: 14),
          markers: _markers,
          polylines: _polylines,
          myLocationEnabled: !DeviceCapability.isLowEnd,
          myLocationButtonEnabled: false,
          zoomControlsEnabled: false,
          mapToolbarEnabled: false,
          compassEnabled: false,
          // Clear of the job sheet, the buttons at the top and the two
          // round buttons at the side: a pin fitted to the edge sat under
          // them.
          padding: EdgeInsetsDirectional.only(
            bottom: bottomPad,
            top: 72,
            end: 56,
          ).resolve(Directionality.of(context)),
          style: DeviceCapability.isLowEnd ? null : kMapStyle,
          onMapCreated: (controller) async {
            _controller = controller;
            if (mounted) setState(() => _mapReady = true);
            // Re-apply route after the platform map is ready (polylines can
            // be dropped if set before the native view exists).
            final tech = _techPos;
            if (tech != null && _destination != null) {
              await _fetchRoute(tech, force: true);
            }
            await Future<void>.delayed(const Duration(milliseconds: 300));
            await _fitBounds();
          },
        ),
        if (!_mapReady)
          const ColoredBox(
            color: Color(0xFFE8EEF2),
            child: Center(child: CircularProgressIndicator()),
          ),
        // The two round buttons sit on the far side from where the language
        // starts; the map itself is never mirrored.
        PositionedDirectional(
          end: 12.w,
          bottom: bottomPad + 12,
          child: Column(
            children: [
              _MapFab(
                icon: Icons.alt_route_rounded,
                onTap: () {
                  final dest = _destination;
                  openJobLocationInMaps(
                    widget.locationLabel,
                    lat: dest?.latitude,
                    lng: dest?.longitude,
                  );
                },
              ),
              SizedBox(height: 10.h),
              _MapFab(
                icon: Icons.my_location_rounded,
                onTap: () async {
                  await _ensureLocalGps();
                  await _fitBounds();
                },
              ),
            ],
          ),
        ),
        if (_error != null)
          Positioned(
            top: 100.h,
            left: 24.w,
            right: 24.w,
            child: Material(
              color: Colors.white.withValues(alpha: 0.95),
              borderRadius: BorderRadius.circular(10.r),
              elevation: 2,
              child: Padding(
                padding: EdgeInsets.symmetric(horizontal: 12.w, vertical: 8.h),
                child: Text(
                  _error!,
                  textAlign: TextAlign.center,
                  style: TextStyles.font12RegularGrey,
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _MapFab extends StatelessWidget {
  const _MapFab({required this.icon, required this.onTap});
  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.white,
      shape: const CircleBorder(),
      elevation: 3,
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: onTap,
        child: Padding(
          padding: EdgeInsets.all(12.w),
          child: Icon(icon, color: ColorsManager.mainColor, size: 22.sp),
        ),
      ),
    );
  }
}

class _FallbackMap extends StatelessWidget {
  const _FallbackMap({required this.location, required this.message});
  final String location;
  final String message;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: const Color(0xFFD6E4EC),
      child: Center(
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 40.w),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.map_outlined,
                  size: 56.sp, color: ColorsManager.mainColor),
              SizedBox(height: 8.h),
              Text(
                JobDisplay.place(location),
                textAlign: TextAlign.center,
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: TextStyles.font14RegularGrey.copyWith(
                  color: const Color(0xFF344054),
                  fontWeight: FontWeight.w500,
                ),
              ),
              SizedBox(height: 8.h),
              Text(message, style: TextStyles.font12RegularGrey),
            ],
          ),
        ),
      ),
    );
  }
}
