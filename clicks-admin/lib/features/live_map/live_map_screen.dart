import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/components/app_list.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/config/app_config.dart';
import '../../core/map/country_map_center.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'live_map_utils.dart';

/// Technicians on a map (or a list), live — mirrors LiveMap.jsx.
///
/// The live connection carries the moves (technicianLocationBatch / Stale /
/// Online / Offline); the REST snapshot keeps it honest: every 20 s while
/// the connection is up, every 8 s once it has been down 10 s. The sheet's
/// heading shows the connection and how many technicians are disconnected;
/// the Technician and Vehicle lists narrow the map to one of them.
///
/// The look (design version 1, chosen 5 Dec 2026): the map fills the page,
/// the search and the chips float over it as white rounded pieces, and a
/// white sheet that can be dragged up lists the technicians shown. The list
/// button swaps the map for the same list over the whole page.
class LiveMapScreen extends StatefulWidget {
  const LiveMapScreen({super.key, this.focusTechId});

  /// Opened from a job (the website's `/live-map?tech=`): show only this
  /// technician, centred.
  final String? focusTechId;

  @override
  State<LiveMapScreen> createState() => _LiveMapScreenState();
}

class _LiveMapScreenState extends State<LiveMapScreen>
    with WidgetsBindingObserver {
  /// Where the map opens: the centre of the country the app works in.
  LatLng _start = CountryMapCenter.now();

  final Map<String, Map<String, dynamic>> _techById = {};

  /// id → when we were told the technician went Offline.
  final Map<String, DateTime> _recentlyOffline = {};
  Set<String> _apiIds = {};
  bool _sawRest = false;

  GoogleMapController? _mapController;
  BitmapDescriptor? _markerIcon;

  /// True while [_markerIcon] is the van picture (not the plugin's pin).
  bool _vanIcon = false;
  String _filter = 'all';
  String _search = '';
  String? _techFilter;
  String? _vehicleFilter;
  bool _focused = false;
  bool _loadFailed = false;
  bool _loading = true;
  bool _paused = false;
  late bool _showList = AppConfig.googleMapsApiKey.isEmpty;

  /// Height of the floating search, chips and notices at the top: the
  /// sheet stops below them and the map keeps them clear.
  double _controlsHeight = 110;

  /// Kept between builds: a new list on every build would make the sheet
  /// snap again each time.
  List<double> _snapSizes = const [];

  late bool _connected = AdminSocketService.instance.isConnected;
  DateTime? _socketDownSince;
  DateTime _lastResync = DateTime.fromMillisecondsSinceEpoch(0);

  Timer? _pollTimer;
  int _pollEveryMs = 0;
  Timer? _tick;
  StreamSubscription? _liveSub;
  StreamSubscription? _connSub;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (!_connected) _socketDownSince = DateTime.now();
    final focus = widget.focusTechId?.trim() ?? '';
    if (focus.isNotEmpty) _techFilter = focus;
    _loadMarkerIcon();
    _loadCountryCentre();
    _pollRest();
    AdminSocketService.instance.joinLiveMap();
    _liveSub = AdminSocketService.instance.liveMap.listen(_onLive);
    _connSub = AdminSocketService.instance.connection.listen(_onConnection);
    // "Last seen" ages, the fallback banner appears, ghosts are pruned.
    _tick = Timer.periodic(const Duration(seconds: 10), (_) => _onTick());
  }

  /// Read once per visit: when the centre arrives after the map opened, the
  /// map moves there once, unless it was opened on a technician.
  Future<void> _loadCountryCentre() async {
    final centre = await CountryMapCenter.load();
    if (!mounted || centre == _start) return;
    _start = centre;
    final onTech = (widget.focusTechId?.trim() ?? '').isNotEmpty;
    if (!onTech) _mapController?.moveCamera(CameraUpdate.newLatLng(centre));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _pollTimer?.cancel();
    _tick?.cancel();
    _liveSub?.cancel();
    _connSub?.cancel();
    AdminSocketService.instance.leaveLiveMap();
    _mapController?.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // No polling while the phone is in a pocket.
    if (state == AppLifecycleState.resumed) {
      _paused = false;
      _pollRest();
    } else if (state == AppLifecycleState.paused) {
      _paused = true;
      _pollTimer?.cancel();
    }
  }

  bool get _restFallback =>
      !_connected &&
      _socketDownSince != null &&
      DateTime.now().difference(_socketDownSince!).inMilliseconds >=
          socketDownPollMs;

  void _scheduleNextPoll() {
    _pollTimer?.cancel();
    if (_paused) return;
    _pollEveryMs = _restFallback ? restPollMs : restResyncMs;
    _pollTimer = Timer(Duration(milliseconds: _pollEveryMs), _pollRest);
  }

  void _onConnection(bool up) {
    if (!mounted) return;
    setState(() {
      _connected = up;
      if (up) {
        _socketDownSince = null;
      } else {
        _socketDownSince ??= DateTime.now();
      }
    });
    // Back on line: re-read at once (events may have been missed).
    if (up) _requestResync();
    _scheduleNextPoll();
  }

  void _onTick() {
    if (!mounted || _paused) return;
    if (_sawRest) {
      _techById.removeWhere(
        (id, t) => !_apiIds.contains(id) && !isSocketOnlyPreserved(t, _apiIds),
      );
    }
    // The fallback poll starts once the connection has been down 10 s.
    if (_restFallback &&
        _pollEveryMs != restPollMs &&
        (_pollTimer?.isActive ?? false)) {
      _scheduleNextPoll();
    }
    setState(() {});
  }

  /// Re-read REST now, at most once every 5 s.
  void _requestResync() {
    final now = DateTime.now();
    if (now.difference(_lastResync).inMilliseconds < 5000) return;
    _lastResync = now;
    _pollRest();
  }

  Future<void> _loadMarkerIcon() async {
    try {
      // The van fills only the middle third of this image; the website
      // draws it at 120 px. ImageConfiguration.size is ignored by the plugin
      // (the van came out a few pixels wide): give the size in logical
      // pixels instead.
      _markerIcon = await BitmapDescriptor.asset(
        ImageConfiguration.empty,
        'assets/icons/map_icon.png',
        width: 108,
        height: 108,
      );
      _vanIcon = true;
    } catch (_) {
      _markerIcon = BitmapDescriptor.defaultMarkerWithHue(
        BitmapDescriptor.hueRed,
      );
    }
    if (mounted) setState(() {});
  }

  Future<void> _pollRest() async {
    _pollTimer?.cancel();
    final res = await DioHelper.getData(url: EndPoints.techniciansLiveMap);
    if (!mounted) return;
    if (DioHelper.isOk(res) && res.data is Map) {
      final list = (res.data as Map)['technicians'];
      final apiIds = <String>{};
      final now = DateTime.now();
      _recentlyOffline.removeWhere((_, at) => !isOfflineEcho(at, now));
      if (list is List) {
        for (final raw in list) {
          if (raw is! Map) continue;
          final tech = Map<String, dynamic>.from(raw);
          final id = (tech['_id'] ?? tech['id'] ?? '').toString();
          if (id.isEmpty) continue;
          // A snapshot taken before the Offline event still lists them.
          if (isOfflineEcho(_recentlyOffline[id], now)) continue;
          apiIds.add(id);
          _techById[id] = mergeApiTechnicianWithSocketState(
            tech,
            _techById[id],
          );
        }
      }
      // Keep socket-only arrivals for a while (they reach the REST snapshot
      // a moment later).
      _techById.removeWhere(
        (id, t) => !apiIds.contains(id) && !isSocketOnlyPreserved(t, apiIds),
      );
      _apiIds = apiIds;
      _sawRest = true;
      setState(() {
        _loading = false;
        _loadFailed = false;
      });
      _applyFocus();
      _dropMissingFilters();
    } else {
      setState(() {
        _loading = false;
        _loadFailed = true;
      });
    }
    _scheduleNextPoll();
  }

  /// A filter pinned to a technician (or vehicle) no longer on the map is
  /// dropped, so the map never sits blank with no way out.
  void _dropMissingFilters() {
    final working = _techById.values.where(isWorkingTech).toList();
    if (_techFilter != null &&
        !working.any((t) => t['_id'].toString() == _techFilter)) {
      setState(() => _techFilter = null);
    }
    if (_vehicleFilter != null &&
        !vehiclesOf(working).any((v) => v.id == _vehicleFilter)) {
      setState(() => _vehicleFilter = null);
    }
  }

  void _applyFocus() {
    final id = widget.focusTechId?.trim() ?? '';
    if (_focused || id.isEmpty) return;
    final tech = _techById[id];
    if (tech == null || !hasUsableLocation(tech)) return;
    _focused = _center(tech);
  }

  /// Pans the map to a technician; false when there is no map yet.
  bool _center(Map<String, dynamic> tech) {
    final c = _mapController;
    if (c == null || !hasUsableLocation(tech)) return false;
    final loc = tech['location'] as Map;
    c.animateCamera(
      CameraUpdate.newLatLngZoom(
        LatLng(
          (loc['latitude'] as num).toDouble(),
          (loc['longitude'] as num).toDouble(),
        ),
        15,
      ),
    );
    return true;
  }

  void _onLive(LiveMapSocketEvent e) {
    final raw =
        e.raw is List &&
                (e.raw as List).isNotEmpty &&
                e.kind != LiveMapEventKind.batch
            ? (e.raw as List).first
            : e.raw;
    switch (e.kind) {
      case LiveMapEventKind.batch:
        final updates =
            raw is Map ? raw['updates'] : (raw is List ? raw : null);
        if (updates is List) {
          for (final u in updates) {
            if (u is Map) _applyLocation(Map<String, dynamic>.from(u));
          }
        }
      case LiveMapEventKind.update:
        if (raw is Map) _applyLocation(Map<String, dynamic>.from(raw));
      case LiveMapEventKind.stale:
        final id = _idOf(raw);
        if (id != null && _techById.containsKey(id)) {
          _patch(id, {'locationStale': true, 'presenceStale': true});
        }
      case LiveMapEventKind.online:
        if (raw is Map) {
          final data = Map<String, dynamic>.from(raw);
          final id = _idOf(data);
          final status = (data['currentStatus'] ?? 'Online').toString();
          // Offline presence is handled by the Offline event.
          if (id != null && (status == 'Online' || status == 'On Job')) {
            _recentlyOffline.remove(id);
            data.remove('technician_id');
            _patch(id, {
              ...data,
              'currentStatus': status,
              '_socketPresenceAt': DateTime.now().toUtc().toIso8601String(),
            });
          }
        }
      case LiveMapEventKind.offline:
        final id = _idOf(raw);
        if (id != null) {
          _recentlyOffline[id] = DateTime.now();
          _techById.remove(id);
        }
    }
    if (mounted) setState(() {});
  }

  String? _idOf(dynamic raw) {
    if (raw is! Map) return null;
    final id = (raw['technician_id'] ?? raw['_id'] ?? '').toString();
    return id.isEmpty ? null : id;
  }

  void _applyLocation(Map<String, dynamic> data) {
    final id = _idOf(data);
    if (id == null) return;
    // A move for someone we do not have: our list is behind. The move
    // carries no name or status, so ask REST for the full row.
    if (!_techById.containsKey(id)) {
      _requestResync();
      return;
    }
    _patch(id, buildLocationPatch(data));
  }

  void _patch(String id, Map<String, dynamic> patch) {
    final existing = _techById[id] ?? {'_id': id};
    _techById[id] = {...existing, ...patch, '_id': id};
  }

  bool _matchesStatus(Map<String, dynamic> t) {
    final status = t['currentStatus']?.toString();
    if (_filter == 'online') return status == 'Online';
    if (_filter == 'on_job') return status == 'On Job';
    return isWorkingTech(t);
  }

  bool _matchesSearch(Map<String, dynamic> t) {
    if (_search.isEmpty) return true;
    final q = _search.toLowerCase();
    return _name(t).toLowerCase().contains(q) ||
        (t['phone'] ?? '').toString().toLowerCase().contains(q);
  }

  /// Working technicians matching the search and status chip (the lists).
  List<Map<String, dynamic>> get _searched {
    final list =
        _techById.values
            .where((t) => _matchesStatus(t) && _matchesSearch(t))
            .toList()
          ..sort((a, b) => _name(a).compareTo(_name(b)));
    return list;
  }

  /// What the map shows: the searched list, narrowed to one technician or
  /// one vehicle when picked.
  List<Map<String, dynamic>> get _visible {
    var list = _searched;
    if (_techFilter != null) {
      list = list.where((t) => t['_id'].toString() == _techFilter).toList();
    }
    if (_vehicleFilter != null) {
      list =
          list.where((t) {
            final v = t['vehicle'];
            return v is Map &&
                (v['_id'] ?? v['id'])?.toString() == _vehicleFilter;
          }).toList();
    }
    return list;
  }

  static String _name(Map<String, dynamic> t) =>
      '${t['firstName'] ?? ''} ${t['lastName'] ?? ''}'.trim();

  Set<Marker> _markers(List<Map<String, dynamic>> techs) {
    final icon = _markerIcon ?? BitmapDescriptor.defaultMarker;
    // The van sits in the middle of its picture, as on the website (which
    // anchors it at 60, 60 of 120). The plugin pins a marker by its bottom
    // edge, which drew the van 54 px above the technician: kilometres at
    // city zoom, metres close up, so it slid across the map on zooming.
    final van = _vanIcon && _markerIcon != null;
    return techs.where(hasUsableLocation).map((tech) {
      final id = tech['_id'].toString();
      final loc = tech['location'] as Map;
      final onJob = tech['currentStatus'] == 'On Job';
      final stale = isTechPresenceStale(tech);
      return Marker(
        markerId: MarkerId(id),
        position: LatLng(
          (loc['latitude'] as num).toDouble(),
          (loc['longitude'] as num).toDouble(),
        ),
        icon: icon,
        anchor: van ? const Offset(0.5, 0.5) : const Offset(0.5, 1),
        alpha: stale ? 0.45 : 1,
        infoWindow: InfoWindow(
          title:
              '${_name(tech)}${onJob ? ' (On Job)' : ''}'
              '${stale ? ' (disconnected)' : ''}',
          // The name opens just above the van (its top is a third down the
          // picture), not above the empty part of the picture.
          anchor: van ? const Offset(0.5, 0.34) : const Offset(0.5, 0),
        ),
        onTap: () => _showTech(tech),
      );
    }).toSet();
  }

  Color _statusColor(Map<String, dynamic> t) =>
      t['currentStatus'] == 'On Job' ? AppColors.info : AppColors.success;

  /// The dot on a technician's initials: amber when disconnected, else the
  /// status colour (green Online, blue On Job).
  Color _dotColor(Map<String, dynamic> t) =>
      isTechPresenceStale(t) ? AppColors.warning : _statusColor(t);

  void _openProfile(BuildContext ctx, Map<String, dynamic> tech) {
    Navigator.of(ctx).pop();
    Navigator.of(context).pushNamed('/technicians/${tech['_id']}');
  }

  static const _wideButton = ButtonStyle(
    minimumSize: WidgetStatePropertyAll(Size.fromHeight(48)),
  );

  void _showTech(Map<String, dynamic> tech) {
    final phone = (tech['phone'] ?? '').toString();
    final loc = tech['location'];
    final stale = isTechPresenceStale(tech);
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder:
          (ctx) => SafeArea(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      _TechAvatar(
                        name: _name(tech),
                        dot: _dotColor(tech),
                        size: 52,
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _name(tech),
                              style: AdminTypography.heading.copyWith(
                                fontSize: 20,
                                height: 1.25,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text.rich(
                              TextSpan(
                                children: [
                                  TextSpan(
                                    text:
                                        (tech['currentStatus'] ?? '')
                                            .toString(),
                                    style: TextStyle(color: _statusColor(tech)),
                                  ),
                                  TextSpan(
                                    text: ' · ${presenceSuffix(tech)}',
                                    style: TextStyle(
                                      color:
                                          stale
                                              ? AppColors.danger
                                              : isTechGpsStale(tech)
                                              ? _amberText
                                              : AppColors.success,
                                    ),
                                  ),
                                ],
                              ),
                              style: AdminTypography.body.copyWith(
                                fontSize: 14.5,
                                height: 1.35,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            Text(
                              formatPresenceLabel(tech),
                              style: AdminTypography.caption.copyWith(
                                fontSize: 13,
                                height: 1.35,
                                color: AppColors.greyText,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  InfoLine(
                    Icons.local_shipping_outlined,
                    techVehicleLine(tech),
                  ),
                  InfoLine(Icons.phone_outlined, phone),
                  const SizedBox(height: 18),
                  FilledButton.icon(
                    style: _wideButton,
                    onPressed:
                        phone.isEmpty ? null : () => callNumber(ctx, phone),
                    icon: const Icon(Icons.call, size: 20),
                    label: const Text('Call'),
                  ),
                  if (loc is Map && hasUsableLocation(tech)) ...[
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      style: _wideButton,
                      onPressed:
                          () => openMaps(
                            ctx,
                            lat: (loc['latitude'] as num).toDouble(),
                            lng: (loc['longitude'] as num).toDouble(),
                          ),
                      icon: const Icon(Icons.map_outlined, size: 20),
                      label: const Text('Open in Maps'),
                    ),
                  ],
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    style: _wideButton,
                    onPressed: () => _openProfile(ctx, tech),
                    icon: const Icon(Icons.person_outline, size: 20),
                    label: const Text('View Technician Profile'),
                  ),
                ],
              ),
            ),
          ),
    );
  }

  /// The website's Technician panel: tap one to show only them.
  void _pickTechnician() {
    final working = _techById.values.where(isWorkingTech).isNotEmpty;
    final techs = _searched;
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder:
          (ctx) => SafeArea(
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(ctx).height * 0.75,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const _PickerTitle('Technician'),
                  if (techs.isEmpty)
                    _PickerEmpty(
                      working
                          ? 'No technicians match your search'
                          : 'No technicians online',
                    ),
                  Flexible(
                    child: ListView.separated(
                      shrinkWrap: true,
                      padding: const EdgeInsets.only(bottom: 12),
                      itemCount: techs.length,
                      separatorBuilder: (_, _) => const _RowLine(),
                      itemBuilder: (_, i) => _techRow(ctx, techs[i]),
                    ),
                  ),
                ],
              ),
            ),
          ),
    );
  }

  Widget _techRow(BuildContext ctx, Map<String, dynamic> t) {
    final id = t['_id'].toString();
    final selected = _techFilter == id;
    return _techTile(
      t,
      selected: selected,
      trailing: PopupMenuButton<String>(
        tooltip: 'More',
        icon: const Icon(Icons.more_vert, color: AppColors.greyText),
        onSelected: (_) => _openProfile(ctx, t),
        itemBuilder:
            (_) => const [
              PopupMenuItem(
                value: 'profile',
                child: Text('View Technician Profile'),
              ),
            ],
      ),
      onTap: () {
        Navigator.of(ctx).pop();
        setState(() {
          _vehicleFilter = null;
          _techFilter = selected ? null : id;
        });
        if (!selected) _center(t);
      },
    );
  }

  /// The website's Vehicle panel: tap one to show only its technician.
  void _pickVehicle() {
    final vehicles = vehiclesOf(_techById.values.where(isWorkingTech));
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder:
          (ctx) => SafeArea(
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(ctx).height * 0.75,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const _PickerTitle('Vehicle details'),
                  if (vehicles.isEmpty)
                    const _PickerEmpty('No vehicles assigned'),
                  Flexible(
                    child: ListView.separated(
                      shrinkWrap: true,
                      padding: const EdgeInsets.only(bottom: 12),
                      itemCount: vehicles.length,
                      separatorBuilder: (_, _) => const _RowLine(indent: 59),
                      itemBuilder: (_, i) {
                        final v = vehicles[i];
                        final selected = _vehicleFilter == v.id;
                        return Material(
                          color:
                              selected
                                  ? AppColors.primaryTint
                                  : Colors.transparent,
                          child: ListRow(
                            leading: IconSquare(
                              icon: Icons.local_shipping_outlined,
                              color: selected ? AppColors.primary : null,
                            ),
                            title: '${v.make} ${v.model}'.trim(),
                            subtitle: [
                              v.plate,
                              v.techName,
                            ].where((s) => s.isNotEmpty).join(' · '),
                            chevron: false,
                            trailing:
                                selected
                                    ? const Icon(
                                      Icons.check_rounded,
                                      size: 22,
                                      color: AppColors.primary,
                                    )
                                    : null,
                            onTap: () {
                              Navigator.of(ctx).pop();
                              final again = _vehicleFilter == v.id;
                              setState(() {
                                _techFilter = null;
                                _vehicleFilter = again ? null : v.id;
                              });
                              final tech = _techById[v.techId];
                              if (!again && tech != null) _center(tech);
                            },
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
          ),
    );
  }

  String? get _activeFilterLabel {
    if (_techFilter != null) {
      final t = _techById[_techFilter];
      return t == null ? 'One technician' : _name(t);
    }
    if (_vehicleFilter != null) {
      for (final v in vehiclesOf(_techById.values)) {
        if (v.id == _vehicleFilter) {
          return [
            '${v.make} ${v.model}'.trim(),
            v.plate,
          ].where((s) => s.isNotEmpty).join(' ');
        }
      }
      return 'One vehicle';
    }
    return null;
  }

  void _onControlsHeight(double h) {
    if (!mounted || (h - _controlsHeight).abs() < 0.5) return;
    setState(() => _controlsHeight = h);
  }

  /// How far the sheet shows, as parts of the page height: just its
  /// heading, at rest (as drawn), and up to just under the chips.
  ({double min, double rest, double max}) _sheetSizes(double h) {
    final min = (_sheetPeek / h).clamp(0.05, 0.6).toDouble();
    final max = ((h - _controlsHeight - 6) / h).clamp(min, 1.0).toDouble();
    final rest = _sheetRest.clamp(min, max).toDouble();
    if (rest > min && rest < max) {
      if (_snapSizes.length != 1 || _snapSizes.first != rest) {
        _snapSizes = [rest];
      }
    } else if (_snapSizes.isNotEmpty) {
      _snapSizes = const [];
    }
    return (min: min, rest: rest, max: max);
  }

  static const double _sheetPeek = 104;
  static const double _sheetRest = 0.42;

  @override
  Widget build(BuildContext context) {
    final techs = _visible;
    // Of the technicians shown (chip and search), as "N shown" counts.
    final staleCount = countVisibleStaleTechnicians(techs);
    final mapsAvailable = AppConfig.googleMapsApiKey.isNotEmpty;
    final filterLabel = _activeFilterLabel;
    final loading = _loading && _techById.isEmpty;
    final listMode = _showList || !mapsAvailable;

    return LayoutBuilder(
      builder: (context, box) {
        final h =
            box.maxHeight.isFinite && box.maxHeight > 0
                ? box.maxHeight
                : MediaQuery.sizeOf(context).height;
        final sheet = _sheetSizes(h);
        final slivers = _techSlivers(
          techs,
          staleCount,
          loading: loading,
          mapsAvailable: mapsAvailable,
          handle: !listMode,
        );
        return ColoredBox(
          color: AppColors.pageBackground,
          child: Stack(
            children: [
              if (listMode)
                Positioned.fill(
                  key: const ValueKey('live-map-list'),
                  top: _controlsHeight,
                  child: _panel(
                    RefreshIndicator(
                      onRefresh: _pollRest,
                      child: CustomScrollView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        slivers: slivers,
                      ),
                    ),
                  ),
                )
              else ...[
                if (!loading)
                  Positioned.fill(
                    key: const ValueKey('live-map-map'),
                    child: GoogleMap(
                      initialCameraPosition: CameraPosition(
                        target: _start,
                        zoom: 11,
                      ),
                      markers: _markers(techs),
                      onMapCreated: (c) {
                        _mapController = c;
                        _applyFocus();
                      },
                      myLocationButtonEnabled: false,
                      mapToolbarEnabled: false,
                      // Keeps the Google logo, and a technician the map
                      // centres on, clear of the search above and the
                      // sheet at rest below.
                      padding: EdgeInsets.only(
                        top: _controlsHeight,
                        bottom: h * sheet.rest,
                      ),
                    ),
                  ),
                Positioned.fill(
                  key: const ValueKey('live-map-sheet'),
                  child: DraggableScrollableSheet(
                    initialChildSize: sheet.rest,
                    minChildSize: sheet.min,
                    maxChildSize: sheet.max,
                    snap: true,
                    snapSizes: _snapSizes,
                    builder:
                        (_, controller) => _panel(
                          CustomScrollView(
                            controller: controller,
                            slivers: slivers,
                          ),
                        ),
                  ),
                ),
              ],
              Positioned(
                key: const ValueKey('live-map-controls'),
                top: 0,
                left: 0,
                right: 0,
                child: _SizeReporter(
                  onHeight: _onControlsHeight,
                  child: _controls(
                    mapsAvailable: mapsAvailable,
                    filterLabel: filterLabel,
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  /// Search, the list button, the chips and the notices, floating at the
  /// top of the page.
  Widget _controls({
    required bool mapsAvailable,
    required String? filterLabel,
  }) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: Row(
            children: [
              Expanded(
                child: _FloatSearch(
                  onChanged: (v) => setState(() => _search = v.trim()),
                ),
              ),
              if (mapsAvailable) ...[
                const SizedBox(width: 8),
                _FloatSquare(
                  tooltip: _showList ? 'Show map' : 'Show list',
                  icon:
                      _showList
                          ? Icons.map_outlined
                          : Icons.format_list_bulleted_rounded,
                  onPressed: () => setState(() => _showList = !_showList),
                ),
              ],
            ],
          ),
        ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          clipBehavior: Clip.none,
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
          child: Row(
            children: [
              _FloatChip(
                icon: Icons.person_outline_rounded,
                label: 'Technician',
                onTap: _pickTechnician,
              ),
              const SizedBox(width: 8),
              _FloatChip(
                icon: Icons.local_shipping_outlined,
                label: 'Vehicle',
                onTap: _pickVehicle,
              ),
              for (final f in const [
                ('all', 'Working'),
                ('online', 'Online'),
                ('on_job', 'On Job'),
              ]) ...[
                const SizedBox(width: 8),
                _FloatChip(
                  label: f.$2,
                  selected: _filter == f.$1,
                  onTap: () => setState(() => _filter = f.$1),
                ),
              ],
            ],
          ),
        ),
        if (filterLabel != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Align(
              alignment: Alignment.centerLeft,
              child: _FilterPill(
                label: 'Showing: $filterLabel',
                onClear:
                    () => setState(() {
                      _techFilter = null;
                      _vehicleFilter = null;
                    }),
              ),
            ),
          ),
        if (!_connected && _restFallback)
          _FloatBanner(
            'Real-time updates unavailable. Positions refresh every '
            '${restPollMs ~/ 1000}s until the socket reconnects.',
          ),
        if (_loadFailed)
          _FloatBanner(
            'Could not load technicians. Real-time updates may still work.',
            onRetry: _pollRest,
          ),
      ],
    );
  }

  /// The white sheet: rounded top corners and a soft shadow over the map.
  Widget _panel(Widget child) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: AppColors.surface,
        borderRadius: _sheetRadius,
        boxShadow: _sheetShadow,
      ),
      child: ClipRRect(
        borderRadius: _sheetRadius,
        child: Material(type: MaterialType.transparency, child: child),
      ),
    );
  }

  /// What the sheet (or the list page) holds: the heading, then one row
  /// for each technician shown.
  List<Widget> _techSlivers(
    List<Map<String, dynamic>> techs,
    int staleCount, {
    required bool loading,
    required bool mapsAvailable,
    required bool handle,
  }) {
    return [
      PinnedHeaderSliver(
        child: ColoredBox(
          color: AppColors.surface,
          child: _sheetHeader(techs.length, staleCount, handle: handle),
        ),
      ),
      if (!mapsAvailable)
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Text(
              'This build has no Google Maps key, so technicians are listed instead.',
              style: AdminTypography.caption.copyWith(
                fontSize: 13,
                height: 1.35,
                color: AppColors.greyText,
              ),
            ),
          ),
        ),
      if (loading)
        const SliverToBoxAdapter(
          child: Padding(
            padding: EdgeInsets.all(32),
            child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
          ),
        )
      else if (techs.isEmpty)
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 28, 24, 28),
            child: Text(
              _techById.values.any(isWorkingTech)
                  ? 'No technicians match your search'
                  : 'No technicians online',
              textAlign: TextAlign.center,
              style: AdminTypography.body.copyWith(
                fontSize: 15,
                color: AppColors.greyText,
              ),
            ),
          ),
        ),
      SliverList.separated(
        itemCount: techs.length,
        separatorBuilder: (_, _) => const _RowLine(),
        itemBuilder: (_, i) {
          final t = techs[i];
          return _techTile(
            t,
            onTap: () => _showTech(t),
            trailing: RoundIconButton(
              icon: Icons.phone_outlined,
              tooltip: 'Call',
              onPressed: () => callNumber(context, t['phone']?.toString()),
            ),
          );
        },
      ),
      const SliverToBoxAdapter(child: SizedBox(height: 16)),
    ];
  }

  /// Handle, "Technician", the connection pill and "{n} shown"; under them
  /// "{n} disconnected" when any are.
  Widget _sheetHeader(int shown, int staleCount, {required bool handle}) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (handle) const _SheetHandle() else const SizedBox(height: 14),
        Padding(
          padding: EdgeInsets.fromLTRB(20, 2, 20, staleCount > 0 ? 0 : 8),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  'Technician',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AdminTypography.heading.copyWith(
                    fontSize: 19,
                    height: 1.3,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              _ConnectionBadge(connected: _connected),
              const SizedBox(width: 8),
              Text(
                '$shown shown',
                style: AdminTypography.body.copyWith(
                  fontSize: 13.5,
                  height: 1.3,
                  color: AppColors.greyText,
                ),
              ),
            ],
          ),
        ),
        if (staleCount > 0)
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 2, 20, 8),
            child: Text(
              '$staleCount disconnected',
              style: AdminTypography.caption.copyWith(
                fontSize: 13,
                height: 1.35,
                color: _amberText,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
      ],
    );
  }

  /// Live (green), GPS {age} (amber) or Disconnected · last GPS {age} (red).
  TextSpan _presenceSpan(Map<String, dynamic> t) {
    if (isTechPresenceStale(t)) {
      return TextSpan(
        text: formatPresenceLabel(t),
        style: const TextStyle(color: AppColors.danger),
      );
    }
    if (isTechGpsStale(t)) {
      return TextSpan(
        text: 'GPS ${formatLastSeen(t)}',
        style: const TextStyle(color: _amberText),
      );
    }
    return TextSpan(
      text: presenceSuffix(t),
      style: const TextStyle(color: AppColors.success),
    );
  }

  /// One technician: initials with the status dot, the name, how fresh the
  /// position is and the phone, then the status and the vehicle.
  Widget _techTile(
    Map<String, dynamic> t, {
    required VoidCallback onTap,
    required Widget trailing,
    bool selected = false,
  }) {
    final name = _name(t);
    final phone = (t['phone'] ?? '').toString();
    final detail = [
      (t['currentStatus'] ?? '').toString(),
      techVehicleLine(t),
    ].where((s) => s.isNotEmpty).join(' · ');
    final small = AdminTypography.caption.copyWith(
      fontSize: 13,
      height: 1.35,
      color: AppColors.greyText,
    );
    return Material(
      color: selected ? AppColors.primaryTint : Colors.transparent,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
          child: Row(
            children: [
              _TechAvatar(name: name, dot: _dotColor(t)),
              const SizedBox(width: 13),
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AdminTypography.body.copyWith(
                        fontSize: 16,
                        height: 1.3,
                        color:
                            selected
                                ? AppColors.primary
                                : AppColors.textPrimary,
                        fontWeight:
                            selected ? FontWeight.w600 : FontWeight.w400,
                      ),
                    ),
                    const SizedBox(height: 1),
                    Text.rich(
                      TextSpan(
                        children: [
                          _presenceSpan(t),
                          if (phone.isNotEmpty) TextSpan(text: ' · $phone'),
                        ],
                      ),
                      style: small,
                    ),
                    if (detail.isNotEmpty)
                      Text(
                        detail,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: small,
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              trailing,
            ],
          ),
        ),
      ),
    );
  }
}

