import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../technicians/media.dart';
import '../technicians/technician_actions.dart';
import '../technicians/technician_api.dart';
import 'vehicle_api.dart';

/// Add New Vehicle (no [vehicleId]) or Edit Vehicle, full screen. True when saved.
Future<bool> openVehicleForm(BuildContext context, {String? vehicleId}) async {
  final saved = await Navigator.of(context).push<bool>(
    MaterialPageRoute(
      fullscreenDialog: true,
      builder:
          (_) => LeaveFormGuard(child: VehicleFormScreen(vehicleId: vehicleId)),
    ),
  );
  if (saved == true && context.mounted) {
    showToast(
      context,
      vehicleId == null
          ? 'The vehicle was successfully added.'
          : 'The vehicle was successfully updated.',
    );
  }
  return saved == true;
}

class VehicleFormScreen extends StatefulWidget {
  const VehicleFormScreen({super.key, this.vehicleId});
  final String? vehicleId;

  @override
  State<VehicleFormScreen> createState() => _VehicleFormScreenState();
}

class _VehicleFormScreenState extends State<VehicleFormScreen> {
  bool get _editing => widget.vehicleId != null;

  final _year = TextEditingController();
  final _plate = TextEditingController();
  final _vin = TextEditingController();
  final _color = TextEditingController();
  String _make = '';
  String _model = '';
  String _technician = '';
  String _expiry = '';
  final Map<String, PickedUpload> _files = {};

