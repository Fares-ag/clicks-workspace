import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import '../technicians/technician_api.dart';
import 'vehicle_api.dart';

/// One make with one of its models (or none yet), as a row of the website's
/// Vehicle Configuration table.
class VehicleTypeRow {
  const VehicleTypeRow({
    required this.make,
    required this.model,
    required this.makeId,
    this.modelId,
  });
  final String make;
  final String model;
  final String makeId;
  final String? modelId;
}

/// Makes joined with their models; a make without models is one row.
List<VehicleTypeRow> combineMakesAndModels(List<Map> makes, List<Map> models) {
  final byMake = <String, List<Map>>{};
  for (final m in models) {
    byMake.putIfAbsent(txt(m, 'makeId'), () => []).add(m);
  }
  return [
    for (final make in makes)
      if ((byMake[txt(make, '_id')] ?? const []).isEmpty)
        VehicleTypeRow(
          make: txt(make, 'makeName'),
          model: '',
          makeId: txt(make, '_id'),
        )
      else
        for (final model in byMake[txt(make, '_id')]!)
          VehicleTypeRow(
            make: txt(make, 'makeName'),
            model: txt(model, 'modelName'),
            makeId: txt(make, '_id'),
            modelId: txt(model, '_id'),
          ),
  ];
}

/// Vehicle Configuration (/vehicle-makes): every make and model, search,
/// Add New Vehicle Type and edit, as the website. Full admins only.
class VehicleMakesScreen extends StatefulWidget {
  const VehicleMakesScreen({super.key});

  @override
  State<VehicleMakesScreen> createState() => _VehicleMakesScreenState();
}

class _VehicleMakesScreenState extends State<VehicleMakesScreen> {
  List<Map> _makes = const [];
  List<Map> _models = const [];
  List<VehicleTypeRow> _rows = const [];
  List<VehicleTypeRow> _shown = const [];
  String _search = '';
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  static List<Map> _list(dynamic d, String key) =>
      d is Map && d[key] is List
          ? (d[key] as List).whereType<Map>().toList()
          : const [];

  Future<void> _load() async {
    final results = await Future.wait([
      DioHelper.getWithMemory(
        url: VehicleApi.makes,
        onData: (d) {
          _makes = _list(d, 'makes');
          _rebuild();
        },
      ),
      DioHelper.getWithMemory(
        url: VehicleApi.models,
        onData: (d) {
          _models = _list(d, 'models');
          _rebuild();
        },
      ),
    ]);
    if (!mounted) return;
    setState(() {
      _loading = false;
      final bad = results.where((r) => !DioHelper.isOk(r)).toList();
      _error =
          bad.isEmpty
              ? null
              : (DioHelper.errorMessage(bad.first) ??
                  'Could not load vehicle types');
    });
  }

  void _rebuild() {
    if (!mounted) return;
    setState(() {
      _rows = combineMakesAndModels(_makes, _models);
      _filter();
    });
  }

  void _filter() {
    final q = _search.toLowerCase();
    _shown =
        q.isEmpty
            ? _rows
            : _rows
                .where(
                  (r) =>
                      r.make.toLowerCase().contains(q) ||
                      r.model.toLowerCase().contains(q),
                )
                .toList();
  }

