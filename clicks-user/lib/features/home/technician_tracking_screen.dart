import 'package:clicks_user/features/home/cancel_feedback.dart';
import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/routing/live_shared.dart';
import 'package:clicks_user/core/routing/app_motion.dart';
import 'package:clicks_user/core/helper/date_labels.dart';
import '../../core/config/public_config.dart';
import 'dart:async';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart' show kDebugMode, kIsWeb;
import 'package:clicks_user/core/constants/job_status_labels.dart';
import 'package:clicks_user/core/constants/map_style.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/helper/google_maps_loader.dart';
import 'package:clicks_user/core/helper/technician_location.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/services/session_resume.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/event_scope.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:flutter_polyline_points/flutter_polyline_points.dart';
import 'package:clicks_user/core/config/app_config.dart';
import 'package:clicks_user/core/l10n/l10n.dart';

import 'finding_technician_screen.dart';
import 'job_in_progress_screen.dart';
import 'job_cancel_api.dart';
import '../settings/ui/cubit/settings_cubit.dart';
import '../my_cars/cubit/my_cars_cubit.dart';
import 'rating_bottom_sheet.dart';
import 'tracking_motion.dart';

void _log(String msg) {
  if (kDebugMode) {
    // ignore: avoid_print
    print(msg);
  }
}

/// Arguments passed when navigating to [TechnicianTrackingScreen].
class TrackingArgs {
  final String jobId;
  final Map<String, dynamic> techInfo; // name, phone, photo, rating
  /// The job's own coordinates. Null when unknown — the ETA is then hidden
  /// rather than computed to a made-up central-Doha point (scenario 61).
  final double? customerLat;
  final double? customerLng;
  final String initialPhase; // 'assigned' | 'en_route' | 'arrived' | 'on_hold'
  final double? techLat;  // initial technician latitude
  final double? techLng;  // initial technician longitude
  /// Server cancel policy (`kind`: free | fee | contact_support | none).
  final Map<String, dynamic>? cancelPolicy;

  const TrackingArgs({
    required this.jobId,
    required this.techInfo,
    this.customerLat,
    this.customerLng,
    this.initialPhase = 'en_route',
    this.techLat,
    this.techLng,
    this.cancelPolicy,
  });
}

class TechnicianTrackingScreen extends StatefulWidget {
  final TrackingArgs args;
  const TechnicianTrackingScreen({super.key, required this.args});

  @override
  State<TechnicianTrackingScreen> createState() =>
      _TechnicianTrackingScreenState();
}

