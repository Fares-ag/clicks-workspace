import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/constants/job_types.dart';
import '../../core/forms/dispatch_fields.dart';
import '../../core/forms/form_fields.dart';
import '../../core/helper/phone_utils.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';

/// Add Lead / Edit Lead — mirrors clicks-interface AddNewLead.jsx.
///
/// From a booking (`serviceRequestData`, the booking row): the customer,
/// car, service, place, note and time come from the booking and the source
/// starts as "App". An edit sends only the fields that changed (an edit to
/// the notes used to rewrite the phone number, dispatcher QA 28 Nov).
class AddLeadScreen extends StatefulWidget {
  const AddLeadScreen({super.key, this.serviceRequestData, this.leadId});
  final Map<String, dynamic>? serviceRequestData;
  final String? leadId;

  @override
  State<AddLeadScreen> createState() => _AddLeadScreenState();
}

class _AddLeadScreenState extends State<AddLeadScreen> {
  final _clientName = TextEditingController();
  final _email = TextEditingController();
  final _inquiry = TextEditingController();
  final _notes = TextEditingController();
  final _location = TextEditingController();
  final _locationLabel = TextEditingController();
  final _customerNote = TextEditingController();
  final _year = TextEditingController();
  final _plate = TextEditingController();
  final _vin = TextEditingController();

  // The country the app works in (+974 when not known).
  String _countryCode = phoneDefaultCode();
  String _localPhone = '';
  String? _phoneError;
  String? _sourceId;
  String? _subSource;
  String? _make;
  String? _model;
  String _serviceType = '';
  String? _timing;
  DateTime? _preferred;
  bool _saving = false;
  bool _loading = false;

  /// The saved lead's status (edit): a converted lead cannot be edited.
  String _status = '';

  String? _customerId;
  String? _customerVehicleId;
  String? _serviceRequestId;

  /// What the form held when it opened (edit), to send only what changed.
  Map<String, dynamic>? _initial;

  bool get _isEdit => widget.leadId != null && widget.leadId!.isNotEmpty;
  bool get _fromBooking => widget.serviceRequestData != null && !_isEdit;

  @override
  void initState() {
    super.initState();
    _location.addListener(() => setState(() {}));
    if (_isEdit) {
      _loading = true;
      _loadLead();
    } else {
      _prefillFromBooking();
    }
  }

