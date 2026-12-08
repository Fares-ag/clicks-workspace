import 'dart:async';

import 'package:flutter/material.dart';

import '../api/dio_helper.dart';
import '../api/end_points.dart';
import '../components/admin_page_scaffold.dart';
import '../components/dispatch_ui.dart';
import '../constants/job_types.dart';
import '../theme/admin_typography.dart';
import '../theme/app_colors.dart';

/// Shows under a Location box where the technician's pin will land
/// (POST /api/jobs/resolve-location), as the website's LocationPreview does.
class LocationPreview extends StatefulWidget {
  const LocationPreview({
    super.key,
    required this.value,
    this.jobId,
    this.note,
  });

  final String value;
  final String? jobId;
  final String? note;

  @override
  State<LocationPreview> createState() => _LocationPreviewState();
}

class _LocationPreviewState extends State<LocationPreview> {
  Timer? _timer;
  int _seq = 0;
  String _status = 'idle';
  Map<String, dynamic>? _result;
  String? _error;

  static const _sourceText = {
    'coords': 'from the coordinates typed',
    'link': 'from the map link',
    'address': "from Google's reading of the address",
  };

  @override
  void initState() {
    super.initState();
    _schedule();
  }

  @override
  void didUpdateWidget(covariant LocationPreview old) {
    super.didUpdateWidget(old);
    if (old.value != widget.value) _schedule();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _schedule() {
    _timer?.cancel();
    final text = widget.value.trim();
    if (text.isEmpty) {
      setState(() => _status = 'idle');
      return;
    }
    final mine = ++_seq;
    setState(() => _status = 'loading');
    _timer = Timer(const Duration(milliseconds: 700), () async {
      final res = await DioHelper.postData(
        url: EndPoints.resolveLocation,
        data: {
          'location': text,
          if (widget.jobId != null) 'job_id': widget.jobId,
        },
      );
      if (!mounted || mine != _seq) return;
      if (DioHelper.isOk(res) && res.data is Map) {
        setState(() {
          _status = 'ok';
          _result = Map<String, dynamic>.from(res.data as Map);
        });
      } else {
        setState(() {
          _status = 'error';
          _error =
              res.statusCode == 422
                  ? 'Google cannot find this place. Paste a map link or coordinates.'
                  : (DioHelper.errorMessage(res) ??
                      'Could not check this place. The job can still be saved; the server checks it again.');
        });
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final children = <Widget>[];
    if (widget.note != null) {
      children.add(
        Text(
          widget.note!,
          style: AdminTypography.caption.copyWith(color: AppColors.muted),
        ),
      );
    }
    if (_status == 'loading') {
      children.add(
        Text(
          'Finding the place…',
          style: AdminTypography.caption.copyWith(color: AppColors.muted),
        ),
      );
    } else if (_status == 'error') {
      children.add(
        Text(
          _error ?? '',
          style: AdminTypography.caption.copyWith(color: AppColors.danger),
        ),
      );
    } else if (_status == 'ok' && _result != null) {
      final r = _result!;
      final same = r['same_place_jobs'];
      children.addAll([
        Wrap(
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            // One text, so a narrow screen wraps it as a sentence instead of
            // starting a line with a lone "·".
            Text.rich(
              TextSpan(
                children: [
                  TextSpan(
                    text: "Technician's pin: ${r['location'] ?? ''}",
                    style: AdminTypography.caption.copyWith(
                      fontWeight: FontWeight.w700,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  if ((_sourceText[r['source']] ?? '').isNotEmpty)
                    TextSpan(
                      text: ' · ${_sourceText[r['source']]}',
                      style: AdminTypography.caption.copyWith(
                        color: AppColors.muted,
                      ),
                    ),
                ],
              ),
            ),
            TextButton(
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 6),
                minimumSize: const Size(0, 30),
              ),
              onPressed:
                  () => openMaps(context, url: r['maps_url']?.toString()),
              child: const Text('Check on Google Maps'),
            ),
          ],
        ),
        if ((r['formatted_address'] ?? '').toString().isNotEmpty)
          Text(
            'Google reads it as: ${r['formatted_address']}',
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
        if (r['approximate'] == true)
          Text(
            'Google only knows the area, not the exact spot. Add a map link or the coordinates.',
            style: AdminTypography.caption.copyWith(
              color: AppColors.warning,
              fontWeight: FontWeight.w600,
            ),
          ),
        if (same is List && same.isNotEmpty)
          Text(
            'Careful: ${same.length} other customer job(s) in the last 14 days used exactly this point. '
            'It may be a pin left over from another job.',
            style: AdminTypography.caption.copyWith(
              color: AppColors.danger,
              fontWeight: FontWeight.w600,
            ),
          ),
      ]);
    }
    if (children.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: children,
      ),
    );
  }
}

/// Technician list for assigning a job: the live roster
/// (GET /technicians/assignment-roster, read from the database since 21 Nov),
/// filtered like the website — Approved, Online or On Job, and with the skill
/// for the job type. The choice is cleared if the technician drops off the
/// list, so a job is never sent to someone the dispatcher cannot see
/// (21 Nov QA).
class TechnicianPicker extends StatefulWidget {
  const TechnicianPicker({
    super.key,
    required this.jobType,
    required this.value,
    required this.onChanged,
    this.label = 'Assigned Technician',
    this.excludeId,
    this.enabled = true,
  });

  final String? jobType;
  final String? value;
  final ValueChanged<String?> onChanged;
  final String label;
  final String? excludeId;
  final bool enabled;

  @override
  State<TechnicianPicker> createState() => _TechnicianPickerState();
}

class _TechnicianPickerState extends State<TechnicianPicker> {
  List<Map<String, dynamic>> _all = [];
  bool _loading = true;
  bool _showAllSkills = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await DioHelper.getData(url: EndPoints.assignmentRoster);
    if (!mounted) return;
    if (DioHelper.isOk(res) &&
        res.data is Map &&
        (res.data as Map)['technicians'] is List) {
      _all =
          ((res.data as Map)['technicians'] as List)
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList();
    } else {
      _error = DioHelper.errorMessage(res) ?? 'Could not load technicians';
    }
    setState(() => _loading = false);
    _dropMissing();
  }

  @override
  void didUpdateWidget(covariant TechnicianPicker old) {
    super.didUpdateWidget(old);
    if (old.jobType != widget.jobType) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _dropMissing());
    }
  }