/// Amber words: a GPS fix that is getting old, "{n} disconnected".
const _amberText = Color(0xFFB45309);

/// Soft shadows of the pieces floating over the map.
const _floatShadow = [
  BoxShadow(color: Color(0x24101828), blurRadius: 10, offset: Offset(0, 2)),
];
const _chipShadow = [
  BoxShadow(color: Color(0x24101828), blurRadius: 6, offset: Offset(0, 1)),
];
const _sheetShadow = [
  BoxShadow(color: Color(0x1F101828), blurRadius: 20, offset: Offset(0, -4)),
];
const _sheetRadius = BorderRadius.vertical(top: Radius.circular(22));

/// The white search box floating at the top of the map.
class _FloatSearch extends StatelessWidget {
  const _FloatSearch({required this.onChanged});

  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final text = AdminTypography.body.copyWith(fontSize: 15.5, height: 1.3);
    return Container(
      height: 46,
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(AppRadii.button),
        boxShadow: _floatShadow,
      ),
      alignment: Alignment.center,
      child: TextField(
        onChanged: onChanged,
        textAlignVertical: TextAlignVertical.center,
        textInputAction: TextInputAction.search,
        style: text,
        decoration: InputDecoration(
          hintText: 'Search...',
          hintStyle: text.copyWith(color: AppColors.greyText),
          prefixIcon: const Icon(
            Icons.search,
            size: 21,
            color: AppColors.greyText,
          ),
          prefixIconConstraints: const BoxConstraints(
            minWidth: 42,
            minHeight: 46,
          ),
          filled: false,
          isDense: true,
          contentPadding: const EdgeInsets.only(right: 14),
          border: InputBorder.none,
          enabledBorder: InputBorder.none,
          focusedBorder: InputBorder.none,
          disabledBorder: InputBorder.none,
        ),
      ),
    );
  }
}

