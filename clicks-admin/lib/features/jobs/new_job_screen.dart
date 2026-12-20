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
import '../../core/session/alert_center.dart';
import '../../core/session/sos_claim_keeper.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';

/// Add New Job — mirrors clicks-interface AddNewJob.jsx, for a blank job or
/// one made from an SOS (`sos`: the `mapSos` record).
///
/// From an SOS:
/// - client, phone, car, service and the GPS pin come from the SOS; the time
///   is now; the source is "SOS";
/// - the claim is kept alive while the form is open;
/// - a changed place is sent with `use_typed_location` so the job follows
///   where the customer is now, not the old pin;
/// - when the inspection fee is on, the notice is shown and the job can be
///   confirmed without payment with a reason.
class NewJobScreen extends StatefulWidget {
  const NewJobScreen({super.key, this.sosData});

  final Map<String, dynamic>? sosData;

  @override
  State<NewJobScreen> createState() => _NewJobScreenState();
}

class _NewJobScreenState extends State<NewJobScreen> {
  final _clientName = TextEditingController();
  final _email = TextEditingController();
  final _issue = TextEditingController();
  final _location = TextEditingController();
  final _locationLabel = TextEditingController();
  final _customerNote = TextEditingController();
  final _year = TextEditingController();
  final _plate = TextEditingController();
  final _vin = TextEditingController();
  final _price = TextEditingController();
  final _feeReason = TextEditingController();

  // The phone box starts on the calling code of the country the app works
  // in (+974 when not known).
  String _countryCode = phoneDefaultCode();
  String _localPhone = '';
  String? _phoneError;
  String? _make;
  String? _model;
  String? _jobType;
  String? _sourceId;
  String? _subSource;
  String? _technicianId;
  DateTime? _dateTime;
  bool _saving = false;

  String? _customerId;
  String? _customerVehicleId;
  String? _sosId;
  String _sosPrefillLocation = '';
  SosClaimKeeper? _keeper;

  Map<String, dynamic>? _feeSetting;
  bool _skipFee = false;

  bool get _fromSos => widget.sosData != null;

  @override
  void initState() {
    super.initState();
    _location.addListener(() => setState(() {}));
    _prefillFromSos();
    if (_fromSos) _loadFeeSetting();
  }

  void _prefillFromSos() {
    final sos = widget.sosData;
    if (sos == null) return;
    final customer = sos['customer'] is Map ? sos['customer'] as Map : const {};
    _clientName.text = (customer['name'] ?? '').toString();
    final phone = (customer['phone'] ?? '').toString();
    _countryCode = countryCodeFromPhone(phone);
    _localPhone = toLocalDigits(phone, _countryCode);
    _customerId = sos['customer_id']?.toString();
    _customerVehicleId = sos['customer_vehicle_id']?.toString();
    _sosId = (sos['sos_id'] ?? sos['_id'])?.toString();
    final loc = sos['location'];
    if (loc is Map) {
      final coords = loc['coordinates'];
      if (coords is String && coords.trim().isNotEmpty) {
        _location.text = coords.trim();
      } else if (loc['latitude'] != null && loc['longitude'] != null) {
        _location.text = '${loc['latitude']}, ${loc['longitude']}';
      }
    }
    _sosPrefillLocation = _location.text;
    if (sos['skip_vehicle'] == true) {
      _issue.text = 'SOS — vehicle not provided by customer';
    } else if (sos['vehicle'] is Map) {
      // The old app dropped the SOS car, though make and model are required
      // (21 Nov QA).
      final v = sos['vehicle'] as Map;
      String? clean(dynamic x) {
        final s = (x ?? '').toString().trim();
        return s.isEmpty || s == 'Unknown' ? null : s;
      }

      _make = clean(v['make']);
      _model = clean(v['model']);
      _year.text = clean(v['year']) ?? '';
      _plate.text = clean(v['plate']) ?? '';
      _vin.text = clean(v['vin']) ?? '';
    }
    final service = (sos['service_type'] ?? '').toString();
    if (kJobTypes.any((t) => t.value == service)) _jobType = service;
    _dateTime = DateTime.now();
    if (_sosId != null && _sosId!.isNotEmpty) {
      _keeper = SosClaimKeeper(_sosId!)..start();
    }
  }

  Future<void> _loadFeeSetting() async {
    final res = await DioHelper.getData(url: EndPoints.inspectionFeeSetting);
    if (!mounted) return;
    if (DioHelper.isOk(res) && res.data is Map) {
      setState(() => _feeSetting = Map<String, dynamic>.from(res.data as Map));
    }
  }

  String? get _feeNote {
    final s = _feeSetting;
    if (!_fromSos || s == null || s['enabled'] != true) return null;
    final amount = (s['amount'] as num?)?.toStringAsFixed(0) ?? '';
    return 'The customer is asked to pay ${withCurrency(amount)} in the app first. '
        'The technician you choose is assigned once it is paid '
        '(${s['pay_minutes'] ?? ''} minutes to pay).';
  }

