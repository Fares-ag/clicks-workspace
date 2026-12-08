import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import '../technicians/technician_api.dart';
import 'vehicle_api.dart';

/// Vehicle Models (/vehicle-models): filter by make, add, edit, delete and
/// the Active flag, as the website. Full admins only.
class VehicleModelsScreen extends StatefulWidget {
  const VehicleModelsScreen({super.key});

  @override
  State<VehicleModelsScreen> createState() => _VehicleModelsScreenState();
}

class _VehicleModelsScreenState extends State<VehicleModelsScreen> {
  List<Map> _makes = const [];
  Map<String, String> _makeNames = const {};
  List<Map> _models = const [];
  String _makeFilter = '';
  bool _loading = true;
  String? _error;
  String? _deleting;

  @override
  void initState() {
    super.initState();
    _loadMakes();
    _loadModels();
  }

  static List<Map> _list(dynamic d, String key) =>
      d is Map && d[key] is List
          ? (d[key] as List).whereType<Map>().toList()
          : const [];

  Future<void> _loadMakes() => DioHelper.getWithMemory(
    url: VehicleApi.makes,
    onData: (d) {
      if (!mounted) return;
      final makes = _list(d, 'makes');
      setState(() {
        _makes = makes;
        _makeNames = {for (final m in makes) txt(m, '_id'): txt(m, 'makeName')};
      });
    },
  );

  Future<void> _loadModels() async {
    final filter = _makeFilter;
    setState(() => _loading = true);
    final res = await DioHelper.getWithMemory(
      url: VehicleApi.models,
      query: filter.isEmpty ? null : {'makeId': filter},
      onData: (d) {
        if (mounted && filter == _makeFilter) {
          setState(() => _models = _list(d, 'models'));
        }
      },
    );
    if (!mounted || filter != _makeFilter) return;
    setState(() {
      _loading = false;
      _error =
          DioHelper.isOk(res)
              ? null
              : (DioHelper.errorMessage(res) ?? 'Could not load models');
    });
  }

  Future<void> _open([Map? editing]) async {
    final saved = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
      ),
      builder: (_) => _ModelSheet(makes: _makes, editing: editing),
    );
    if (saved != null && mounted) {
      showToast(context, saved);
      await _loadModels();
    }
  }

  Future<void> _delete(Map model) async {
    final ok = await confirmAction(
      context,
      title: 'Delete this model?',
      message:
          '${_makeNames[txt(model, 'makeId')] ?? ''} ${txt(model, 'modelName')}'
              .trim(),
      confirm: 'Yes',
      cancel: 'No',
      danger: true,
    );
    if (!ok || !mounted) return;
    setState(() => _deleting = txt(model, '_id'));
    final res = await DioHelper.deleteData(
      url: VehicleApi.model(txt(model, '_id')),
    );
    if (!mounted) return;
    setState(() => _deleting = null);
    if (reportResult(
      context,
      res,
      success: 'Vehicle model deleted',
      failure: 'Delete failed',
    )) {
      await _loadModels();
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
                  child: DropdownButtonFormField<String>(
                    key: ValueKey('filter:$_makeFilter:${_makes.length}'),
                    initialValue: _makeFilter,
                    isExpanded: true,
                    decoration: const InputDecoration(
                      hintText: 'Filter by Make',
                    ),
                    items: [
                      const DropdownMenuItem(
                        value: '',
                        child: Text('All makes'),
                      ),
                      for (final m in _makes)
                        DropdownMenuItem(
                          value: txt(m, '_id'),
                          child: Text(txt(m, 'makeName')),
                        ),
                    ],
                    onChanged: (v) {
                      setState(() => _makeFilter = v ?? '');
                      _loadModels();
                    },
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                PrimaryButton(
                  label: 'Add Model',
                  compact: true,
                  icon: const Icon(Icons.add, size: 18, color: Colors.white),
                  onPressed: () => _open(),
                ),
              ],
            ),
          ),
        ),
        if (_error != null && _models.isNotEmpty)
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
            onRefresh: () => Future.wait([_loadMakes(), _loadModels()]),
            child: _body(),
          ),
        ),
      ],
    );
  }

  Widget _body() {
    if (_loading && _models.isEmpty) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    if (_models.isEmpty) {
      return ListView(
        children: [
          SizedBox(
            height: 240,
            child: AdminEmptyState(message: _error ?? 'No vehicle models'),
          ),
        ],
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 96),
      itemCount: _models.length,
      separatorBuilder: (_, __) => const SizedBox(height: 8),
      itemBuilder: (context, i) {
        final m = _models[i];
        final id = txt(m, '_id');
        final active = m['isActive'] != false;
        return DispatchCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      txt(m, 'modelName'),
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  Text(
                    'Active: ${active ? 'Yes' : 'No'}',
                    style: AdminTypography.caption.copyWith(
                      color: active ? AppColors.success : AppColors.muted,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
              InfoLine(
                Icons.directions_car_outlined,
                'Make: ${_makeNames[txt(m, 'makeId')] ?? '-'}',
              ),
              CardActions(
                children: [
                  SmallAction(
                    label: 'Edit',
                    icon: Icons.edit_outlined,
                    onPressed: () => _open(m),
                  ),
                  SmallAction(
                    label: 'Delete',
                    icon: Icons.delete_outline,
                    loading: _deleting == id,
                    onPressed: () => _delete(m),
                  ),
                ],
              ),
            ],
          ),
        );
      },
    );
  }
}