  List<Map> _makes = const [];
  List<Map> _models = const [];
  List<Map> _technicians = const [];
  bool _filled = false;
  bool _loading = true;
  bool _saving = false;
  String? _loadError;
  Map<String, String> _errors = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _year.dispose();
    _plate.dispose();
    _vin.dispose();
    _color.dispose();
    super.dispose();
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
          if (mounted) setState(() => _makes = _list(d, 'makes'));
        },
      ),
      DioHelper.getWithMemory(
        url: VehicleApi.models,
        onData: (d) {
          if (mounted) setState(() => _models = _list(d, 'models'));
        },
      ),
      if (_editing) ...[
        DioHelper.getWithMemory(
          url: VehicleApi.vehicle(widget.vehicleId!),
          onData: (d) {
            if (!_filled && mounted && d is Map && d['vehicle'] is Map) {
              _fill(d['vehicle'] as Map);
            }
          },
        ),
        DioHelper.getWithMemory(
          url: TechApi.technicians,
          query: const {'page': 1, 'limit': 100},
          onData: (d) {
            if (mounted) setState(() => _technicians = _list(d, 'technicians'));
          },
        ),
      ],
    ]);
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (_editing && !_filled) {
        _loadError =
            DioHelper.errorMessage(results[2]) ?? 'Could not load the vehicle';
      }
    });
  }

  void _fill(Map v) {
    _filled = true;
    setState(() {
      _make = idOf(v['make']);
      _model = idOf(v['model']);
      _year.text = txt(v, 'year');
      _plate.text = txt(v, 'plateNumber');
      _vin.text = txt(v, 'vinNumber');
      _color.text = txt(v, 'color');
      _technician = idOf(v['assignedTechnician']);
      _expiry = dayOf(v['estimaraExpiration']);
    });
  }

  Map<String, String> _validate() {
    final e = <String, String>{};
    if (_make.isEmpty) e['make'] = 'Select a make.';
    if (_model.isEmpty) e['model'] = 'Select a model.';
    final year = int.tryParse(_year.text.trim());
    final maxYear = DateTime.now().year + 1;
    if (_year.text.trim().isEmpty) {
      e['year'] = 'Year required.';
    } else if (year == null || year < 1900 || year > maxYear) {
      e['year'] = 'Enter a year from 1900 to $maxYear.';
    }
    if (_plate.text.trim().isEmpty) e['plateNumber'] = 'Plate Number required.';
    if (_vin.text.trim().isEmpty) e['vinNumber'] = 'VIN Number required.';
    if (_color.text.trim().isEmpty) e['color'] = 'Color required.';
    if (!_editing && _expiry.isEmpty) {
      e['expiry'] = 'Estimara expiration date is required.';
    }
    return e;
  }

  Future<void> _submit() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final errors = _validate();
    setState(() => _errors = errors);
    if (errors.isNotEmpty) {
      showToast(context, 'Please check the highlighted fields.', error: true);
      return;
    }
    final form = FormData();
    form.fields.addAll([
      MapEntry('make', _make),
      MapEntry('model', _model),
      MapEntry('year', _year.text.trim()),
      MapEntry('plateNumber', _plate.text.trim()),
      MapEntry('vinNumber', _vin.text.trim()),
      MapEntry('color', _color.text.trim()),
    ]);
    if (_editing) {
      // Always sent, so "No technician" or an empty date clears it.
      form.fields.add(MapEntry('assignedTechnician', _technician));
      form.fields.add(MapEntry('estimaraExpiration', _expiry));
    } else if (_expiry.isNotEmpty) {
      form.fields.add(MapEntry('estimaraExpiration', _expiry));
    }
    for (final f in _files.entries) {
      form.files.add(MapEntry(f.key, f.value.toMultipart()));
    }
    setState(() => _saving = true);
    final res =
        _editing
            ? await DioHelper.putData(
              url: VehicleApi.vehicle(widget.vehicleId!),
              data: form,
            )
            : await DioHelper.postData(url: VehicleApi.vehicles, data: form);
    if (!mounted) return;
    setState(() => _saving = false);
    if (DioHelper.isOk(res)) {
      final assignment =
          res.data is Map ? txt(res.data as Map, 'assignmentError') : '';
      if (assignment.isNotEmpty) showToast(context, assignment, error: true);
      Navigator.of(context).pop(true);
      return;
    }
    // The server says why ("Plate number already exists", a picture too large...).
    showToast(
      context,
      DioHelper.errorMessage(res) ??
          (_editing
              ? 'Failed to update vehicle. Please try again.'
              : 'Failed to create vehicle. Please try again.'),
      error: true,
    );
  }

  Widget _text(
    String label,
    TextEditingController c,
    String key, {
    String? hint,
    TextInputType? keyboard,
    List<TextInputFormatter>? formatters,
  }) {
    return AdminLabeledField(
      label: label,
      required: true,
      child: TextField(
        controller: c,
        keyboardType: keyboard,
        inputFormatters: formatters,
        textCapitalization:
            key == 'color'
                ? TextCapitalization.words
                : TextCapitalization.characters,
        decoration: InputDecoration(hintText: hint, errorText: _errors[key]),
        onChanged: (_) {
          if (_errors.containsKey(key)) setState(() => _errors.remove(key));
        },
      ),
    );
  }

  Widget _dropdown({
    required String label,
    required String value,
    required List<DropdownMenuItem<String>> items,
    required ValueChanged<String> onChanged,
    String? hint,
    String? error,
    bool required = true,
  }) {
    final known = items.any((i) => i.value == value);
    return AdminLabeledField(
      label: label,
      required: required,
      child: DropdownButtonFormField<String>(
        onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
        key: ValueKey('$label:$value:${items.length}'),
        initialValue: known ? value : null,
        isExpanded: true,
        items: items,
        onChanged: items.isEmpty ? null : (v) => onChanged(v ?? ''),
        decoration: InputDecoration(hintText: hint, errorText: error),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final title = _editing ? 'Edit Vehicle' : 'Add New Vehicle';
    final subtitle =
        _editing ? 'Update vehicle details' : 'Add your vehicle details';
    final models =
        _make.isEmpty
            ? const <Map>[]
            : _models.where((m) => txt(m, 'makeId') == _make).toList();
    final Widget body;
    if (_editing && !_filled) {
      body =
          _loading
              ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
              : Center(child: Text(_loadError ?? 'Could not load the vehicle'));
    } else {
      body = ListView(
        padding: kPagePadding,
        children: [
          AdminFormSection(
            title: 'Vehicle Information',
            children: [
              _dropdown(
                label: 'Make',
                value: _make,
                hint: _makes.isEmpty && _loading ? 'Loading…' : 'Select Make',
                error: _errors['make'],
                items: [
                  for (final m in _makes)
                    DropdownMenuItem(
                      value: txt(m, '_id'),
                      child: Text(txt(m, 'makeName')),
                    ),
                ],
                onChanged:
                    (v) => setState(() {
                      _make = v;
                      _model = '';
                      _errors.remove('make');
                    }),
              ),
              _dropdown(
                label: 'Model',
                value: _model,
                hint: _make.isEmpty ? 'Select Make First' : 'Select Model',
                error: _errors['model'],
                items: [
                  for (final m in models)
                    DropdownMenuItem(
                      value: txt(m, '_id'),
                      child: Text(txt(m, 'modelName')),
                    ),
                ],
                onChanged:
                    (v) => setState(() {
                      _model = v;
                      _errors.remove('model');
                    }),
              ),
              _text(
                'Year',
                _year,
                'year',
                keyboard: TextInputType.number,
                formatters: [
                  FilteringTextInputFormatter.digitsOnly,
                  LengthLimitingTextInputFormatter(4),
                ],
              ),
              _text('Plate Number', _plate, 'plateNumber', hint: 'ABC-123'),
              _text('VIN Number', _vin, 'vinNumber', hint: '1HGBH41JXMN109186'),
              _text('Color', _color, 'color', hint: 'White'),
              if (_editing)
                _dropdown(
                  label: 'Assigned Technician',
                  value: _technician,
                  required: false,
                  items: [
                    const DropdownMenuItem(
                      value: '',
                      child: Text('No technician'),
                    ),
                    for (final t in _technicians)
                      DropdownMenuItem(
                        value: techId(t),
                        child: Text(
                          '${techName(t)} - ${txt(t, 'phone')}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    // The current technician stays choosable while the list loads.
                    if (_technician.isNotEmpty &&
                        !_technicians.any((t) => techId(t) == _technician))
                      DropdownMenuItem(
                        value: _technician,
                        child: const Text('Current technician'),
                      ),
                  ],
                  onChanged: (v) => setState(() => _technician = v),
                ),
              UploadBox(
                label: 'Vehicle Image',
                required: !_editing,
                file: _files['vehicleImage'],
                onPicked: (f) => setState(() => _files['vehicleImage'] = f),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.lg),
          AdminFormSection(
            title: 'Required Documents',
            children: [
              UploadBox(
                label: 'Estimara Front',
                required: !_editing,
                file: _files['estimaraFront'],
                onPicked: (f) => setState(() => _files['estimaraFront'] = f),
              ),
              UploadBox(
                label: 'Estimara Back',
                required: !_editing,
                file: _files['estimaraBack'],
                onPicked: (f) => setState(() => _files['estimaraBack'] = f),
              ),
              DayField(
                label: 'Estimara Expiration Date',
                required: !_editing,
                allowClear: _editing,
                value: _expiry,
                error: _errors['expiry'],
                onChanged:
                    (v) => setState(() {
                      _expiry = v;
                      _errors.remove('expiry');
                    }),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.lg),
          AdminFormActions(
            onCancel: () => Navigator.of(context).maybePop(),
            onSave: _submit,
            saveLabel: _editing ? 'Save Changes' : 'Submit',
            loading: _saving,
          ),
          if (_editing)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.md),
              child: Text(
                'Choosing a technician moves this vehicle to them; whoever had it loses it.',
                style: AdminTypography.caption.copyWith(color: AppColors.muted),
              ),
            ),
        ],
      );
    }
    return Scaffold(
      backgroundColor: AppColors.pageBackground,
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.md,
                AppSpacing.md,
                AppSpacing.md,
                0,
              ),
              child: AdminDetailHeader(title: title, subtitle: subtitle),
            ),
            Expanded(child: body),
          ],
        ),
      ),
    );
  }
}