  void _dropMissing() {
    final v = widget.value;
    if (v == null || v.isEmpty) return;
    if (!_available.any((t) => t['_id']?.toString() == v)) {
      widget.onChanged(null);
    }
  }

  bool _skilled(Map<String, dynamic> t) {
    final jt = widget.jobType;
    if (jt == null || jt.isEmpty) return true;
    return matchesJobTypeExpertise(jt, (t['expertise'] as List?) ?? const []);
  }

  bool _online(Map<String, dynamic> t) {
    final s = t['currentStatus']?.toString() ?? '';
    return t['applicationStatus'] == 'Approved' &&
        (s == 'Online' || s == 'On Job');
  }

  List<Map<String, dynamic>> get _onlineAll =>
      _all
          .where((t) => _online(t) && t['_id']?.toString() != widget.excludeId)
          .toList();

  List<Map<String, dynamic>> get _available =>
      _showAllSkills ? _onlineAll : _onlineAll.where(_skilled).toList();

  String _label(Map<String, dynamic> t) {
    final name = '${t['firstName'] ?? ''} ${t['lastName'] ?? ''}'.trim();
    final status = t['currentStatus']?.toString() ?? '';
    final v = t['assignedVehicle'];
    final plate = v is Map ? (v['plateNumber'] ?? '').toString() : '';
    final extra = [
      if (status == 'On Job') 'on a job',
      if (plate.isNotEmpty) plate,
    ];
    final skill = _skilled(t) ? '' : ' (no ${widget.jobType} skill)';
    return '${name.isEmpty ? 'Technician' : name}${extra.isEmpty ? '' : ' · ${extra.join(' · ')}'}$skill';
  }

