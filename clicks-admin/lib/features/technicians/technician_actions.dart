import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'technician_api.dart';

/// The activation switch, as the website: switching off asks first, and asks
/// again (with force) when the technician is on a job. Returns the saved
/// value, or null when nothing changed.
Future<bool?> setTechnicianActive(
  BuildContext context,
  Map tech,
  bool wantActive,
) async {
  final id = techId(tech);
  final name = techName(tech, fallback: '');
  if (!wantActive) {
    final ok = await confirmAction(
      context,
      title: 'Deactivate technician',
      message:
          'Deactivate ${name.isEmpty ? 'this technician' : name}? They will be signed out of the technician app and will not receive jobs until reactivated.',
      confirm: 'Deactivate',
      danger: true,
    );
    if (!ok || !context.mounted) return null;
  }
  var res = await DioHelper.patchData(
    url: TechApi.toggleActive(id),
    data: {'isActive': wantActive, 'force': false},
  );
  if (!context.mounted) return null;
  final data = res.data;
  if (res.statusCode == 409 &&
      data is Map &&
      data['code'] == 'TECHNICIAN_HAS_ACTIVE_JOB') {
    final ref = txt(data, 'job_reference');
    final who = name.isEmpty ? 'Technician' : name;
    final again = await confirmAction(
      context,
      title: 'Technician is on a job',
      message:
          '$who has a job in progress${ref.isEmpty ? '' : ' ($ref)'}. Deactivating now locks them out of the app immediately — they will not be able to finish it — and removes them from the Live Map. Deactivate anyway?',
      confirm: 'Deactivate',
      danger: true,
    );
    if (!again || !context.mounted) return null;
    res = await DioHelper.patchData(
      url: TechApi.toggleActive(id),
      data: {'isActive': false, 'force': true},
    );
    if (!context.mounted) return null;
  }
  if (!DioHelper.isOk(res)) {
    showToast(
      context,
      DioHelper.errorMessage(res) ??
          "Could not change this technician's activation. Nothing was changed.",
      error: true,
    );
    return null;
  }
  final body = res.data;
  final saved =
      body is Map && body['technician'] is Map
          ? (body['technician'] as Map)['isActive'] != false
          : wantActive;
  final who = name.isEmpty ? 'Technician' : name;
  showToast(
    context,
    saved ? '$who is active again.' : '$who has been deactivated.',
  );
  return saved;
}

/// "Assign vehicle" as the website's dropdown: pick a vehicle (or Unassign
/// Vehicle), then save; a vehicle another technician holds is moved after
/// a confirmation. Returns true when something changed.
Future<bool> assignVehicleFlow(BuildContext context, Map tech) async {
  final id = techId(tech);
  final current = tech['assignedVehicle'];
  final choice = await showModalBottomSheet<_VehicleChoice>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
    ),
    builder:
        (_) => _VehicleSheet(
          technicianId: id,
          hasVehicle:
              current is Map || (current is String && current.isNotEmpty),
        ),
  );
  if (choice == null || !context.mounted) return false;

  final vehicleId = choice.vehicle == null ? null : txt(choice.vehicle, '_id');
  var res = await DioHelper.patchData(
    url: TechApi.assignVehicle(id),
    data: {'vehicleId': vehicleId},
  );
  if (!context.mounted) return false;
  final data = res.data;
  if (vehicleId != null &&
      res.statusCode == 409 &&
      !(data is Map && data['code'] == 'VEHICLE_CHANGED')) {
    final assignedTo =
        data is Map && txt(data, 'assignedTo').isNotEmpty
            ? txt(data, 'assignedTo')
            : 'another technician';
    final ok = await confirmAction(
      context,
      title: 'Reassign Vehicle',
      message:
          'This vehicle is currently assigned to $assignedTo. Are you sure you want to reassign it to this technician?',
      confirm: 'Reassign',
    );
    if (!ok || !context.mounted) return false;
    res = await DioHelper.patchData(
      url: TechApi.assignVehicle(id),
      data: {'vehicleId': vehicleId, 'reassign': true},
    );
    if (!context.mounted) return false;
    return reportResult(
      context,
      res,
      success: 'Vehicle reassigned successfully',
      failure: 'Failed to reassign vehicle. Please try again.',
    );
  }
  return reportResult(
    context,
    res,
    success:
        vehicleId == null
            ? 'Vehicle unassigned successfully'
            : 'Vehicle assigned successfully',
    failure: 'Failed to assign vehicle. Please try again.',
  );
}

class _VehicleChoice {
  const _VehicleChoice(this.vehicle);
  final Map? vehicle;
}