class _TechnicianTrackingScreenState extends State<TechnicianTrackingScreen>
    with TickerProviderStateMixin {
  GoogleMapController? _mapController;
  final DraggableScrollableController _sheetController =
      DraggableScrollableController();

  // Technician's live location
  LatLng? _techLocation;
  double _techHeading = 0;
  // Current phase: en_route → arrived → in_progress → completed
  late String _phase;
  Set<Marker> _markers = {};
  Set<Polyline> _polylines = {};

  // Custom van icon
  BitmapDescriptor? _vanIcon;

  // The van glides from one position fix to the next, at a steady speed, for
  // about as long as fixes are apart. While it moves only the map is redrawn
  // (through [_mapTick]), not the whole screen.
  AnimationController? _animController;

  /// The line the van is gliding along now, and the fix it leads to.
  GlidePath? _glide;
  LatLng? _glideTargetFix;
  final ValueNotifier<int> _mapTick = ValueNotifier<int>(0);
  DateTime _lastGlideFrameAt = DateTime(2000);
  DateTime _lastRouteTrimAt = DateTime(2000);
  DateTime? _lastGlideStartedAt;

  /// When the customer last touched the map. The camera leaves the map
  /// where they put it for a while after that.
  DateTime _lastMapTouchAt = DateTime(2000);

  // --- Location update throttling (20-second intervals) ---
  DateTime _lastLocationProcessedAt = DateTime(2000);
  static const _locationUpdateInterval = Duration(seconds: 5);
  Timer? _pendingLocationTimer;
  LatLng? _pendingTechLocation;

  // --- Route polyline from Directions API ---
  List<LatLng> _routePoints = [];
  bool _fetchingRoute = false;
  DateTime _routeFetchedAt = DateTime(2000);

  late Map<String, dynamic> _techInfo;
  Timer? _locationPollTimer;
  Timer? _staleTicker;
  int _pollTick = 0;
  bool _cancelling = false;
  bool _leaving = false;

  /// The customer's point: the job's coordinates (args, or loaded from the
  /// job). Null → no customer pin, no route line, no ETA (scenario 61).
  double? _custLat;
  double? _custLng;
  bool get _hasCustomerPoint => _custLat != null && _custLng != null;

  /// Server cancel policy for this job (scenario 63); null until known.
  Map<String, dynamic>? _cancelPolicy;

  /// Dispatch hold reason while the job is paused (scenario 49).
  String? _holdReason;

  /// When the technician's position was last reported (scenario 59).
  DateTime? _lastTechFixAt;
  late final DateTime _openedAt = DateTime.now();
  static const _staleAfter = Duration(seconds: 60);

  late final EventScope _scope = EventScope(jobId: widget.args.jobId);
  StreamSubscription<Map<String, dynamic>>? _syncSub;

  bool get _locationStale {
    final last = _lastTechFixAt ?? _openedAt;
    return DateTime.now().difference(last) > _staleAfter;
  }

  int get _staleMinutes {
    final last = _lastTechFixAt;
    if (last == null) return 0;
    return DateTime.now().difference(last).inMinutes;
  }

  String? get _policyKind => _cancelPolicy?['kind']?.toString();

  bool get _canCancelJob {
    final kind = _policyKind;
    if (kind != null) return kind == 'free' || kind == 'fee';
    return _phase == 'en_route' || _phase == 'arrived' || _phase == 'assigned';
  }

  bool get _cancelHasFee {
    final kind = _policyKind;
    if (kind != null) return kind == 'fee';
    return _phase == 'en_route' || _phase == 'arrived';
  }

  String get _cancelNote {
    if (!_cancelHasFee) return 'realtime.cancel_free_note'.tr();
    final amount = _cancelPolicy?['fee_amount'];
    if (amount is num && amount > 0) {
      return 'realtime.cancel_fee_amount'
          .tr(namedArgs: {'amount': amount.toStringAsFixed(2)});
    }
    return 'home.cancel_fee_note'.tr();
  }

  Future<void> _cancelJob() async {
    if (_cancelling || !_canCancelJob) return;
    final feeNote = '\n$_cancelNote';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('home.cancel_job'.tr()),
        content: Text('${'home.cancel_job_confirm'.tr()}$feeNote'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text('common.cancel'.tr()),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text('home.cancel_job'.tr()),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _cancelling = true);
    try {
      await JobCancelApi.cancelCustomer(
        jobId: widget.args.jobId,
        reason: 'changed_mind',
      );
      if (!mounted) return;
      AppSnackBars.successSnackBar('home.job_cancelled'.tr());
      context.offAllNamed(Routes.home);
    } catch (e) {
      if (!mounted) return;
      // Says why, with "Call us" one tap away when calling is the next step.
      showCancelError(e);
      setState(() => _cancelling = false);
      // The job may have moved on (started, put on hold, already cancelled):
      // show the screen it is really on.
      SessionSync.instance.resync(reason: 'cancel:refused', force: true);
    }
  }

  @override
  void initState() {
    super.initState();
    _phase = widget.args.initialPhase == 'accepted'
        ? 'assigned'
        : widget.args.initialPhase;
    _custLat = widget.args.customerLat;
    _custLng = widget.args.customerLng;
    _cancelPolicy = widget.args.cancelPolicy;
    _techInfo = Map<String, dynamic>.from(widget.args.techInfo);
    ActiveSessionScreen.enter(
      Routes.technicianTracking,
      widget.args.jobId,
      () => mounted && (ModalRoute.of(context)?.isCurrent ?? true),
      this,
    );
    // A resync (reconnect / resume) that finds this same job refreshes it.
    _syncSub = SessionSync.instance.updates.listen((_) {
      if (mounted) _refreshTechnicianFromServer();
    });
    _staleTicker = Timer.periodic(const Duration(seconds: 15), (_) {
      if (mounted) setState(() {});
    });
    // Set initial technician location from args (sent with enroute event)
    final (techLat, techLng) = TechnicianLocation.latLngFrom(widget.args.techInfo);
    if (techLat != null &&
        techLng != null &&
        widget.args.techLat == null &&
        widget.args.techLng == null) {
      _techLocation = LatLng(techLat, techLng);
    } else if (widget.args.techLat != null &&
        widget.args.techLng != null &&
        (widget.args.techLat != 0 || widget.args.techLng != 0)) {
      _techLocation = LatLng(widget.args.techLat!, widget.args.techLng!);
    }
    _loadVanIcon();
    _updateMarkers();
    // Fetch real driving route on init if en_route with known tech position
    if (_phase == 'en_route' && _techLocation != null) {
      _fetchRoute(_techLocation!);
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      context.read<SosCubit>().socketService.ensureConnected();
      _refreshTechnicianFromServer();
    });
    // Poll this job (not "the" active job — two cars, scenario 62): position
    // every 5 s while en route, and job_status in every phase so a missed
    // socket event cannot leave the screen behind (scenario 58).
    _locationPollTimer = Timer.periodic(
      const Duration(seconds: 5),
      (_) {
        if (!mounted) return;
        _pollTick++;
        if (_phase == 'en_route' || _pollTick % 3 == 0) {
          _refreshTechnicianFromServer();
        }
      },
    );
  }

  Future<void> _refreshTechnicianFromServer() async {
    try {
      final data = await SessionService.getJob(widget.args.jobId);
      final job = data?['job'];
      if (job is! Map || !mounted || _leaving) return;

      final policy = data?['cancel_policy'];
      if (policy is Map) _cancelPolicy = Map<String, dynamic>.from(policy);

      if (!_hasCustomerPoint) {
        final point = SessionResume.customerLatLng(job, context);
        if (point != null) {
          _custLat = point.$1;
          _custLng = point.$2;
        }
      }

      if (_applyServerStatus(Map<String, dynamic>.from(job))) return;

      final tech = job['assignedTechnician'];
      if (tech is! Map) {
        setState(() {});
        return;
      }

      final first = tech['firstName']?.toString() ?? '';
      final last = tech['lastName']?.toString() ?? '';
      final (lat, lng) = TechnicianLocation.latLngFrom(tech);
      final reportedAt = DateTime.tryParse(tech['lastLocationAt']?.toString() ?? '');
      if (reportedAt != null) {
        final local = reportedAt.toLocal();
        if (_lastTechFixAt == null || local.isAfter(_lastTechFixAt!)) {
          _lastTechFixAt = local;
        }
      }

      setState(() {
        _techInfo = {
          'name': '$first $last'.trim(),
          'phone': tech['phone']?.toString() ?? '',
          'photo': tech['profilePicture']?.toString() ?? '',
          'rating': _techInfo['rating'],
          if (lat != null) 'latitude': lat,
          if (lng != null) 'longitude': lng,
        };
      });

      if (lat != null && lng != null) {
        _applyTechnicianLocation(LatLng(lat, lng), fromPoll: true);
      }
    } catch (e) {
      _log('⚠️ refresh tech location: $e');
    }
  }

  /// Follow the job's server status. Returns true when the screen is leaving.
  bool _applyServerStatus(Map<String, dynamic> job) {
    final status = job['job_status']?.toString() ?? '';
    switch (status) {
      case 'assigned':
      case 'accepted':
      case 'en_route':
      case 'arrived':
        final next = SessionResume.trackingInitialPhase(
          status,
          SessionResume.resolveGaragePhase(job),
        );
        if (_phase != next) {
          setState(() {
            _phase = next;
            _holdReason = null;
          });
          _updateMarkers();
        }
        return false;
      case 'on_hold':
        setState(() {
          _phase = 'on_hold';
          _holdReason = job['hold_reason']?.toString();
        });
        return false;
      case 'pending':
        _openFindingTechnician(job['job_reference']?.toString() ?? '');
        return true;
      case 'cancelled':
        _leaveForHome('job_progress.job_cancelled'.tr());
        return true;
      case 'in_progress':
      case 'completed':
        _leaving = true;
        // In progress / completed (paid or not): the session routes it.
        SessionSync.instance.resync(reason: 'tracking:$status', force: true);
        Future<void>.delayed(const Duration(seconds: 2), () {
          if (mounted) _leaving = false;
        });
        return true;
    }
    return false;
  }

  void _openFindingTechnician(String jobReference) {
    if (_leaving || !mounted) return;
    _leaving = true;
    context.offNamed(
      Routes.findingTechnician,
      arguments: FindingTechnicianArgs(
        jobId: widget.args.jobId,
        jobReference: jobReference,
        latitude: _custLat,
        longitude: _custLng,
      ),
    );
  }

  void _leaveForHome(String message) {
    if (_leaving || !mounted) return;
    _leaving = true;
    AppSnackBars.errorSnackBar(message);
    context.offAllNamed(Routes.home);
  }

  void _applyTechnicianLocation(LatLng newPos, {bool fromPoll = false}) {
    if (_techLocation == null) {
      setState(() => _techLocation = newPos);
      _updateMarkers();
      if (_phase == 'en_route') _fetchRoute(newPos);
      _animateToTech();
      return;
    }

    final moved = Geolocator.distanceBetween(
          _techLocation!.latitude,
          _techLocation!.longitude,
          newPos.latitude,
          newPos.longitude,
        ) >
        25;

    if (!moved) return;

    if (fromPoll) {
      _pendingTechLocation = newPos;
      _processLocationUpdate();
    } else {
      _animateMarkerTo(newPos);
      _fetchRoute(newPos);
    }
  }

  /// The van's size on the map, in logical pixels.
  static const double _vanIconSize = 56;

  /// The van is drawn at the screen's own sharpness. It used to be a fixed
  /// 48-pixel image that the map stretched to about three times its size on
  /// today's phones, which made it look soft.
  Future<void> _loadVanIcon() async {
    try {
      final data = await rootBundle.load('assets/images/map_icon.png');
      final views = ui.PlatformDispatcher.instance.views;
      final ratio = views.isEmpty ? 3.0 : views.first.devicePixelRatio;
      final pixels = (_vanIconSize * ratio).round().clamp(48, 500);
      final codec = await ui.instantiateImageCodec(
        data.buffer.asUint8List(),
        targetWidth: pixels,
        targetHeight: pixels,
      );
      final frame = await codec.getNextFrame();
      final resizedBytes =
          await frame.image.toByteData(format: ui.ImageByteFormat.png);
      if (resizedBytes != null && mounted) {
        _vanIcon = BitmapDescriptor.bytes(
          resizedBytes.buffer.asUint8List(),
          width: _vanIconSize,
          height: _vanIconSize,
        );
        _updateMarkers();
      }
    } catch (e) {
      _log('⚠️ Van icon load error: $e');
    }
  }

  @override
  void dispose() {
    ActiveSessionScreen.leave(Routes.technicianTracking, widget.args.jobId, this);
    _syncSub?.cancel();
    _staleTicker?.cancel();
    _animController?.dispose();
    _mapTick.dispose();
    _pendingLocationTimer?.cancel();
    _locationPollTimer?.cancel();
    _mapController?.dispose();
    super.dispose();
  }

  /// Glides the van from where it is drawn now to [newPos].
  ///
  /// It moves at a steady speed for about as long as fixes are apart, so it
  /// arrives as the next fix does and does not stop and start. While it is on
  /// the route it follows the road, bends included; otherwise it goes
  /// straight. It faces the way it is travelling. A new fix that comes while
  /// it is moving carries on from the point it has reached.
  void _animateMarkerTo(LatLng newPos) {
    final from = _techLocation ?? newPos;
    final moving = _animController?.isAnimating ?? false;

    // The fix it is already heading for (the socket and the poll both
    // report it): nothing new.
    if (moving &&
        _glideTargetFix != null &&
        metersBetween(_glideTargetFix!, newPos) < 8) {
      return;
    }

    final now = DateTime.now();
    final sinceLast = _lastGlideStartedAt == null
        ? null
        : now.difference(_lastGlideStartedAt!);
    _lastGlideStartedAt = now;

    _animController?.dispose();
    _animController = null;

    // Too far to have been driven since the last fix (a long gap in
    // reports): place it there.
    if (metersBetween(from, newPos) > 1500) {
      _glide = null;
      _glideTargetFix = null;
      _techLocation = newPos;
      _updateMarkers();
      return;
    }

    final alongRoad =
        _phase == 'en_route' ? pathAlongRoute(_routePoints, from, newPos) : null;
    final path = GlidePath(alongRoad ?? [from, newPos]);
    _glide = path;
    _glideTargetFix = newPos;

    final controller = AnimationController(
      vsync: this,
      duration: glideDuration(sinceLast),
    );
    _animController = controller;
    controller.addListener(() => _onGlideFrame(controller));
    controller.addStatusListener((status) {
      if (status != AnimationStatus.completed || !mounted) return;
      _techLocation = path.points.last;
      // The whole screen once per fix: the arrival estimate follows.
      _updateMarkers();
    });
    controller.forward();
  }

  /// One step of the glide. Redraws the map alone, at most 30 times a second.
  void _onGlideFrame(AnimationController controller) {
    final path = _glide;
    if (path == null || !mounted) return;

    final now = DateTime.now();
    if (controller.value < 1 &&
        now.difference(_lastGlideFrameAt) < const Duration(milliseconds: 33)) {
      return;
    }
    _lastGlideFrameAt = now;

    final at = path.at(controller.value);
    _techLocation = at.point;
    // Turn towards the road's direction a part of the way each step, so a
    // corner is a short turn and not a snap. A van that has barely moved
    // keeps facing the way it was.
    if (at.bearing != null) {
      _techHeading = lerpHeading(_techHeading, at.bearing!, 0.22);
    }

    // The route line is cut back to the van a few times a second: it is the
    // costly part to send to the map.
    final trimRoute =
        now.difference(_lastRouteTrimAt) >= const Duration(milliseconds: 250);
    if (trimRoute) _lastRouteTrimAt = now;
    _markers = _buildMarkers();
    if (trimRoute) _polylines = _buildPolylines();
    _mapTick.value++;
  }

  /// Processes a buffered location update: glides the van there, refreshes
  /// the route if needed, and brings the camera back only if the van has
  /// left the view.
  void _processLocationUpdate() {
    if (_pendingTechLocation == null) return;
    _lastLocationProcessedAt = DateTime.now();

    final newPos = _pendingTechLocation!;
    _pendingTechLocation = null;

    if (_techLocation == null) {
      _techLocation = newPos;
      _updateMarkers();
      if (_phase == 'en_route') _fetchRoute(newPos);
      _animateToTech();
      return;
    }

    _animateMarkerTo(newPos);
    _fetchRoute(newPos);
    _keepInView(newPos);
  }

  /// Fetches the real driving route from the Google Directions API.
  ///
  /// The route is kept while the van stays on it: asking again on every fix
  /// redrew the line every few seconds for the same answer. It is asked for
  /// again when the van leaves the line, or once a minute.
  Future<void> _fetchRoute(LatLng techPos) async {
    if (_fetchingRoute || !_hasCustomerPoint) return;
    if (_routePoints.length >= 2 &&
        DateTime.now().difference(_routeFetchedAt) <
            const Duration(seconds: 60) &&
        nearestOnRoute(_routePoints, techPos).meters < 60) {
      return;
    }
    _fetchingRoute = true;

    try {
      final polylinePoints = PolylinePoints();
      final result = await polylinePoints.getRouteBetweenCoordinates(
        googleApiKey: AppConfig.googleMapsApiKey,
        request: PolylineRequest(
          origin: PointLatLng(techPos.latitude, techPos.longitude),
          destination: PointLatLng(_custLat!, _custLng!),
          mode: TravelMode.driving,
        ),
      );

      if (result.points.isNotEmpty && mounted) {
        _routePoints = result.points
            .map((p) => LatLng(p.latitude, p.longitude))
            .toList();
        _routeFetchedAt = DateTime.now();
        _updateMarkers();
      }
    } catch (e) {
      _log('⚠️ Route fetch error: $e');
    } finally {
      _fetchingRoute = false;
    }
  }

  Set<Marker> _buildMarkers() {
    final markers = <Marker>{};

    // Customer location marker (red pin) — only for a real point.
    if (_hasCustomerPoint) {
      markers.add(
        Marker(
          markerId: const MarkerId('customer'),
          position: LatLng(_custLat!, _custLng!),
          icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueRed),
          infoWindow: InfoWindow(title: 'tracking.your_location'.tr()),
        ),
      );
    }

    // Technician location marker (van icon with heading rotation)
    if (_techLocation != null) {
      markers.add(
        Marker(
          markerId: const MarkerId('technician'),
          position: _techLocation!,
          rotation: _techHeading,
          anchor: const Offset(0.5, 0.5),
          flat: true,
          icon: _vanIcon ?? BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueOrange),
          infoWindow: InfoWindow(
              title: _techInfo['name']?.toString().trim().isNotEmpty == true
                  ? _techInfo['name'].toString()
                  : 'job_progress.technician'.tr()),
        ),
      );
    }
    return markers;
  }

  /// The route line, from the van to the customer: what is still ahead.
  Set<Polyline> _buildPolylines() {
    if (_techLocation == null || _phase != 'en_route' || !_hasCustomerPoint) {
      return {};
    }
    final customer = LatLng(_custLat!, _custLng!);
    final routePoints = _routePoints.length >= 2
        ? remainingRoute(_routePoints, _techLocation!)
        : [_techLocation!, customer];
    return {
      Polyline(
        polylineId: const PolylineId('route'),
        points: routePoints,
        color: const Color(0xFF8B1A1B),
        width: 5,
        jointType: JointType.round,
        startCap: Cap.roundCap,
        endCap: Cap.roundCap,
      ),
    };
  }

  void _updateMarkers() {
    if (!mounted) return;
    setState(() {
      _markers = _buildMarkers();
      _polylines = _buildPolylines();
    });
    _mapTick.value++;
  }

  /// Brings the camera back when the van has reached the edge of what is
  /// shown, or left it. Refitting on every fix made the map jump every few
  /// seconds; this leaves it still while the van is comfortably in view, and
  /// leaves it where the customer put it for a while after they touch it.
  Future<void> _keepInView(LatLng tech) async {
    final controller = _mapController;
    if (controller == null) return;
    if (DateTime.now().difference(_lastMapTouchAt) < const Duration(seconds: 20)) {
      return;
    }
    try {
      final view = await controller.getVisibleRegion();
      if (!mounted) return;
      final latPad = (view.northeast.latitude - view.southwest.latitude) * 0.12;
      final lngPad = (view.northeast.longitude - view.southwest.longitude) * 0.12;
      final comfortable = LatLngBounds(
        southwest: LatLng(view.southwest.latitude + latPad, view.southwest.longitude + lngPad),
        northeast: LatLng(view.northeast.latitude - latPad, view.northeast.longitude - lngPad),
      );
      final customerShown =
          !_hasCustomerPoint || view.contains(LatLng(_custLat!, _custLng!));
      if (!comfortable.contains(tech) || !customerShown) _animateToTech();
    } catch (_) {
      // The map is not ready or is being disposed: nothing to move.
    }
  }

  void _animateToTech() {
    if (_techLocation != null && _mapController != null && !_hasCustomerPoint) {
      _mapController!.animateCamera(CameraUpdate.newLatLngZoom(_techLocation!, 14));
      return;
    }
    if (_techLocation != null && _mapController != null) {
      final custLat = _custLat!;
      final custLng = _custLng!;
      _mapController!.animateCamera(
        CameraUpdate.newLatLngBounds(
          LatLngBounds(
            southwest: LatLng(
              _techLocation!.latitude < custLat ? _techLocation!.latitude : custLat,
              _techLocation!.longitude < custLng ? _techLocation!.longitude : custLng,
            ),
            northeast: LatLng(
              _techLocation!.latitude > custLat ? _techLocation!.latitude : custLat,
              _techLocation!.longitude > custLng ? _techLocation!.longitude : custLng,
            ),
          ),
          80,
        ),
      );
    }
  }

  void _callDispatch() async {
    await PublicConfig.callSupport();
  }

  void _callTechnician() async {
    // Read the refreshed technician first: the navigation args are frozen at
    // push time and are empty whenever the assignment event was missed.
    final live = _techInfo['phone']?.toString().trim() ?? '';
    final fromArgs = widget.args.techInfo['phone']?.toString().trim() ?? '';
    final phone = live.isNotEmpty ? live : fromArgs;
    if (phone.isEmpty) {
      AppSnackBars.errorSnackBar('tracking.technician_phone_unavailable'.tr());
      return;
    }
    final uri = Uri.parse('tel:$phone');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri);
    } else {
      AppSnackBars.errorSnackBar('tracking.call_failed'.tr());
    }
  }

  // ---------- Banner text per phase ----------
  String get _bannerText {
    switch (_phase) {
      case 'assigned':
        return 'realtime.assigned_banner'.tr();
      case 'returning':
        return 'home.garage_returning_title'.tr();
      case 'on_hold':
        final reason = _holdReason?.trim() ?? '';
        return reason.isEmpty
            ? 'realtime.on_hold_banner'.tr()
            : 'realtime.on_hold_reason'.tr(namedArgs: {'reason': reason});
      case 'en_route':
        return 'home.sit_tight'.tr();
      case 'arrived':
        return 'tracking.arrived'.tr();
      case 'in_progress':
        return 'home.job_in_progress'.tr();
      default:
        return 'tracking.tracking'.tr();
    }
  }

  String get _statusLabel => JobStatusLabels.labelFor(_phase);

  /// Straight-line ETA at ~40 km/h, labelled approximate. Null — hidden —
  /// without a real customer point (61) or with a stale position (59).
  int? get _etaMinutes {
    if (_techLocation == null || !_hasCustomerPoint || _locationStale) return null;
    final distanceMeters = Geolocator.distanceBetween(
      _techLocation!.latitude,
      _techLocation!.longitude,
      _custLat!,
      _custLng!,
    );
    final distanceKm = distanceMeters / 1000;
    return (distanceKm / 40 * 60).ceil().clamp(1, 999);
  }

  String _monthName(int m) => shortMonthName(m);

  String _formatTime(DateTime dt) => formatClock(dt);

  Widget _buildMap() {
    if (kIsWeb && !isGoogleMapsAvailable) {
      return ColoredBox(
        color: const Color(0xFFE8E8E8),
        child: Center(
          child: Text(
            'tracking.map_unavailable'.tr(),
            style: TextStyle(color: Colors.grey.shade600, fontSize: 16),
          ),
        ),
      );
    }

    return Listener(
      onPointerDown: (_) => _lastMapTouchAt = DateTime.now(),
      child: ValueListenableBuilder<int>(
        valueListenable: _mapTick,
        builder: (_, __, ___) => _googleMap(),
      ),
    );
  }

  Widget _googleMap() {
    final media = MediaQuery.of(context);
    return GoogleMap(
      // The banner covers the top of the map and the panel its lower part.
      // Telling the map makes "show the van and the customer" mean the part
      // that can be seen: the customer's pin used to sit under the panel.
      padding: EdgeInsets.only(
        top: media.viewPadding.top + 96,
        bottom: media.size.height * 0.42,
      ),
      initialCameraPosition: CameraPosition(
        // The job's point, else the technician; only the camera falls back
        // to the centre of the country the app is in — never the ETA.
        target: _hasCustomerPoint
            ? LatLng(_custLat!, _custLng!)
            : _techLocation ??
                LatLng(PublicConfig.market.mapLat, PublicConfig.market.mapLng),
        zoom: 14,
      ),
      markers: _markers,
      polylines: _polylines,
      myLocationEnabled: false,
      zoomControlsEnabled: false,
      mapToolbarEnabled: false,
      style: kMapStyle,
      onMapCreated: (controller) {
        _mapController = controller;
        Future.delayed(const Duration(milliseconds: 300), () {
          if (mounted) _animateToTech();
        });
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: BlocListener<SosCubit, SosState>(
        // Only this job's events (two live jobs, scenario 62).
        listenWhen: (_, state) => _scope.matchesState(state),
        listener: (context, state) {
          if (_leaving) return;
          if (state is LocationUpdated) {
            _lastTechFixAt = state.at ?? DateTime.now();
            // Buffer location and throttle to 20-second intervals
            _pendingTechLocation = LatLng(state.latitude, state.longitude);

            final now = DateTime.now();
            final elapsed = now.difference(_lastLocationProcessedAt);

            if (_techLocation == null || elapsed >= _locationUpdateInterval) {
              // First fix or enough time has passed — process now
              _pendingLocationTimer?.cancel();
              _processLocationUpdate();
            } else {
              // Schedule processing at the next 20s boundary
              _pendingLocationTimer?.cancel();
              final remaining = _locationUpdateInterval - elapsed;
              _pendingLocationTimer = Timer(remaining, () {
                if (_pendingTechLocation != null && mounted) {
                  _processLocationUpdate();
                }
              });
            }
          } else if (state is TechnicianAssigned) {
            // Dispatch reassigned the job (scenario 47): new technician, back
            // to the assigned phase, old pin dropped, details reloaded.
            setState(() {
              _phase = 'assigned';
              _holdReason = null;
              // The old technician's van stops where it is and is removed.
              _animController?.stop();
              _glide = null;
              _glideTargetFix = null;
              _lastGlideStartedAt = null;
              _techLocation = null;
              _routePoints = [];
              _lastTechFixAt = null;
              _techInfo = Map<String, dynamic>.from(state.technicianInfo);
            });
            _updateMarkers();
            _refreshTechnicianFromServer();
            AppSnackBars.successSnackBar('realtime.new_technician'.tr());
          } else if (state is TechnicianAccepted) {
            if (state.technicianInfo.isNotEmpty) {
              setState(() => _techInfo = {..._techInfo, ...state.technicianInfo});
            }
          } else if (state is TechnicianEnRoute) {
            setState(() {
              _phase = 'en_route';
              _holdReason = null;
              if (state.technicianInfo.isNotEmpty) {
                _techInfo = {..._techInfo, ...state.technicianInfo};
              }
            });
            _refreshTechnicianFromServer();
          } else if (state is JobReassigning) {
            // The technician handed the job back (scenario 46).
            AppSnackBars.errorSnackBar('realtime.finding_another'.tr());
            _openFindingTechnician('');
          } else if (state is JobOnHold) {
            setState(() {
              _phase = 'on_hold';
              _holdReason = state.reason;
            });
            _updateMarkers();
          } else if (state is JobResumed) {
            setState(() {
              _phase = SessionResume.trackingInitialPhase(state.jobStatus, null);
              _holdReason = null;
            });
            AppSnackBars.successSnackBar('realtime.resumed'.tr());
            _refreshTechnicianFromServer();
          } else if (state is TechnicianArrived) {
            setState(() => _phase = 'arrived');
            _updateMarkers();
            AppSnackBars.successSnackBar('tracking.arrived'.tr());
          } else if (state is JobStarted) {
            // Navigate to the job in progress screen
            final car = context.read<MyCarsCubit>().selectedCar;

            // Format date/time
            String dateText = '';
            if (state.dateTime != null) {
              try {
                final dt = DateTime.parse(state.dateTime!).toLocal();
                dateText = '${_monthName(dt.month)} ${dt.day}, ${dt.year} - ${_formatTime(dt)}';
              } catch (_) {}
            }
            if (dateText.isEmpty) {
              final now = DateTime.now();
              dateText = '${_monthName(now.month)} ${now.day}, ${now.year} - ${_formatTime(now)}';
            }

            // Format estimate time
            String estimateText = '';
            if (state.estimateTimeMinutes != null && state.estimateTimeMinutes! > 0) {
              final mins = state.estimateTimeMinutes!;
              estimateText = formatDurationMinutes(mins);
            }

            context.offNamed(
              Routes.jobInProgress,
              arguments: JobProgressArgs(
                userName:
                    context.read<SettingsCubit>().profile?.firstName ?? '',
                bannerTitle: 'home.job_in_progress'.tr(),
                bannerBody:
                    'job_progress.banner_body'.tr(),
                serviceTitle: state.issue,
                jobId: widget.args.jobId,
                dateText: dateText,
                estimatedTime: estimateText,
                statusPillText: JobStatusLabels.labelFor('in_progress'),
                technicianName: widget.args.techInfo['name'] ?? '',
                technicianPhone: widget.args.techInfo['phone'] ?? '',
                technicianAvatarUrl: widget.args.techInfo['photo'] ?? '',
                vehicleName:
                    '${car?.vehicleMake?.makeName ?? ""} ${car?.year ?? ""} ${car?.vehicleModel?.modelName ?? ""}',
                vehicleCode: car?.plateNumber ?? '',
                onCallDispatch: _callDispatch,
                onCallTechnician: _callTechnician,
              ),
            );
          } else if (state is JobCompleted) {
            if (state.paymentStatus == 'paid') {
              _showRatingSheet(state);
            } else {
              // Unpaid (e.g. completed by dispatch): the session routes it
              // to payment — rating is for paid jobs only (scenario 76).
              SessionSync.instance.resync(reason: 'completed', force: true);
            }
          } else if (state is JobCancelled) {
            _leaveForHome(state.cancelledBy == 'admin'
                ? 'realtime.job_cancelled_by_team'.tr()
                : 'job_progress.job_cancelled'.tr());
          } else if (state is JobAtGarage) {
            AppSnackBars.successSnackBar('home.garage_card_title'.tr());
          } else if (state is JobGarageReady) {
            AppSnackBars.successSnackBar('home.garage_returning_title'.tr());
          }
        },
        child: Stack(
          children: [
            // --------- Map ---------
            _buildMap(),

            // --------- Top banner (extends to screen top) ---------
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              child: Container(
                padding:
                    EdgeInsets.only(
                      left: 16,
                      right: 16,
                      bottom: 14,
                      top: MediaQuery.of(context).padding.top + 14,
                    ),
                decoration: const BoxDecoration(
                  color: Color(0xFF8B1A1B),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        _bannerText,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    if (_canCancelJob)
                      Padding(
                        padding: const EdgeInsetsDirectional.only(end: 8),
                        child: TextButton(
                          onPressed: _cancelJob,
                          child: Text(
                            _cancelHasFee
                                ? 'home.cancel_job_fee'.tr()
                                : 'home.cancel_job'.tr(),
                            style: const TextStyle(color: Colors.white),
                          ),
                        ),
                      ),
                    GestureDetector(
                      onTap: () => Navigator.of(context).maybePop(),
                      child: Container(
                        width: 30,
                        height: 30,
                        decoration: BoxDecoration(
                          color: Colors.white.withValues(alpha: 0.2),
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(Icons.close,
                            color: Colors.white, size: 16),
                      ),
                    ),
                  ],
                ),
              ),
            ),

            // --------- Bottom sheet ---------
            DraggableScrollableSheet(
              initialChildSize: 0.42,
              minChildSize: 0.15,
              maxChildSize: 0.55,
              // Follows the finger, then settles on the nearest of its three
              // heights carrying the release velocity, instead of stopping
              // wherever it was let go.
              snap: true,
              snapSizes: const [0.42],
              controller: _sheetController,
              builder: (context, scrollController) {
                return Container(
                  decoration: const BoxDecoration(
                    color: Colors.white,
                    borderRadius:
                        BorderRadius.vertical(top: Radius.circular(20)),
                    boxShadow: [
                      BoxShadow(
                        color: Color(0x22000000),
                        blurRadius: 20,
                        offset: Offset(0, -4),
                      ),
                    ],
                  ),
                  child: ListView(
                    controller: scrollController,
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    children: [
                      // Handle
                      Center(
                        child: Container(
                          margin: const EdgeInsets.only(top: 10, bottom: 16),
                          width: 40,
                          height: 6,
                          decoration: BoxDecoration(
                            color: const Color(0xFFD0D5DD),
                            borderRadius: BorderRadius.circular(3),
                          ),
                        ),
                      ),

                      // Status label with ETA inline
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              _statusLabel,
                              style: const TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                color: Color(0xFF111827),
                              ),
                            ),
                          ),
                          // ETA pill: en route, real customer point, fresh
                          // position (scenarios 59, 61).
                          if (_phase == 'en_route' && _etaMinutes != null)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 14, vertical: 6),
                              decoration: BoxDecoration(
                                color: const Color(0xFF00A651),
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Text(
                                'realtime.eta_approx'.tr(
                                    namedArgs: {'minutes': '$_etaMinutes'}),
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: Colors.white,
                                ),
                              ),
                            )
                          else if (_phase == 'en_route' && _locationStale)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 10, vertical: 6),
                              decoration: BoxDecoration(
                                color: const Color(0xFFF2F4F7),
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Text(
                                _lastTechFixAt == null
                                    ? 'realtime.location_stale_now'.tr()
                                    : 'realtime.location_stale'.tr(
                                        namedArgs: {'minutes': '${_staleMinutes < 1 ? 1 : _staleMinutes}'}),
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w500,
                                  color: Color(0xFF475467),
                                ),
                              ),
                            ),
                        ],
                      ),

                      const SizedBox(height: 8),
                      const Divider(color: Color(0xFFE5E7EB)),
                      const SizedBox(height: 8),

                      // Technician card
                      _TechnicianCard(
                        name: _techInfo['name']?.toString().trim().isNotEmpty == true
                            ? _techInfo['name'].toString()
                            : 'job_progress.technician'.tr(),
                        phone: _techInfo['phone']?.toString() ?? '',
                        photoUrl: _techInfo['photo']?.toString() ?? '',
                        rating: _parseDouble(_techInfo['rating']),
                        onCallTechnician: _callTechnician,
                      ),

                      const SizedBox(height: 12),

                      // Call dispatch row
                      InkWell(
                        onTap: _callDispatch,
                        borderRadius: BorderRadius.circular(22),
                        child: Row(
                          children: [
                            Container(
                              width: 44,
                              height: 44,
                              decoration: const BoxDecoration(
                                color: Color(0xFFF2F4F7),
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(Icons.phone,
                                  color: Color(0xFF344054), size: 20),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Text(
                                'tracking.call_dispatch_help'.tr(),
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w500,
                                  color: Color(0xFF667085),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),

                      const SizedBox(height: 16),

                      const SizedBox(height: 24),
                    ],
                  ),
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  void _showRatingSheet(JobCompleted state) {
    showModalBottomSheet(
      sheetAnimationStyle: AppMotion.sheet,
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      isDismissible: false,
      enableDrag: false,
      builder: (_) => RatingBottomSheet(
        technicianName: (_techInfo['name'] ?? widget.args.techInfo['name'] ?? '').toString(),
        technicianPhotoUrl: (_techInfo['photo'] ?? widget.args.techInfo['photo'] ?? '').toString(),
        jobId: widget.args.jobId,
        onSubmitted: () {
          Navigator.of(context).pop(); // close sheet
          AppSnackBars.successSnackBar('job_progress.thank_you_review'.tr());
          context.offAllNamed(Routes.home);
        },
        onSkipped: () {
          Navigator.of(context).pop();
          context.offAllNamed(Routes.home);
        },
      ),
    );
  }

  double _parseDouble(dynamic v) {
    if (v == null) return 0;
    if (v is double) return v;
    if (v is int) return v.toDouble();
    return double.tryParse(v.toString()) ?? 0;
  }
}

// ---------- Technician Card ----------
class _TechnicianCard extends StatelessWidget {
  final String name;
  final String phone;
  final String photoUrl;
  final double rating;
  final VoidCallback onCallTechnician;

  const _TechnicianCard({
    required this.name,
    required this.phone,
    required this.photoUrl,
    required this.rating,
    required this.onCallTechnician,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        // Avatar — the same technician carries over to the next phase.
        LiveShared(
          tag: LiveShared.technician,
          child: CircleAvatar(
            radius: 32,
            backgroundColor: const Color(0xFFE5E7EB),
            backgroundImage:
                photoUrl.isNotEmpty ? NetworkImage(photoUrl) : null,
            child: photoUrl.isEmpty
                ? const Icon(Icons.person, color: Colors.grey)
                : null,
          ),
        ),
        const SizedBox(width: 14),

        // Info
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Name
              Row(
                children: [
                  const Icon(Icons.person_outline,
                      size: 18, color: Color(0xFF6B7280)),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      name,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF111827),
                      ),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),

              // Phone
              GestureDetector(
                onTap: onCallTechnician,
                child: Row(
                  children: [
                    const Icon(Icons.phone,
                        size: 18, color: Color(0xFF6B7280)),
                    const SizedBox(width: 6),
                    Text(
                      ltrText(phone),
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                        color: Color(0xFF111827),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 6),

              // Rating — always show, default 5 if no reviews yet
              Row(
                children: [
                  Text(
                    localDigits(
                      '${(rating > 0 ? rating : 5.0).toStringAsFixed(1)}/5',
                    ),
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF111827),
                    ),
                  ),
                  const SizedBox(width: 6),
                  ...List.generate(5, (i) {
                    final effectiveRating = rating > 0 ? rating : 5.0;
                    return Icon(
                      i < effectiveRating.round()
                          ? Icons.star
                          : Icons.star_border,
                      size: 18,
                      color: const Color(0xFFF59E0B),
                    );
                  }),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}
