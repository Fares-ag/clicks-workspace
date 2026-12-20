import 'dart:async';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../core/api/dio_helper.dart';
import '../../core/config/app_config.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/map/country_map_center.dart';
import 'heat_map_canvas.dart';
import 'heat_map_logic.dart';
import 'heat_map_widgets.dart';

/// Heat Map: where jobs happen, from every job that has a location.
///
/// Same data, filters and drill-down as the website's Heat Map page
/// (`GET /jobs/heatmap`, `GET /jobs/nearby`). With a Google Maps key the heat
/// is drawn on Google Maps and reloaded for the part of the map in view;
/// without one (test builds) it is drawn by the app over Qatar, so the page
/// still shows where the busy places are.
class HeatMapScreen extends StatefulWidget {
  const HeatMapScreen({super.key});

  @override
  State<HeatMapScreen> createState() => _HeatMapScreenState();
}

class _HeatMapScreenState extends State<HeatMapScreen> {
  static const _debounce = Duration(milliseconds: 400);

  final bool _mapsAvailable = AppConfig.googleMapsApiKey.isNotEmpty;

  // Filters (the website's defaults).
  String _datePreset = 'all';
  DateTime? _customFrom;
  DateTime? _customTo;
  Map<String, String> _dateRange = const {};
  String _timePreset = 'all';
  int _customFromHour = 8;
  int _customToHour = 18;
  String _status = '';
  String _jobType = '';
  double _radiusKm = 1;

  // Loaded heat.
  Float64List _points = Float64List(0);
  GeoBox? _extent;
  List<Map> _dots = const [];
  List<Map> _hotspots = const [];
  Map? _stats;
  int _inView = 0;
  bool _hasData = false;
  bool _fetching = false;
  String? _error;
  int _seq = 0;
  String _lastKey = '';
  (double, double)? _clickCenter;

  // Google Maps only.
  GoogleMapController? _map;

  /// Where the map opens: the centre of the country the app works in.
  LatLng _start = CountryMapCenter.now();
  Map<String, dynamic>? _viewport;
  double _zoom = heatMapZoom;
  Timer? _debounceTimer;
  Set<Heatmap> _heatmaps = const {};
  Set<Marker> _markers = const {};

  final _drawnKey = GlobalKey<DrawnHeatMapState>();

  late final _statusOptions = heatStatusOptions();
  late final _typeOptions = heatJobTypeOptions();

  @override
  void initState() {
    super.initState();
    // With Google Maps the first load waits for the map to say what is in
    // view; the drawn map loads everything at once.
    if (!_mapsAvailable) _fetch();
    _loadCountryCentre();
  }

  /// Read once per visit: when the centre arrives after the map opened, the
  /// map moves there once (its idle callback then loads what is in view).
  Future<void> _loadCountryCentre() async {
    final centre = await CountryMapCenter.load();
    if (!mounted || centre == _start) return;
    _start = centre;
    _map?.moveCamera(CameraUpdate.newLatLng(centre));
  }

  @override
  void dispose() {
    _debounceTimer?.cancel();
    _map?.dispose();
    super.dispose();
  }

  Map<String, dynamic> get _filters {
    final time = resolveHeatTimeRange(
      _timePreset,
      _customFromHour,
      _customToHour,
    );
    return {
      ..._dateRange,
      ...time,
      if (_status.isNotEmpty) 'status': _status,
      if (_jobType.isNotEmpty) 'jobType': _jobType,
    };
  }

  Map<String, int> get _timeRange =>
      resolveHeatTimeRange(_timePreset, _customFromHour, _customToHour);

  Future<void> _fetch({bool force = false}) async {
    final query = <String, dynamic>{
      ..._filters,
      if (_viewport != null) ..._viewport! else 'zoom': heatMapZoom.round(),
    };
    final keys = query.keys.toList()..sort();
    final key = keys.map((k) => '$k=${query[k]}').join('&');
    if (!force && key == _lastKey) return;
    _lastKey = key;
    final seq = ++_seq;
    setState(() {
      _fetching = true;
      _error = null;
    });
    final res = await DioHelper.getWithMemory(
      url: heatMapEndpoint,
      query: query,
      onData: (d) {
        if (!mounted || seq != _seq || d is! Map) return;
        _apply(d);
      },
    );
    if (!mounted || seq != _seq) return;
    final ok = DioHelper.isOk(res);
    if (!ok) _lastKey = '';
    setState(() {
      _fetching = false;
      _error = ok ? null : (DioHelper.errorMessage(res) ?? '');
    });
  }