  @override
  Widget build(BuildContext context) {
    final list = _available;
    final hiddenBySkill = _onlineAll.length - _onlineAll.where(_skilled).length;
    final value =
        list.any((t) => t['_id']?.toString() == widget.value)
            ? widget.value
            : null;
    return AdminLabeledField(
      label: widget.label,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: DropdownButtonFormField<String?>(
                  // Keeps the keyboard from jumping back to the last text box.
                  onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
                  key: ValueKey('tech:$value:${list.length}:$_showAllSkills'),
                  initialValue: value,
                  isExpanded: true,
                  decoration: InputDecoration(
                    hintText:
                        _loading
                            ? 'Loading…'
                            : (list.isEmpty
                                ? 'No technician online for this job'
                                : 'Leave unassigned or pick'),
                  ),
                  items: [
                    const DropdownMenuItem<String?>(
                      value: null,
                      child: Text('Unassigned'),
                    ),
                    ...list.map(
                      (t) => DropdownMenuItem<String?>(
                        value: t['_id']?.toString(),
                        child: Text(_label(t), overflow: TextOverflow.ellipsis),
                      ),
                    ),
                  ],
                  onChanged: widget.enabled ? widget.onChanged : null,
                ),
              ),
              IconButton(
                tooltip: 'Refresh the list',
                onPressed: _loading ? null : _load,
                icon: const Icon(Icons.refresh),
              ),
            ],
          ),
          if (_error != null)
            Text(
              _error!,
              style: AdminTypography.caption.copyWith(color: AppColors.danger),
            ),
          if (!_showAllSkills && hiddenBySkill > 0)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: () => setState(() => _showAllSkills = true),
                child: Text('Show $hiddenBySkill online without this skill'),
              ),
            ),
        ],
      ),
    );
  }
}

/// Vehicle make + model pickers (models from /vehicle-models/by-make/:id).
class VehiclePicker extends StatefulWidget {
  const VehiclePicker({
    super.key,
    required this.make,
    required this.model,
    required this.onChanged,
    this.required = false,
  });

  final String? make;
  final String? model;
  final void Function(String? make, String? model) onChanged;
  final bool required;

  @override
  State<VehiclePicker> createState() => _VehiclePickerState();
}

class _VehiclePickerState extends State<VehiclePicker> {
  List<Map<String, dynamic>> _makes = [];
  List<String> _models = [];

  @override
  void initState() {
    super.initState();
    _loadMakes();
  }

  @override
  void didUpdateWidget(covariant VehiclePicker old) {
    super.didUpdateWidget(old);
    if (old.make != widget.make) _loadModels(widget.make);
  }

  Future<void> _loadMakes() async {
    final res = await DioHelper.getData(url: EndPoints.vehicleMakes);
    if (!mounted) return;
    if (res.data is Map && (res.data as Map)['makes'] is List) {
      setState(() {
        _makes =
            ((res.data as Map)['makes'] as List)
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList();
      });
      _loadModels(widget.make);
    }
  }