  Future<void> _open([VehicleTypeRow? editing]) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
      ),
      builder: (_) => _VehicleTypeSheet(makes: _makes, editing: editing),
    );
    if (saved == true && mounted) {
      showToast(context, 'Vehicle type saved');
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
          child: Container(
            padding: const EdgeInsets.all(AppSpacing.sm),
            decoration: AppDecorations.toolbar(),
            child: Row(
              children: [
                Expanded(
                  child: AdminSearchField(
                    hint: 'Search...',
                    onChanged:
                        (v) => setState(() {
                          _search = v.trim();
                          _filter();
                        }),
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                PrimaryButton(
                  label: 'Add',
                  compact: true,
                  icon: const Icon(Icons.add, size: 18, color: Colors.white),
                  onPressed: () => _open(),
                ),
              ],
            ),
          ),
        ),
        if (_error != null && _rows.isNotEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
            child: Text(
              _error!,
              style: AdminTypography.caption.copyWith(color: AppColors.danger),
            ),
          ),
        Expanded(
          child: RefreshIndicator(
            color: AppColors.primary,
            onRefresh: _load,
            child: _body(),
          ),
        ),
      ],
    );
  }

  Widget _body() {
    if (_loading && _rows.isEmpty) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    if (_shown.isEmpty) {
      return ListView(
        children: [
          SizedBox(
            height: 240,
            child: AdminEmptyState(
              message:
                  _rows.isEmpty && _error != null
                      ? _error!
                      : 'No vehicle types found',
            ),
          ),
        ],
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 96),
      itemCount: _shown.length,
      separatorBuilder: (_, __) => const SizedBox(height: 8),
      itemBuilder: (context, i) {
        final r = _shown[i];
        return DispatchCard(
          onTap: () => _open(r),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      r.make,
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      r.model.isEmpty ? 'No model yet' : r.model,
                      style: AdminTypography.caption.copyWith(
                        color: AppColors.muted,
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Edit',
                onPressed: () => _open(r),
                icon: const Icon(Icons.edit_outlined, color: AppColors.primary),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// The website's AddVehicleConfigModal: type or pick a make, type a model.
class _VehicleTypeSheet extends StatefulWidget {
  const _VehicleTypeSheet({required this.makes, this.editing});
  final List<Map> makes;
  final VehicleTypeRow? editing;

  @override
  State<_VehicleTypeSheet> createState() => _VehicleTypeSheetState();
}

class _VehicleTypeSheetState extends State<_VehicleTypeSheet> {
  late final _model = TextEditingController(text: widget.editing?.model ?? '');
  late String _make = widget.editing?.make ?? '';
  late String? _makeId = widget.editing?.makeId;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _model.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final make = _make.trim();
    final model = _model.text.trim();
    if (make.isEmpty || model.isEmpty) {
      setState(() => _error = 'Make and Model are required.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final failure = await _save(make, model);
    if (!mounted) return;
    if (failure == null) {
      Navigator.pop(context, true);
      return;
    }
    setState(() {
      _saving = false;
      _error = failure;
    });
  }

  /// Null when saved, else the reason.
  Future<String?> _save(String make, String model) async {
    const fail = 'Failed to save vehicle type. Please try again.';
    final editing = widget.editing;
    if (editing != null) {
      if (make != editing.make) {
        final res = await DioHelper.putData(
          url: VehicleApi.make(editing.makeId),
          data: {'makeName': make},
        );
        if (!DioHelper.isOk(res)) return DioHelper.errorMessage(res) ?? fail;
      }
      if (editing.modelId != null &&
          editing.modelId!.isNotEmpty &&
          model != editing.model) {
        final res = await DioHelper.putData(
          url: VehicleApi.model(editing.modelId!),
          data: {'modelName': model},
        );
        if (!DioHelper.isOk(res)) return DioHelper.errorMessage(res) ?? fail;
      }
      return null;
    }
    var makeId = _makeId;
    if (makeId == null || makeId.isEmpty) {
      final res = await DioHelper.postData(
        url: VehicleApi.makes,
        data: {'makeName': make, 'isActive': true},
      );
      if (!DioHelper.isOk(res)) return DioHelper.errorMessage(res) ?? fail;
      final created = res.data is Map ? (res.data as Map)['make'] : null;
      makeId = created is Map ? txt(created, '_id') : '';
      if (makeId.isEmpty) return fail;
    }
    final res = await DioHelper.postData(
      url: VehicleApi.models,
      data: {'modelName': model, 'makeId': makeId, 'isActive': true},
    );
    if (!DioHelper.isOk(res)) return DioHelper.errorMessage(res) ?? fail;
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Vehicle Configuration',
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
            Text(
              'Please enter the vehicle make and model',
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
            const SizedBox(height: AppSpacing.md),
            Text('Vehicle Information:', style: AdminTypography.label),
            const SizedBox(height: AppSpacing.sm),
            Text('Make*', style: AdminTypography.label),
            const SizedBox(height: 6),
            Autocomplete<Map>(
              initialValue: TextEditingValue(text: _make),
              displayStringForOption: (m) => txt(m, 'makeName'),
              optionsBuilder: (value) {
                final q = value.text.trim().toLowerCase();
                if (q.isEmpty) return const Iterable<Map>.empty();
                return widget.makes.where(
                  (m) => txt(m, 'makeName').toLowerCase().contains(q),
                );
              },
              onSelected:
                  (m) => setState(() {
                    _make = txt(m, 'makeName');
                    _makeId = txt(m, '_id');
                  }),
              fieldViewBuilder:
                  (context, controller, focus, onSubmit) => TextField(
                    controller: controller,
                    focusNode: focus,
                    textCapitalization: TextCapitalization.words,
                    decoration: const InputDecoration(
                      hintText: 'Enter or select make',
                    ),
                    onChanged:
                        (v) => setState(() {
                          _make = v;
                          // A typed make is a new one until one is picked from the list.
                          if (widget.editing == null) _makeId = null;
                        }),
                  ),
            ),
            const SizedBox(height: 14),
            Text('Model*', style: AdminTypography.label),
            const SizedBox(height: 6),
            TextField(
              controller: _model,
              textCapitalization: TextCapitalization.words,
              decoration: const InputDecoration(hintText: 'Enter model'),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Text(
                  _error!,
                  style: AdminTypography.body.copyWith(color: AppColors.danger),
                ),
              ),
            const SizedBox(height: AppSpacing.md),
            PrimaryButton(
              label: 'Submit',
              loading: _saving,
              onPressed: _saving ? null : _submit,
            ),
          ],
        ),
      ),
    );
  }
}