  void _apply(Map d) {
    final points = packHeatPoints(d['points']);
    final dots =
        (d['dots'] is List)
            ? (d['dots'] as List).whereType<Map>().toList()
            : <Map>[];
    final hotspots =
        (d['hotspots'] is List)
            ? (d['hotspots'] as List).whereType<Map>().toList()
            : <Map>[];
    setState(() {
      _points = points;
      _extent = heatExtent(points);
      _dots = dots;
      _hotspots = hotspots;
      _stats = d['stats'] is Map ? d['stats'] as Map : null;
      _inView = jobsInView(points);
      _hasData = true;
      if (_mapsAvailable) {
        _heatmaps = _buildHeatmaps();
        _markers = _buildMarkers();
      }
    });
  }

  // --- Google Maps -------------------------------------------------------

  Set<Heatmap> _buildHeatmaps() {
    if (_points.length < 3) return const {};
    final data = <WeightedLatLng>[
      for (var i = 0; i + 2 < _points.length; i += 3)
        WeightedLatLng(
          LatLng(_points[i], _points[i + 1]),
          weight: math.max(_points[i + 2], 0.1),
        ),
    ];
    return {
      Heatmap(
        heatmapId: const HeatmapId('jobs'),
        data: data,
        radius: const HeatmapRadius.fromPixels(40),
        gradient: HeatmapGradient([
          for (final s in kHeatRamp.skip(1))
            HeatmapGradientColor(
              Color.fromRGBO(s[1].round(), s[2].round(), s[3].round(), s[4]),
              s[0],
            ),
        ]),
      ),
    };
  }