  @override
  void dispose() {
    _keeper?.stop();
    for (final c in [
      _clientName,
      _email,
      _issue,
      _location,
      _locationLabel,
      _customerNote,
      _year,
      _plate,
      _vin,
      _price,
      _feeReason,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  String? _validate() {
    if (_clientName.text.trim().isEmpty) return 'Enter the client name';
    if (!isValidLocalPhone(_localPhone, _countryCode)) {
      setState(
        () => _phoneError = 'Enter the ${localLengthHint(_countryCode)} number',
      );
      return 'Check the phone number';
    }
    if (_location.text.trim().isEmpty) return 'Enter the location';
    if (_dateTime == null) return 'Pick the date and time';
    if (_jobType == null || _jobType!.isEmpty) return 'Pick the job type';
    if (_issue.text.trim().isEmpty) return 'Describe the issue';
    if (_sourceId == null || _sourceId!.isEmpty) return 'Pick the source';
    final priceText = _price.text.trim().replaceAll(',', '');
    if (priceText.isNotEmpty) {
      final p = double.tryParse(priceText);
      if (p == null || p < 0) return 'Enter a valid price, or leave it empty';
    }
    if (_feeNote != null && _skipFee && _feeReason.text.trim().isEmpty) {
      return 'Say why this job is confirmed without the inspection fee';
    }
    return null;
  }

  Future<void> _save() async {
    final problem = _validate();
    if (problem != null) {
      showToast(context, problem, error: true);
      return;
    }
    if (_keeper?.lost == true) {
      showToast(
        context,
        _keeper!.problem.value ?? 'You no longer hold this SOS',
        error: true,
      );
      return;
    }
    setState(() => _saving = true);
    final priceText = _price.text.trim().replaceAll(',', '');
    final body = <String, dynamic>{
      if (_customerId != null && _customerId!.isNotEmpty)
        'customer_id': _customerId,
      if (_customerVehicleId != null && _customerVehicleId!.isNotEmpty)
        'customer_vehicle_id': _customerVehicleId,
      'clientName': _clientName.text.trim(),
      'clientMobileNumber': toE164(_localPhone, _countryCode),
      'clientEmail': _email.text.trim(),
      'vehicleMake': _make ?? '',
      'vehicleModel': _model ?? '',
      if (int.tryParse(_year.text.trim()) != null)
        'vehicleYear': int.parse(_year.text.trim()),
      'licensePlate': _plate.text.trim(),
      'vinNumber': _vin.text.trim(),
      'issue': _issue.text.trim(),
      'location': _location.text.trim(),
      'dateTime': QatarDate.toServer(_dateTime!),
      'jobType': _jobType,
      if (_technicianId != null && _technicianId!.isNotEmpty)
        'assignedTechnician': _technicianId,
      if (priceText.isNotEmpty) 'price': double.parse(priceText),
      'source': _sourceId,
      'subSource': _subSource ?? '',
      if (_customerNote.text.trim().isNotEmpty)
        'customer_note': _customerNote.text.trim(),
      if (_locationLabel.text.trim().isNotEmpty)
        'location_label': _locationLabel.text.trim(),
    };
    if (_sosId != null && _sosId!.isNotEmpty) {
      body['sos_request_id'] = _sosId;
      if (_location.text.trim() != _sosPrefillLocation.trim()) {
        body['use_typed_location'] = true;
      }
      if (_feeNote != null && _skipFee) {
        body['inspection_fee_waive_reason'] = _feeReason.text.trim();
      }
    }

    final res = await DioHelper.postData(url: EndPoints.jobs, data: body);
    if (!mounted) return;
    setState(() => _saving = false);
    if (!DioHelper.isOk(res)) {
      showToast(
        context,
        _createError(res.data) ??
            DioHelper.errorMessage(res) ??
            'Could not create the job',
        error: true,
      );
      return;
    }
    _keeper?.stop();
    if (_sosId != null) AlertCenter.instance.resolve(_sosId!);
    final job = res.data is Map ? (res.data as Map)['job'] : null;
    final held =
        job is Map &&
        job['inspection_fee'] is Map &&
        (job['inspection_fee'] as Map)['status'] == 'due';
    showToast(
      context,
      held
          ? "Job created. It waits for the customer's inspection fee; the technician is called when it is paid."
          : 'Job created',
    );
    final id = job is Map ? (job['_id'] ?? job['id'])?.toString() : null;
    if (id != null && id.isNotEmpty) {
      Navigator.of(context).pushReplacementNamed(Routes.jobDetailPath(id));
    } else {
      Navigator.of(context).pop(true);
    }
  }

  String? _createError(dynamic data) {
    if (data is! Map) return null;
    switch (data['code']?.toString()) {
      case 'SOS_ALREADY_HANDLED':
        return 'This SOS already has a job or was closed.';
      case 'SOS_CLAIMED_BY_OTHER':
        return 'Another dispatcher holds this SOS.';
      case 'SOS_CANCELLED':
        return 'The customer cancelled this SOS.';
      case 'SOS_UNAVAILABLE':
        return 'This SOS is no longer open.';
      case 'SERVICE_REQUEST_CLOSED':
        return 'The booking was cancelled or completed.';
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final feeNote = _feeNote;
    return AdminPageContent(
      children: [
        AdminDetailHeader(
          title: _fromSos ? 'Create Job from SOS' : 'Add New Job',
          subtitle:
              _fromSos
                  ? 'Filled from the SOS. Check the place and the car.'
                  : null,
        ),
        if (_keeper != null)
          ValueListenableBuilder<String?>(
            valueListenable: _keeper!.problem,
            builder:
                (context, problem, _) =>
                    problem == null
                        ? const SizedBox.shrink()
                        : Container(
                          margin: const EdgeInsets.only(top: AppSpacing.sm),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: AppColors.primaryTint,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: AppColors.primaryLine),
                          ),
                          child: Text(
                            problem,
                            style: AdminTypography.body.copyWith(
                              color: AppColors.primary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
          ),
        const SizedBox(height: AppSpacing.md),
        AdminCard(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AdminFormSection(
                title: 'Client Details',
                children: [
                  AdminLabeledField(
                    label: 'Client Name',
                    required: true,
                    child: TextField(
                      controller: _clientName,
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
                title: 'Vehicle Details',
                children: [
                  VehiclePicker(
                    make: _make,
                    model: _model,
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
                    label: 'License Plate',
                    child: TextField(controller: _plate),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              AdminFormSection(
                title: 'Job Details',
                children: [
                  AdminLabeledField(
                    label: 'Location',
                    required: true,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        TextField(
                          controller: _location,
                          maxLines: 2,
                          minLines: 1,
                          decoration: const InputDecoration(
                            hintText: 'Map link, coordinates or address',
                          ),
                        ),
                        LocationPreview(
                          value: _location.text,
                          note:
                              _fromSos
                                  ? (_location.text.trim() ==
                                          _sosPrefillLocation.trim()
                                      ? "This is the customer's SOS pin. Change it only if they moved."
                                      : 'You changed the place: the job will use what you typed.')
                                  : null,
                        ),
                      ],
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Place name for the technician',
                    child: TextField(
                      controller: _locationLabel,
                      maxLength: 500,
                      decoration: const InputDecoration(
                        hintText: 'Building, street, landmark',
                        counterText: '',
                      ),
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Note for the technician',
                    child: TextField(
                      controller: _customerNote,
                      maxLength: 500,
                      maxLines: 2,
                      minLines: 1,
                      decoration: const InputDecoration(
                        hintText: 'Gate, floor, parking level…',
                        counterText: '',
                      ),
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Date & Time',
                    required: true,
                    child: DateTimePickerField(
                      value: _dateTime,
                      onChanged: (dt) => setState(() => _dateTime = dt),
                    ),
                  ),
                  AdminDropdown<String>(
                    label: 'Job Type',
                    required: true,
                    value: _jobType,
                    items: kJobTypes.map((j) => j.value).toList(),
                    itemLabel: jobTypeLabel,
                    onChanged: (v) => setState(() => _jobType = v),
                  ),
                  AdminLabeledField(
                    label: 'Issue',
                    required: true,
                    child: TextField(
                      controller: _issue,
                      maxLines: 3,
                      minLines: 2,
                    ),
                  ),
                  AdminLabeledField(
                    label: 'Price (${currentCurrency()}, optional)',
                    child: TextField(
                      controller: _price,
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      decoration: const InputDecoration(
                        hintText: 'Leave empty: the technician sets it',
                      ),
                    ),
                  ),
                  SourcePicker(
                    sourceId: _sourceId,
                    subSource: _subSource,
                    preferName: _fromSos ? 'SOS' : null,
                    onChanged:
                        (id, sub) => setState(() {
                          _sourceId = id;
                          _subSource = sub;
                        }),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              AdminFormSection(
                title: 'Dispatch',
                children: [
                  TechnicianPicker(
                    jobType: _jobType,
                    value: _technicianId,
                    onChanged: (v) => setState(() => _technicianId = v),
                  ),
                  if (feeNote != null) ...[
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: AppColors.primaryTint,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: AppColors.primaryLine),
                      ),
                      child: Text(feeNote, style: AdminTypography.body),
                    ),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _skipFee,
                      onChanged: (v) => setState(() => _skipFee = v ?? false),
                      title: const Text(
                        'Confirm without payment (add the fee to the bill)',
                      ),
                      controlAffinity: ListTileControlAffinity.leading,
                    ),
                    if (_skipFee)
                      AdminLabeledField(
                        label: 'Why',
                        required: true,
                        child: TextField(
                          controller: _feeReason,
                          maxLines: 2,
                          minLines: 1,
                        ),
                      ),
                  ],
                ],
              ),
              const SizedBox(height: 20),
              AdminFormActions(
                onCancel: () => Navigator.of(context).maybePop(),
                onSave: _save,
                saveLabel: _fromSos ? 'Create from SOS' : 'Create job',
                loading: _saving,
              ),
            ],
          ),
        ),
      ],
    );
  }
}