  @override
  void dispose() {
    for (final c in [
      _clientName,
      _email,
      _inquiry,
      _notes,
      _location,
      _locationLabel,
      _customerNote,
      _year,
      _plate,
      _vin,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  void _prefillFromBooking() {
    final sr = widget.serviceRequestData;
    if (sr == null) return;
    String known(dynamic v) {
      final s = (v ?? '').toString().trim();
      return s == 'Unknown' ? '' : s;
    }

    final customer = sr['customer'] is Map ? sr['customer'] as Map : const {};
    final phone = (customer['phone'] ?? '').toString();
    _countryCode = countryCodeFromPhone(phone);
    _localPhone = toLocalDigits(phone, _countryCode);
    _clientName.text = known(customer['name']);
    _customerId = sr['customer_id']?.toString();
    _customerVehicleId = sr['customer_vehicle_id']?.toString();
    _serviceRequestId = (sr['service_request_id'] ?? sr['_id'])?.toString();
    _inquiry.text = (sr['service_type'] ?? '').toString();
    _serviceType = (sr['service_type'] ?? '').toString();
    _timing = sr['timing']?.toString();
    if (_timing == 'scheduled') {
      _preferred = QatarDate.parse(sr['scheduled_for']);
    }
    final loc = sr['location'];
    if (loc is Map) {
      _location.text = (loc['coordinates'] ?? '').toString();
      _locationLabel.text = (loc['address'] ?? '').toString();
    }
    _customerNote.text = (sr['note'] ?? sr['customer_note'] ?? '').toString();
    final v = sr['vehicle'] is Map ? sr['vehicle'] as Map : const {};
    final make = known(v['make']);
    final model = known(v['model']);
    _make = make.isEmpty ? null : make;
    _model = model.isEmpty ? null : model;
    _year.text = known(v['year']);
    _plate.text = known(v['plate']);
  }

  Future<void> _loadLead() async {
    final res = await DioHelper.getData(url: EndPoints.lead(widget.leadId!));
    if (!mounted) return;
    if (!DioHelper.isOk(res) || res.data is! Map) {
      setState(() => _loading = false);
      showToast(
        context,
        DioHelper.errorMessage(res) ?? 'Lead not found',
        error: true,
      );
      return;
    }
    final data = res.data as Map;
    final lead = Map<String, dynamic>.from((data['lead'] ?? data) as Map);
    String s(String k) => (lead[k] ?? '').toString();
    final source = lead['source'];
    final phone = s('clientMobileNumber');
    _countryCode = countryCodeFromPhone(phone);
    _localPhone = toLocalDigits(phone, _countryCode);
    _clientName.text = s('clientName');
    _email.text = s('clientEmail');
    _inquiry.text = s('inquiry');
    _notes.text = s('internalNotes');
    _location.text = s('location');
    _locationLabel.text = s('location_label');
    _customerNote.text = s('customer_note');
    _year.text = lead['vehicleYear'] == null ? '' : s('vehicleYear');
    _plate.text = s('licensePlate');
    _vin.text = s('vinNumber');
    _make = s('vehicleMake').isEmpty ? null : s('vehicleMake');
    _model = s('vehicleModel').isEmpty ? null : s('vehicleModel');
    _serviceType =
        s('suggestedJobType').isNotEmpty
            ? s('suggestedJobType')
            : s('serviceType');
    _timing = s('timing').isEmpty ? null : s('timing');
    _preferred = QatarDate.parse(lead['preferredDateTime']);
    _sourceId =
        source is Map
            ? (source['_id'] ?? source['id'])?.toString()
            : source?.toString();
    _subSource = s('subSource');
    _status = s('status');
    _initial = _payload();
    setState(() => _loading = false);
  }

  Map<String, dynamic> _payload() => {
    'clientName': _clientName.text.trim(),
    'clientMobileNumber': toE164(_localPhone, _countryCode),
    'clientEmail': _email.text.trim(),
    'inquiry': _inquiry.text.trim(),
    'internalNotes': _notes.text.trim(),
    'serviceType': _serviceType,
    'timing': _timing,
    'preferredDateTime':
        _preferred == null ? null : QatarDate.toServer(_preferred!),
    'location': _location.text.trim(),
    'location_label': _locationLabel.text.trim(),
    'customer_note': _customerNote.text.trim(),
    'vehicleMake': _make ?? '',
    'vehicleModel': _model ?? '',
    // An emptied year box clears the year.
    'vehicleYear': int.tryParse(_year.text.trim()),
    'licensePlate': _plate.text.trim(),
    'vinNumber': _vin.text.trim(),
    'source': _sourceId,
    'subSource': _subSource ?? '',
  };

  Future<void> _save() async {
    if (_clientName.text.trim().isEmpty) {
      showToast(context, 'Enter the client name', error: true);
      return;
    }
    if (!isValidLocalPhone(_localPhone, _countryCode)) {
      setState(
        () =>
            _phoneError =
                _countryCode == otherCountryCode
                    ? 'Type the full number with its country code (e.g. 447700900123)'
                    : 'Enter the ${localLengthHint(_countryCode)} local number',
      );
      return;
    }
    if (_inquiry.text.trim().isEmpty) {
      showToast(context, 'Enter what the customer needs', error: true);
      return;
    }
    if (_sourceId == null || _sourceId!.isEmpty) {
      showToast(context, 'Pick the source', error: true);
      return;
    }

    final now = _payload();
    Map<String, dynamic> body;
    if (_isEdit) {
      final before = _initial ?? const {};
      body = {
        for (final e in now.entries)
          if ('${e.value ?? ''}' != '${before[e.key] ?? ''}') e.key: e.value,
      };
      if (body.isEmpty) {
        Navigator.of(context).pop(false);
        return;
      }
    } else {
      body = {
        ...now,
        if (_customerId != null && _customerId!.isNotEmpty)
          'customer_id': _customerId,
        if (_customerVehicleId != null && _customerVehicleId!.isNotEmpty)
          'customer_vehicle_id': _customerVehicleId,
        if (_serviceRequestId != null && _serviceRequestId!.isNotEmpty)
          'service_request_id': _serviceRequestId,
      };
    }

    setState(() => _saving = true);
    final res =
        _isEdit
            ? await DioHelper.patchData(
              url: EndPoints.lead(widget.leadId!),
              data: body,
            )
            : await DioHelper.postData(url: EndPoints.leads, data: body);
    if (!mounted) return;
    setState(() => _saving = false);
    if (!DioHelper.isOk(res)) {
      showToast(
        context,
        DioHelper.errorMessage(res) ??
            (_isEdit ? 'Could not save the lead' : 'Could not create the lead'),
        error: true,
      );
      return;
    }
    if (_isEdit) {
      showToast(context, 'Lead saved');
      Navigator.of(context).pop(true);
      return;
    }
    final data = res.data is Map ? res.data as Map : const {};
    final lead = data['lead'];
    final id =
        lead is Map ? (lead['lead_id'] ?? lead['_id'])?.toString() : null;
    showToast(context, 'Lead created successfully');
    // Saved anyway; say which open lead it may repeat (the website shows this
    // on the new lead's page).
    final dup = data['possible_duplicate'];
    var openId = id;
    if (dup is Map && (dup['lead_id'] ?? '').toString() != (id ?? '')) {
      final other = await _askAboutDuplicate(Map<String, dynamic>.from(dup));
      if (!mounted) return;
      if (other) openId = dup['lead_id']?.toString();
    }
    if (openId != null && openId.isNotEmpty) {
      Navigator.of(context).pushReplacementNamed(Routes.leadDetailPath(openId));
    } else {
      Navigator.of(context).pop(true);
    }
  }

  /// "This caller may already be logged." True = open that lead instead.
  Future<bool> _askAboutDuplicate(Map<String, dynamic> dup) async {
    String s(String k) => (dup[k] ?? '').toString().trim();
    final parts = [
      s('clientName'),
      if (s('inquiry').isNotEmpty) '\u201c${s('inquiry')}\u201d',
      if (dup['createdAt'] != null)
        'received ${QatarDate.formatDateTime(dup['createdAt'])}',
    ].where((p) => p.isNotEmpty).join(', ');
    final open = await showDialog<bool>(
      context: context,
      builder:
          (ctx) => AlertDialog(
            title: const Text('This caller may already be logged'),
            content: Text(
              'An open lead for ${s('clientMobileNumber')} exists: $parts.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Open the new lead'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('Open that lead'),
              ),
            ],
          ),
    );
    return open == true;
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    if (_isEdit && _status == 'converted') {
      return AdminPageContent(
        children: [
          const AdminDetailHeader(title: 'Edit Lead'),
          const SizedBox(height: 16),
          AdminCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'This lead is already a job and cannot be edited.',
                  style: AdminTypography.body,
                ),
                const SizedBox(height: 12),
                OutlinedButton(
                  onPressed: () => Navigator.of(context).maybePop(),
                  child: const Text('Back to lead'),
                ),
              ],
            ),
          ),
        ],
      );
    }
    final lockContact = _fromBooking;
    final serviceTypes = [
      if (_serviceType.isNotEmpty &&
          !kJobTypes.any((t) => t.value == _serviceType))
        _serviceType,
      for (final t in kJobTypes) t.value,
    ];
    return AdminPageContent(
      children: [
        AdminDetailHeader(
          title: _isEdit ? 'Edit Lead' : 'Add New Lead',
          subtitle:
              _fromBooking
                  ? 'Filled from the customer\'s booking'
                  : _isEdit
                  ? 'Fix details before converting to a job'
                  : null,
        ),
        const SizedBox(height: 16),
        AdminCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AdminFormSection(
                title: 'Contact',
                children: [
                  AdminLabeledField(
                    label: 'Client Name',
                    required: true,
                    child: TextField(
                      controller: _clientName,
                      readOnly: lockContact,
                      textCapitalization: TextCapitalization.words,
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Client Phone Number',
                    required: true,
                    child: PhoneInputField(
                      localDigits: _localPhone,
                      countryCode: _countryCode,
                      error: _phoneError,
                      enabled: !lockContact,
                      onLocalChanged:
                          (v) => setState(() {
                            _localPhone = v;
                            _phoneError = null;
                          }),
                      onCountryChanged: (c) => setState(() => _countryCode = c),
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Client Email',
                    child: TextField(
                      controller: _email,
                      keyboardType: TextInputType.emailAddress,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              AdminFormSection(
                title: 'Inquiry',
                children: [
                  AdminLabeledField(
                    label: 'What did they inquire about?',
                    required: true,
                    child: TextField(
                      controller: _inquiry,
                      maxLines: 3,
                      minLines: 2,
                      decoration: const InputDecoration(
                        hintText:
                            'Describe the service need, symptoms, or questions',
                      ),
                    ),
                  ),
                  SourcePicker(
                    sourceId: _sourceId,
                    subSource: _subSource,
                    preferName: _fromBooking ? 'App' : null,
                    onChanged:
                        (id, sub) => setState(() {
                          _sourceId = id;
                          _subSource = sub;
                        }),
                  ),
                  AdminLabeledField(
                    label: 'Location (optional)',
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        TextField(
                          controller: _location,
                          maxLines: 2,
                          minLines: 1,
                          decoration: const InputDecoration(
                            hintText:
                                'Address, lat/lng, or Google Maps / Waze link',
                          ),
                        ),
                        LocationPreview(value: _location.text),
                      ],
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Address for the technician (optional)',
                    child: TextField(
                      controller: _locationLabel,
                      maxLength: 500,
                      decoration: const InputDecoration(
                        counterText: '',
                        hintText: 'Tower 12, The Pearl',
                      ),
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Note for the technician (optional)',
                    child: TextField(
                      controller: _customerNote,
                      maxLength: 500,
                      maxLines: 2,
                      minLines: 1,
                      decoration: const InputDecoration(
                        counterText: '',
                        hintText: 'Basement B2, slot 45, gate code 1234',
                      ),
                    ),
                  ),
                  AdminDropdown<String>(
                    label: 'Service type',
                    value: _serviceType.isEmpty ? null : _serviceType,
                    items: serviceTypes,
                    itemLabel: jobTypeLabel,
                    onChanged: (v) => setState(() => _serviceType = v ?? ''),
                  ),
                  AdminLabeledField(
                    label: 'When',
                    child: Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final t in const [
                          ('', 'Not said'),
                          ('immediate', 'Now'),
                          ('scheduled', 'At a chosen time'),
                        ])
                          ChoiceChip(
                            label: Text(t.$2),
                            selected: (_timing ?? '') == t.$1,
                            onSelected:
                                (_) => setState(
                                  () => _timing = t.$1.isEmpty ? null : t.$1,
                                ),
                          ),
                      ],
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Preferred date & time (Qatar time)',
                    child: DateTimePickerField(
                      value: _preferred,
                      onChanged:
                          (dt) => setState(() {
                            _preferred = dt;
                            // Picking a time says when, unless "When" was chosen.
                            if ((_timing ?? '').isEmpty) {
                              _timing = 'scheduled';
                            }
                          }),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              AdminFormSection(
                title: 'Vehicle (optional)',
                children: [
                  VehiclePicker(
                    make: _make,
                    model: _model,
                    required: false,
                    onChanged:
                        (make, model) => setState(() {
                          _make = make;
                          _model = model;
                        }),
                  ),
                  AdminLabeledField(
                    label: 'Year',
                    child: TextField(
                      controller: _year,
                      keyboardType: TextInputType.number,
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Plate',
                    child: TextField(controller: _plate),
                  ),
                  AdminLabeledField(
                    label: 'VIN',
                    child: TextField(controller: _vin),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              AdminFormSection(
                title: 'Internal',
                children: [
                  AdminLabeledField(
                    label: 'Internal notes',
                    child: TextField(
                      controller: _notes,
                      maxLines: 3,
                      minLines: 1,
                      maxLength: 2000,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              AdminFormActions(
                onCancel: () => Navigator.of(context).maybePop(),
                onSave: _save,
                saveLabel: _isEdit ? 'Save changes' : 'Create Lead',
                loading: _saving,
              ),
            ],
          ),
        ),
      ],
    );
  }
}