  Set<Marker> _buildMarkers() {
    final out = <Marker>{};
    for (var i = 0; i < _hotspots.length; i++) {
      final spot = _hotspots[i];
      final count = toDouble(spot['count']).round();
      out.add(
        Marker(
          markerId: MarkerId('spot-$i'),
          position: LatLng(toDouble(spot['lat']), toDouble(spot['lng'])),
          icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueRed),
          infoWindow: InfoWindow(
            title: '${i + 1}. ${hotspotLabel(spot, i)}',
            snippet: '${formatCount(count)} ${count == 1 ? 'job' : 'jobs'}',
          ),
          onTap: () => _onHotspot(i),
        ),
      );
    }
    if (_zoom >= dotsMinZoom) {
      for (final dot in _dots.take(400)) {
        final id = dot['_id']?.toString() ?? '';
        if (id.isEmpty) continue;
        out.add(
          Marker(
            markerId: MarkerId('job-$id'),
            position: LatLng(toDouble(dot['lat']), toDouble(dot['lng'])),
            icon: BitmapDescriptor.defaultMarkerWithHue(
              BitmapDescriptor.hueRose,
            ),
            alpha: 0.85,
            onTap: () => _openJob(dot),
          ),
        );
      }
    }
    final c = _clickCenter;
    if (c != null) {
      out.add(
        Marker(
          markerId: const MarkerId('selected'),
          position: LatLng(c.$1, c.$2),
          icon: BitmapDescriptor.defaultMarkerWithHue(
            BitmapDescriptor.hueAzure,
          ),
          infoWindow: const InfoWindow(title: 'Selected area'),
        ),
      );
    }
    return out;
  }

  Future<void> _syncViewport() async {
    final map = _map;
    if (map == null) return;
    try {
      final b = await map.getVisibleRegion();
      final z = await map.getZoomLevel();
      if (!mounted) return;
      double r(double v) => double.parse(v.toStringAsFixed(4));
      final zoomChanged = (z >= dotsMinZoom) != (_zoom >= dotsMinZoom);
      _zoom = z;
      _viewport = {
        'north': r(b.northeast.latitude),
        'south': r(b.southwest.latitude),
        'east': r(b.northeast.longitude),
        'west': r(b.southwest.longitude),
        'zoom': z.round(),
      };
      if (zoomChanged) setState(() => _markers = _buildMarkers());
      _debounceTimer?.cancel();
      _debounceTimer = Timer(_debounce, _fetch);
    } catch (_) {
      // The map went away while asking; nothing to do.
    }
  }

  void _onMapTap(LatLng p) {
    if (_zoom >= dotsMinZoom) {
      final nearest = findNearestDot(
        _dots,
        p.latitude,
        p.longitude,
        dotPickRadiusMeters(_zoom),
      );
      if (nearest != null && (nearest['_id'] ?? '').toString().isNotEmpty) {
        _openJob(nearest);
        return;
      }
    }
    _openNearby(p.latitude, p.longitude);
  }

  // --- Drill-down --------------------------------------------------------

  void _setClickCenter(double lat, double lng) {
    setState(() {
      _clickCenter = (lat, lng);
      if (_mapsAvailable) _markers = _buildMarkers();
    });
  }

  void _onHotspot(int i) {
    if (i < 0 || i >= _hotspots.length) return;
    final spot = _hotspots[i];
    final lat = toDouble(spot['lat']);
    final lng = toDouble(spot['lng']);
    if (_mapsAvailable) {
      _map?.animateCamera(
        CameraUpdate.newLatLngZoom(
          LatLng(lat, lng),
          math.max(_zoom, hotspotMinZoom),
        ),
      );
    } else {
      _drawnKey.currentState?.focusOn(lat, lng);
    }
    _openNearby(lat, lng);
  }

  void _openNearby(double lat, double lng) {
    _setClickCenter(lat, lng);
    showNearbySheet(
      context,
      lat: lat,
      lng: lng,
      filters: _filters,
      radiusKm: _radiusKm,
      onRadiusChanged: (r) => _radiusKm = r,
    );
  }

  void _openJob(Map job) {
    final lat = toDouble(job['lat']);
    final lng = toDouble(job['lng']);
    _setClickCenter(lat, lng);
    showNearbySheet(
      context,
      lat: lat,
      lng: lng,
      selectedJob: job,
      filters: _filters,
      radiusKm: _radiusKm,
      onRadiusChanged: (r) => _radiusKm = r,
    );
  }

  // --- Filters -----------------------------------------------------------

  void _filtersChanged() {
    setState(() {});
    _fetch();
  }

  Future<void> _pickDate() async {
    final id = await pickHeatOption(
      context,
      title: 'Dates',
      options: kHeatDatePresets,
      selected: _datePreset,
    );
    if (id == null || !mounted) return;
    if (id == 'custom') {
      final now = DateTime.now();
      final range = await showDateRangePicker(
        context: context,
        firstDate: DateTime(2020),
        lastDate: DateTime(now.year + 1, 12, 31),
        initialDateRange:
            _customFrom != null && _customTo != null
                ? DateTimeRange(start: _customFrom!, end: _customTo!)
                : null,
        helpText: 'Custom dates',
      );
      if (range == null || !mounted) return;
      _customFrom = range.start;
      _customTo = range.end;
    }
    _datePreset = id;
    _dateRange = resolveHeatDateRange(_datePreset, _customFrom, _customTo);
    _filtersChanged();
  }

  Future<void> _pickTime() async {
    final id = await pickHeatOption(
      context,
      title: 'Time of day',
      options: kHeatTimePresets,
      selected: _timePreset,
    );
    if (id == null || !mounted) return;
    if (id == 'custom') {
      final picked = await pickHourRange(
        context,
        _customFromHour,
        _customToHour,
      );
      if (picked == null || !mounted) return;
      _customFromHour = picked.$1;
      _customToHour = picked.$2;
    }
    _timePreset = id;
    _filtersChanged();
  }

  Future<void> _pickStatus() async {
    final id = await pickHeatOption(
      context,
      title: 'Job status',
      options: _statusOptions,
      selected: _status,
    );
    if (id == null || !mounted) return;
    _status = id;
    _filtersChanged();
  }

  Future<void> _pickType() async {
    final id = await pickHeatOption(
      context,
      title: 'Job type',
      options: _typeOptions,
      selected: _jobType,
    );
    if (id == null || !mounted) return;
    _jobType = id;
    _filtersChanged();
  }

  String _labelOf(List<HeatOption> options, String id) =>
      options.firstWhere((o) => o.id == id, orElse: () => options.first).label;

  String get _dateLabel {
    if (_datePreset != 'custom') return _labelOf(kHeatDatePresets, _datePreset);
    final a = _customFrom == null ? 'Select' : formatHeatDate(_customFrom);
    final b = _customTo == null ? 'Select' : formatHeatDate(_customTo);
    return '$a – $b';
  }

  String get _timeLabel {
    if (_timePreset != 'custom') return _labelOf(kHeatTimePresets, _timePreset);
    return '${formatHourLabel(_customFromHour)} – ${formatHourLabel(_customToHour)}';
  }

  // --- Build -------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _filterRow(),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            2,
            AppSpacing.md,
            6,
          ),
          child: _statsLine(),
        ),
        if (_hasData && _error == null)
          const Padding(
            padding: EdgeInsets.fromLTRB(AppSpacing.md, 0, AppSpacing.md, 6),
            child: HeatLegendBar(),
          ),
        Expanded(child: _mapArea()),
        _busiestStrip(),
      ],
    );
  }

  Widget _filterRow() {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.fromLTRB(AppSpacing.md, 10, AppSpacing.md, 6),
      child: Row(
        children: [
          HeatFilterPill(
            icon: Icons.calendar_today_outlined,
            label: _dateLabel,
            active: _datePreset != 'all',
            onTap: _pickDate,
          ),
          const SizedBox(width: 8),
          HeatFilterPill(
            icon: Icons.schedule,
            label: _timeLabel,
            active: _timePreset != 'all',
            onTap: _pickTime,
          ),
          const SizedBox(width: 8),
          HeatFilterPill(
            icon: Icons.flag_outlined,
            label: _labelOf(_statusOptions, _status),
            active: _status.isNotEmpty,
            onTap: _pickStatus,
          ),
          const SizedBox(width: 8),
          HeatFilterPill(
            icon: Icons.build_outlined,
            label: _labelOf(_typeOptions, _jobType),
            active: _jobType.isNotEmpty,
            onTap: _pickType,
          ),
          IconButton(
            tooltip: 'Reload',
            onPressed: () => _fetch(force: true),
            icon: const Icon(Icons.refresh, color: AppColors.muted),
          ),
        ],
      ),
    );
  }

  Widget _statsLine() {
    final style = AdminTypography.caption.copyWith(color: AppColors.textMuted);
    if (_error != null) {
      return Row(
        children: [
          Expanded(
            child: Text(
              'Failed to load heatmap${_error!.isNotEmpty ? ': $_error' : ''}',
              style: style.copyWith(color: AppColors.danger),
            ),
          ),
          TextButton(
            onPressed: () => _fetch(force: true),
            child: const Text('Try again'),
          ),
        ],
      );
    }
    if (!_hasData) {
      return Text(
        _mapsAvailable && _map == null
            ? 'Loading Google Maps…'
            : 'Loading heatmap…',
        style: style,
      );
    }
    final stats = _stats;
    final plotted = toDouble(stats?['plotted']);
    final missing = toDouble(stats?['missingCoordinates']);
    final parts = <String>[
      // Only the jobs with a place: the others are counted after.
      '${formatCount(plotted.isFinite ? plotted : 0)} jobs ${_fetching ? '' : 'on the map'}'
          .trim(),
      if (_inView > 0) '${formatCount(_inView)} in this view',
      if (!_fetching && missing.isFinite && missing > 0)
        '${formatCount(missing)} without coordinates',
      if (!_fetching && formatStatsDateSpan(stats).isNotEmpty)
        formatStatsDateSpan(stats),
      if (!_fetching && formatTimeRangeLabel(_timeRange).isNotEmpty)
        formatTimeRangeLabel(_timeRange),
      if (_fetching) 'updating…',
    ];
    return Text(parts.join(' · '), style: style);
  }

  Widget _mapArea() {
    final hint = AdminTypography.caption.copyWith(
      color: AppColors.muted,
      fontSize: 11,
    );
    if (_mapsAvailable) {
      return GoogleMap(
        initialCameraPosition: CameraPosition(
          target: _start,
          zoom: heatMapZoom,
        ),
        minMaxZoomPreference: const MinMaxZoomPreference(null, 18),
        onMapCreated: (c) {
          _map = c;
          _syncViewport();
        },
        onCameraIdle: _syncViewport,
        onTap: _onMapTap,
        heatmaps: _heatmaps,
        markers: _markers,
        myLocationButtonEnabled: false,
        mapToolbarEnabled: false,
        buildingsEnabled: false,
        trafficEnabled: false,
      );
    }
    return Stack(
      children: [
        Positioned.fill(
          child: DrawnHeatMap(
            key: _drawnKey,
            points: _points,
            extent: _extent,
            gridSize:
                toDouble(_stats?['gridSize']).isFinite
                    ? toDouble(_stats?['gridSize'])
                    : 0.004,
            dots: _dots,
            hotspots: _hotspots,
            marker: _clickCenter,
            onTapPlace: _openNearby,
            onHotspot: _onHotspot,
            onDot: _openJob,
          ),
        ),
        if (!_hasData && _error == null)
          const Center(child: CircularProgressIndicator(strokeWidth: 2)),
        Positioned(
          left: 8,
          right: 56,
          bottom: 6,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: 0.85),
              borderRadius: BorderRadius.circular(6),
            ),
            child: Text(
              'No Google Maps key in this build, so the map is drawn without streets. '
              'Pinch to zoom; tap to list the jobs nearby; zoom in to see single jobs.',
              style: hint,
            ),
          ),
        ),
      ],
    );
  }

  Widget _busiestStrip() {
    final first =
        _hotspots.isEmpty
            ? 1.0
            : math.max(1.0, toDouble(_hotspots.first['count']));
    return Container(
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(top: BorderSide(color: AppColors.border)),
      ),
      padding: const EdgeInsets.fromLTRB(0, 8, 0, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            child: Text.rich(
              TextSpan(
                children: [
                  TextSpan(
                    text: 'Busiest areas',
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  TextSpan(
                    text:
                        _inView > 0
                            ? '  ·  ${formatCount(_inView)} jobs in this view'
                            : '  ·  In the current view',
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 6),
          if (_hotspots.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.md,
                vertical: 6,
              ),
              child: Text(
                _hasData ? 'No jobs in this view.' : 'Loading…',
                style: AdminTypography.caption.copyWith(color: AppColors.muted),
              ),
            )
          else
            SizedBox(
              height: 74,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
                itemCount: _hotspots.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder:
                    (context, i) => _AreaTile(
                      index: i,
                      spot: _hotspots[i],
                      share: toDouble(_hotspots[i]['count']) / first,
                      onTap: () => _onHotspot(i),
                    ),
              ),
            ),
        ],
      ),
    );
  }
}