  Future<void> _loadModels(String? makeName) async {
    if (makeName == null || makeName.isEmpty) {
      setState(() => _models = []);
      return;
    }
    final make = _makes.firstWhere(
      (m) => m['makeName']?.toString().toLowerCase() == makeName.toLowerCase(),
      orElse: () => const {},
    );
    final id = make['_id']?.toString();
    if (id == null) {
      setState(() => _models = []);
      return;
    }
    final res = await DioHelper.getData(
      url: '${EndPoints.vehicleModels}/by-make/$id',
    );
    if (!mounted || widget.make != makeName) return;
    if (res.data is Map && (res.data as Map)['models'] is List) {
      setState(() {
        _models =
            ((res.data as Map)['models'] as List)
                .whereType<Map>()
                .map((m) => (m['modelName'] ?? '').toString())
                .where((s) => s.isNotEmpty)
                .toList();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final makeNames =
        _makes
            .map((m) => (m['makeName'] ?? '').toString())
            .where((s) => s.isNotEmpty)
            .toList();
    // A make or model from the customer app that is not in the list stays.
    if (widget.make != null &&
        widget.make!.isNotEmpty &&
        !makeNames.contains(widget.make)) {
      makeNames.insert(0, widget.make!);
    }
    final models = [..._models];
    if (widget.model != null &&
        widget.model!.isNotEmpty &&
        !models.contains(widget.model)) {
      models.insert(0, widget.model!);
    }
    if (!models.contains('Other')) models.add('Other');
    return Column(
      children: [
        AdminLabeledField(
          label: 'Make',
          required: widget.required,
          child: DropdownButtonFormField<String>(
            // Keeps the keyboard from jumping back to the last text box.
            onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
            key: ValueKey('make:${widget.make}:${makeNames.length}'),
            initialValue: makeNames.contains(widget.make) ? widget.make : null,
            isExpanded: true,
            items:
                makeNames
                    .map((m) => DropdownMenuItem(value: m, child: Text(m)))
                    .toList(),
            onChanged: (v) => widget.onChanged(v, null),
            decoration: const InputDecoration(hintText: 'Select make'),
          ),
        ),
        AdminLabeledField(
          label: 'Model',
          required: widget.required,
          child: DropdownButtonFormField<String>(
            // Keeps the keyboard from jumping back to the last text box.
            onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
            key: ValueKey(
              'model:${widget.make}:${widget.model}:${models.length}',
            ),
            initialValue: models.contains(widget.model) ? widget.model : null,
            isExpanded: true,
            items:
                models
                    .map((m) => DropdownMenuItem(value: m, child: Text(m)))
                    .toList(),
            onChanged: (v) => widget.onChanged(widget.make, v),
            decoration: const InputDecoration(hintText: 'Select model'),
          ),
        ),
      ],
    );
  }
}

/// Lead sources (GET /api/sources) with sub-sources.
class SourcePicker extends StatefulWidget {
  const SourcePicker({
    super.key,
    required this.sourceId,
    required this.subSource,
    required this.onChanged,
    this.preferName,
    this.enabled = true,
  });

  final String? sourceId;
  final String? subSource;
  final void Function(String? sourceId, String? subSource) onChanged;

  /// Picked when nothing is chosen yet ("SOS", "App").
  final String? preferName;
  final bool enabled;

  @override
  State<SourcePicker> createState() => _SourcePickerState();
}

class _SourcePickerState extends State<SourcePicker> {
  List<Map<String, dynamic>> _sources = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await DioHelper.getData(url: EndPoints.sources);
    if (!mounted) return;
    if (res.data is Map && (res.data as Map)['sources'] is List) {
      setState(() {
        _sources =
            ((res.data as Map)['sources'] as List)
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList();
      });
      if ((widget.sourceId == null || widget.sourceId!.isEmpty) &&
          widget.preferName != null) {
        final want = widget.preferName!.toLowerCase();
        final hit = _sources.where(
          (s) => s['mainSourceName']?.toString().toLowerCase() == want,
        );
        if (hit.isNotEmpty) {
          widget.onChanged(hit.first['_id']?.toString(), null);
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final ids =
        _sources
            .map((s) => s['_id']?.toString() ?? '')
            .where((s) => s.isNotEmpty)
            .toList();
    final selected = _sources.firstWhere(
      (s) => s['_id']?.toString() == widget.sourceId,
      orElse: () => const {},
    );
    final subs =
        (selected['subSources'] as List? ?? const [])
            .whereType<Map>()
            .map((s) => (s['name'] ?? s['subSourceName'] ?? '').toString())
            .where((s) => s.isNotEmpty)
            .toList();
    return Column(
      children: [
        AdminLabeledField(
          label: 'Source',
          required: true,
          child: DropdownButtonFormField<String>(
            // Keeps the keyboard from jumping back to the last text box.
            onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
            key: ValueKey('src:${widget.sourceId}:${ids.length}'),
            initialValue:
                ids.contains(widget.sourceId) ? widget.sourceId : null,
            isExpanded: true,
            items:
                _sources
                    .map(
                      (s) => DropdownMenuItem(
                        value: s['_id']?.toString(),
                        child: Text(
                          s['mainSourceName']?.toString() ?? 'Source',
                        ),
                      ),
                    )
                    .toList(),
            onChanged: widget.enabled ? (v) => widget.onChanged(v, null) : null,
            decoration: const InputDecoration(hintText: 'Select source'),
          ),
        ),
        if (subs.isNotEmpty)
          AdminLabeledField(
            label: 'Sub Source',
            child: DropdownButtonFormField<String>(
              // Keeps the keyboard from jumping back to the last text box.
              onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
              key: ValueKey('sub:${widget.sourceId}:${widget.subSource}'),
              initialValue:
                  subs.contains(widget.subSource) ? widget.subSource : null,
              isExpanded: true,
              items:
                  subs
                      .map((s) => DropdownMenuItem(value: s, child: Text(s)))
                      .toList(),
              onChanged:
                  widget.enabled
                      ? (v) => widget.onChanged(widget.sourceId, v)
                      : null,
              decoration: const InputDecoration(hintText: 'Optional'),
            ),
          ),
      ],
    );
  }
}