/// Add Vehicle Model / Edit Vehicle Model. Pops with the success message.
class _ModelSheet extends StatefulWidget {
  const _ModelSheet({required this.makes, this.editing});
  final List<Map> makes;
  final Map? editing;

  @override
  State<_ModelSheet> createState() => _ModelSheetState();
}

class _ModelSheetState extends State<_ModelSheet> {
  late final _name = TextEditingController(
    text: txt(widget.editing, 'modelName'),
  );
  late String _makeId = txt(widget.editing, 'makeId');
  late bool _active =
      widget.editing == null || widget.editing!['isActive'] != false;
  String? _makeError;
  String? _nameError;
  bool _saving = false;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    setState(() {
      _makeError = _makeId.isEmpty ? 'Please select make' : null;
      _nameError = name.isEmpty ? 'Please enter model name' : null;
    });
    if (_makeError != null || _nameError != null) return;
    setState(() => _saving = true);
    final body = {'makeId': _makeId, 'modelName': name, 'isActive': _active};
    final editing = widget.editing;
    final res =
        editing != null
            ? await DioHelper.putData(
              url: VehicleApi.model(txt(editing, '_id')),
              data: body,
            )
            : await DioHelper.postData(url: VehicleApi.models, data: body);
    if (!mounted) return;
    setState(() => _saving = false);
    if (DioHelper.isOk(res)) {
      Navigator.pop(
        context,
        editing != null ? 'Vehicle model updated' : 'Vehicle model created',
      );
      return;
    }
    showToast(
      context,
      DioHelper.errorMessage(res) ?? 'Operation failed',
      error: true,
    );
  }

  @override
  Widget build(BuildContext context) {
    final editing = widget.editing != null;
    final known = widget.makes.any((m) => txt(m, '_id') == _makeId);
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
                    editing ? 'Edit Vehicle Model' : 'Add Vehicle Model',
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
            const SizedBox(height: AppSpacing.sm),
            Text('Make*', style: AdminTypography.label),
            const SizedBox(height: 6),
            DropdownButtonFormField<String>(
              initialValue: known ? _makeId : null,
              isExpanded: true,
              decoration: InputDecoration(
                hintText: 'Select make',
                errorText: _makeError,
              ),
              items: [
                for (final m in widget.makes)
                  DropdownMenuItem(
                    value: txt(m, '_id'),
                    child: Text(txt(m, 'makeName')),
                  ),
              ],
              onChanged:
                  (v) => setState(() {
                    _makeId = v ?? '';
                    _makeError = null;
                  }),
            ),
            const SizedBox(height: 14),
            Text('Model Name*', style: AdminTypography.label),
            const SizedBox(height: 6),
            TextField(
              controller: _name,
              textCapitalization: TextCapitalization.words,
              decoration: InputDecoration(errorText: _nameError),
            ),
            const SizedBox(height: 8),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Active'),
              subtitle: Text(_active ? 'Active' : 'Inactive'),
              value: _active,
              activeThumbColor: Colors.white,
              activeTrackColor: AppColors.success,
              onChanged: (v) => setState(() => _active = v),
            ),
            const SizedBox(height: AppSpacing.md),
            Row(
              children: [
                Expanded(
                  child: PrimaryButton(
                    label: 'Cancel',
                    outlined: true,
                    onPressed: _saving ? null : () => Navigator.pop(context),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: PrimaryButton(
                    label: editing ? 'Update' : 'Create',
                    loading: _saving,
                    onPressed: _saving ? null : _submit,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