/// The white 46 px square button beside the search (list / map).
class _FloatSquare extends StatelessWidget {
  const _FloatSquare({
    required this.icon,
    required this.tooltip,
    required this.onPressed,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(AppRadii.button);
    return Tooltip(
      message: tooltip,
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: radius,
          boxShadow: _floatShadow,
        ),
        child: Material(
          color: AppColors.surface,
          borderRadius: radius,
          child: InkWell(
            borderRadius: radius,
            onTap: onPressed,
            child: SizedBox(
              width: 46,
              height: 46,
              child: Icon(icon, size: 23, color: const Color(0xFF111827)),
            ),
          ),
        ),
      ),
    );
  }
}

/// A white pill floating over the map; red with white words when chosen.
class _FloatChip extends StatelessWidget {
  const _FloatChip({
    required this.label,
    required this.onTap,
    this.icon,
    this.selected = false,
  });

  final String label;
  final VoidCallback onTap;
  final IconData? icon;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final fg = selected ? Colors.white : AppColors.textPrimary;
    return Semantics(
      button: true,
      selected: selected,
      child: DecoratedBox(
        decoration: const BoxDecoration(
          borderRadius: BorderRadius.all(Radius.circular(17)),
          boxShadow: _chipShadow,
        ),
        child: Material(
          color: selected ? AppColors.primary : AppColors.surface,
          shape: const StadiumBorder(),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            child: SizedBox(
              height: 34,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 13),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (icon != null) ...[
                      Icon(icon, size: 17, color: fg),
                      const SizedBox(width: 6),
                    ],
                    Text(
                      label,
                      style: AdminTypography.body.copyWith(
                        fontSize: 14,
                        height: 1.2,
                        fontWeight: FontWeight.w500,
                        color: fg,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// "Showing: {name}" with a cross that clears the Technician / Vehicle pick.
class _FilterPill extends StatelessWidget {
  const _FilterPill({required this.label, required this.onClear});

  final String label;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        borderRadius: BorderRadius.all(Radius.circular(17)),
        boxShadow: _chipShadow,
      ),
      child: Material(
        color: AppColors.primary,
        shape: const StadiumBorder(),
        clipBehavior: Clip.antiAlias,
        child: SizedBox(
          height: 34,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: Padding(
                  padding: const EdgeInsets.only(left: 13),
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AdminTypography.body.copyWith(
                      fontSize: 14,
                      height: 1.2,
                      fontWeight: FontWeight.w500,
                      color: Colors.white,
                    ),
                  ),
                ),
              ),
              Tooltip(
                message: MaterialLocalizations.of(context).deleteButtonTooltip,
                child: InkResponse(
                  onTap: onClear,
                  radius: 16,
                  child: const SizedBox(
                    width: 36,
                    height: 34,
                    child: Icon(
                      Icons.close_rounded,
                      size: 18,
                      color: Colors.white,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A notice floating under the chips (no live connection, load failed).
class _FloatBanner extends StatelessWidget {
  const _FloatBanner(this.text, {this.onRetry});

  final String text;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    const fg = Color(0xFFB42318);
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      padding: EdgeInsets.fromLTRB(14, 10, onRetry == null ? 14 : 6, 10),
      decoration: BoxDecoration(
        color: const Color(0xFFFEF3F2),
        borderRadius: BorderRadius.circular(AppRadii.button),
        boxShadow: _floatShadow,
      ),
      child: Row(
        children: [
          const Icon(Icons.error_outline_rounded, size: 18, color: fg),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: AdminTypography.caption.copyWith(
                fontSize: 13,
                height: 1.35,
                color: fg,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          if (onRetry != null)
            TextButton(
              onPressed: onRetry,
              style: TextButton.styleFrom(
                minimumSize: const Size(0, 32),
                padding: const EdgeInsets.symmetric(horizontal: 10),
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Text('Retry'),
            ),
        ],
      ),
    );
  }
}

/// The small grey bar at the top of the sheet.
class _SheetHandle extends StatelessWidget {
  const _SheetHandle();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Container(
        margin: const EdgeInsets.only(top: 8, bottom: 6),
        width: 38,
        height: 5,
        decoration: BoxDecoration(
          color: const Color(0xFFD1D5DB),
          borderRadius: BorderRadius.circular(3),
        ),
      ),
    );
  }
}

/// Thin line between rows, starting under the words.
class _RowLine extends StatelessWidget {
  const _RowLine({this.indent = 67});

  final double indent;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(left: indent),
      child: const Divider(height: 1, thickness: 1, color: AppColors.rowLine),
    );
  }
}

/// Heading of the Technician and Vehicle pickers.
class _PickerTitle extends StatelessWidget {
  const _PickerTitle(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
      child: Text(
        text,
        style: AdminTypography.heading.copyWith(
          fontSize: 20,
          height: 1.25,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _PickerEmpty extends StatelessWidget {
  const _PickerEmpty(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Text(
        text,
        textAlign: TextAlign.center,
        style: AdminTypography.body.copyWith(
          fontSize: 14.5,
          color: AppColors.greyText,
        ),
      ),
    );
  }
}

/// Initials in a grey circle with the technician's status dot.
class _TechAvatar extends StatelessWidget {
  const _TechAvatar({required this.name, required this.dot, this.size = 40});

  final String name;
  final Color dot;
  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          InitialsCircle(name: name, size: size),
          Positioned(
            right: 0,
            bottom: 0,
            child: Container(
              width: size * 0.28,
              height: size * 0.28,
              decoration: BoxDecoration(
                color: dot,
                shape: BoxShape.circle,
                border: Border.all(color: Colors.white, width: 2),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// "● Connected" (green) or "● Connecting…" (amber), as the website's badge.
class _ConnectionBadge extends StatelessWidget {
  const _ConnectionBadge({required this.connected});
  final bool connected;

  @override
  Widget build(BuildContext context) {
    final bg = connected ? const Color(0xFFDCFCE7) : const Color(0xFFFEF3C7);
    final fg = connected ? const Color(0xFF166534) : const Color(0xFF92400E);
    return Container(
      height: 24,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 7,
            height: 7,
            decoration: BoxDecoration(color: fg, shape: BoxShape.circle),
          ),
          const SizedBox(width: 5),
          Text(
            connected ? 'Connected' : 'Connecting…',
            style: AdminTypography.caption.copyWith(
              fontSize: 12.5,
              height: 1.2,
              color: fg,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

/// Tells its owner how tall its child is, after each layout that changes it
/// (the floating controls grow with the "Showing" pill and the notices).
class _SizeReporter extends SingleChildRenderObjectWidget {
  const _SizeReporter({required this.onHeight, required super.child});

  final ValueChanged<double> onHeight;

  @override
  _RenderSizeReporter createRenderObject(BuildContext context) =>
      _RenderSizeReporter(onHeight);

  @override
  void updateRenderObject(
    BuildContext context,
    _RenderSizeReporter renderObject,
  ) {
    renderObject.onHeight = onHeight;
  }
}

class _RenderSizeReporter extends RenderProxyBox {
  _RenderSizeReporter(this.onHeight);

  ValueChanged<double> onHeight;
  double? _reported;

  @override
  void performLayout() {
    super.performLayout();
    final h = size.height;
    if (h == _reported) return;
    _reported = h;
    WidgetsBinding.instance.addPostFrameCallback((_) => onHeight(h));
  }
}