class _VehicleSheet extends StatefulWidget {
  const _VehicleSheet({required this.technicianId, required this.hasVehicle});
  final String technicianId;
  final bool hasVehicle;

  @override
  State<_VehicleSheet> createState() => _VehicleSheetState();
}

class _VehicleSheetState extends State<_VehicleSheet> {
  static const _vehiclesQuery = {'page': 1, 'limit': 100, 'search': ''};
  List<Map> _vehicles = [];
  // Vehicle id -> (technician name, technician id).
  Map<String, (String, String)> _holders = {};
  List<Map> _shown = [];
  String _search = '';
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final results = await Future.wait([
      DioHelper.getWithMemory(
        url: '/vehicles',
        query: _vehiclesQuery,
        onData: _setVehicles,
      ),
      DioHelper.getWithMemory(url: TechApi.roster, onData: _setRoster),
    ]);
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(results[0]) && _vehicles.isEmpty) {
        _error =
            DioHelper.errorMessage(results[0]) ?? 'Could not load vehicles';
      }
    });
  }

  void _setVehicles(dynamic data) {
    final list =
        data is Map && data['vehicles'] is List
            ? data['vehicles'] as List
            : const [];
    if (!mounted) return;
    setState(() {
      _vehicles = list.whereType<Map>().toList();
      _filter();
    });
  }

  void _setRoster(dynamic data) {
    final list =
        data is Map && data['technicians'] is List
            ? data['technicians'] as List
            : const [];
    final holders = <String, (String, String)>{};
    for (final t in list.whereType<Map>()) {
      final v = t['assignedVehicle'];
      final vid = v is Map ? txt(v, '_id') : (v?.toString() ?? '');
      if (vid.isNotEmpty) holders[vid] = (techName(t), techId(t));
    }
    if (!mounted) return;
    setState(() => _holders = holders);
  }

  void _filter() {
    final q = _search.toLowerCase();
    _shown =
        q.isEmpty
            ? _vehicles
            : _vehicles.where((v) {
              final make =
                  v['make'] is Map ? txt(v['make'] as Map, 'makeName') : '';
              final model =
                  v['model'] is Map ? txt(v['model'] as Map, 'modelName') : '';
              return make.toLowerCase().contains(q) ||
                  model.toLowerCase().contains(q) ||
                  txt(v, 'plateNumber').toLowerCase().contains(q);
            }).toList();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.75,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 8, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'Assign vehicle',
                      style: AdminTypography.heading,
                    ),
                  ),
                  IconButton(
                    tooltip: 'Close',
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: AdminSearchField(
                hint: 'Search...',
                onChanged:
                    (v) => setState(() {
                      _search = v.trim();
                      _filter();
                    }),
              ),
            ),
            const SizedBox(height: 8),
            if (widget.hasVehicle)
              ListTile(
                leading: const Icon(Icons.link_off, color: AppColors.danger),
                title: const Text('Unassign Vehicle'),
                onTap: () => Navigator.pop(context, const _VehicleChoice(null)),
              ),
            if (widget.hasVehicle) const Divider(height: 1),
            Expanded(child: _list()),
          ],
        ),
      ),
    );
  }

  Widget _list() {
    if (_loading && _vehicles.isEmpty) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    if (_shown.isEmpty) {
      return Center(
        child: Text(
          _error ?? 'No vehicles found',
          style: AdminTypography.caption,
        ),
      );
    }
    return ListView.builder(
      itemCount: _shown.length,
      itemBuilder: (context, i) {
        final v = _shown[i];
        final holder = _holders[txt(v, '_id')];
        final heldByOther = holder != null && holder.$2 != widget.technicianId;
        return Opacity(
          opacity: heldByOther ? 0.6 : 1,
          child: ListTile(
            leading: const Icon(
              Icons.directions_car_outlined,
              color: AppColors.primary,
            ),
            title: Text(vehicleLabel(v)),
            subtitle:
                heldByOther
                    ? Text(
                      'Assigned to ${holder.$1}',
                      style: AdminTypography.caption.copyWith(
                        color: AppColors.warning,
                      ),
                    )
                    : (v['isActive'] == false ? const Text('Inactive') : null),
            onTap: () => Navigator.pop(context, _VehicleChoice(v)),
          ),
        );
      },
    );
  }
}

/// The page padding all technician and vehicle pages use.
const kPagePadding = EdgeInsets.fromLTRB(
  AppSpacing.md,
  AppSpacing.md,
  AppSpacing.md,
  AppSpacing.xxl,
);