class _AreaTile extends StatelessWidget {
  const _AreaTile({
    required this.index,
    required this.spot,
    required this.share,
    required this.onTap,
  });
  final int index;
  final Map spot;
  final double share;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final count = toDouble(spot['count']).round();
    final lat = toDouble(spot['lat']);
    final lng = toDouble(spot['lng']);
    final named = (spot['name'] ?? '').toString().trim().isNotEmpty;
    final near = named ? null : nearestPlace(lat, lng);
    final sub =
        named
            ? null
            : '${lat.toStringAsFixed(3)}, ${lng.toStringAsFixed(3)}${near != null ? ' · near ${near.name}' : ''}';
    return Material(
      color: AppColors.pageBackground,
      borderRadius: BorderRadius.circular(AppRadii.md),
      child: InkWell(
        borderRadius: BorderRadius.circular(AppRadii.md),
        onTap: onTap,
        child: Container(
          width: 210,
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(AppRadii.md),
            border: Border.all(color: AppColors.border),
          ),
          child: Row(
            children: [
              CircleAvatar(
                radius: 12,
                backgroundColor: AppColors.primary,
                child: Text(
                  '${index + 1}',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      hotspotLabel(spot, index),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AdminTypography.caption.copyWith(
                        fontWeight: FontWeight.w600,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    if (sub != null)
                      Text(
                        sub,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AdminTypography.caption.copyWith(
                          fontSize: 10,
                          color: AppColors.muted,
                        ),
                      ),
                    const SizedBox(height: 4),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(3),
                      child: LinearProgressIndicator(
                        value: share.clamp(0.04, 1.0),
                        minHeight: 4,
                        backgroundColor: AppColors.border,
                        color: AppColors.primary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    formatCount(count),
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    count == 1 ? 'job' : 'jobs',
                    style: AdminTypography.caption.copyWith(
                      fontSize: 10,
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
