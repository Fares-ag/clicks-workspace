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
import '../../core/helper/job_origin.dart';
import '../../core/helper/phone_utils.dart';
import '../../core/helper/qatar_date.dart';

/// Edit a job's client, car and job details.
///
/// Sends only what changed, so an unchanged field never voids the customer's
/// signature. Status, payment and price have their own buttons on the job
/// (the server refuses a dispatcher's status or payment edit). The place is
/// changed from the job page, where the pin is previewed.
class EditJobScreen extends StatefulWidget {
  const EditJobScreen({super.key, required this.jobId});
  final String jobId;

  @override
  State<EditJobScreen> createState() => _EditJobScreenState();
}

class _EditJobScreenState extends State<EditJobScreen> {
  Map<String, dynamic>? _job;
  String? _error;
  bool _saving = false;

  final _name = TextEditingController();
  final _email = TextEditingController();
  final _issue = TextEditingController();
  final _year = TextEditingController();
  final _plate = TextEditingController();
  final _vin = TextEditingController();
  final _note = TextEditingController();

  // The country the app works in (+974 when not known), until the job's
  // own number is read.
  String _countryCode = phoneDefaultCode();
  String _localPhone = '';
  String? _phoneError;
  String? _make;
  String? _model;
  String? _jobType;
  String? _sourceId;
  String? _subSource;
  DateTime? _dateTime;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in [_name, _email, _issue, _year, _plate, _vin, _note]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    final res = await DioHelper.getData(url: EndPoints.job(widget.jobId));
    if (!mounted) return;
    if (!DioHelper.isOk(res) ||
        res.data is! Map ||
        (res.data as Map)['job'] is! Map) {
      setState(
        () => _error = DioHelper.errorMessage(res) ?? 'Could not load the job',
      );
      return;
    }
    final job = Map<String, dynamic>.from((res.data as Map)['job'] as Map);
    String s(String k) => (job[k] ?? '').toString();
    setState(() {
      _job = job;
      _name.text = s('clientName');
      _email.text = s('clientEmail');
      _issue.text = s('issue');
      _year.text = job['vehicleYear'] == null ? '' : s('vehicleYear');
      _plate.text = s('licensePlate');
      _vin.text = s('vinNumber');
      _note.text = s('customer_note');
      final phone = s('clientMobileNumber');
      _countryCode = countryCodeFromPhone(phone);
      _localPhone = toLocalDigits(phone, _countryCode);
      _make = s('vehicleMake').isEmpty ? null : s('vehicleMake');
      _model = s('vehicleModel').isEmpty ? null : s('vehicleModel');
      _jobType = s('jobType').isEmpty ? null : s('jobType');
      final src = job['source'];
      _sourceId =
          src is Map ? (src['_id'] ?? src['id'])?.toString() : src?.toString();
      _subSource = s('subSource');
      _dateTime = QatarDate.parse(job['dateTime']);
    });
  }

  Map<String, dynamic> _changes() {
    final job = _job!;
    final out = <String, dynamic>{};
    void put(String key, dynamic next) {
      final before = job[key];
      final a = before is Map ? (before['_id'] ?? before['id']) : before;
      if ((a ?? '').toString() != (next ?? '').toString()) out[key] = next;
    }

    put('clientName', _name.text.trim());
    put('clientMobileNumber', toE164(_localPhone, _countryCode));
    put('clientEmail', _email.text.trim());
    put('issue', _issue.text.trim());
    put('vehicleMake', _make ?? '');
    put('vehicleModel', _model ?? '');
    final year = int.tryParse(_year.text.trim());
    put('vehicleYear', year);
    put('licensePlate', _plate.text.trim());
    put('vinNumber', _vin.text.trim());
    put('customer_note', _note.text.trim());
    put('jobType', _jobType);
    if (!isSourceLockedJob(job)) {
      put('source', _sourceId);
      put('subSource', _subSource ?? '');
    }
    final before = QatarDate.parse(job['dateTime']);
    if (_dateTime != null &&
        (before == null ||
            before.millisecondsSinceEpoch !=
                _dateTime!.millisecondsSinceEpoch)) {
      out['dateTime'] = QatarDate.toServer(_dateTime!);
    }
    return out;
  }

  Future<void> _save() async {
    if (_name.text.trim().isEmpty) {
      showToast(context, 'Enter the client name', error: true);
      return;
    }
    if (!isValidLocalPhone(_localPhone, _countryCode)) {
      setState(
        () => _phoneError = 'Enter the ${localLengthHint(_countryCode)} number',
      );
      return;
    }
    if (_issue.text.trim().isEmpty) {
      showToast(context, 'Describe the issue', error: true);
      return;
    }
    final body = _changes();
    if (body.isEmpty) {
      Navigator.of(context).pop(false);
      return;
    }
    setState(() => _saving = true);
    final res = await DioHelper.putData(
      url: EndPoints.job(widget.jobId),
      data: body,
    );
    if (!mounted) return;
    setState(() => _saving = false);
    if (!DioHelper.isOk(res)) {
      showToast(
        context,
        DioHelper.errorMessage(res) ?? 'Could not save the job',
        error: true,
      );
      return;
    }
    final cleared =
        res.data is Map && (res.data as Map)['signatureCleared'] == true;
    showToast(
      context,
      cleared
          ? 'Saved. The customer details changed, so the technician collects the signature again.'
          : 'Job saved',
    );
    Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    if (_job == null) {
      return AdminPageContent(
        children: [
          const AdminDetailHeader(title: 'Edit Job'),
          const SizedBox(height: 32),
          Center(
            child:
                _error == null
                    ? const CircularProgressIndicator(strokeWidth: 2)
                    : Text(_error!),
          ),
        ],
      );
    }
    final sourceLocked = isSourceLockedJob(_job);
    return AdminPageContent(
      children: [
        AdminDetailHeader(
          title: 'Edit Job',
          subtitle:
              (_job!['job_reference'] ?? '').toString().isEmpty
                  ? null
                  : '#${_job!['job_reference']}',
        ),
        const SizedBox(height: 16),
        AdminCard(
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
                      controller: _name,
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
                  AdminLabeledField(
                    label: 'VIN',
                    child: TextField(controller: _vin),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              AdminFormSection(
                title: 'Job Details',
                children: [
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
                    label: 'Note for the technician',
                    child: TextField(
                      controller: _note,
                      maxLength: 500,
                      maxLines: 2,
                      minLines: 1,
                    ),
                  ),
                  if (sourceLocked)
                    AdminLabeledField(
                      label: 'Source',
                      child: Text(formatJobSourceLabel(_job)),
                    )
                  else
                    SourcePicker(
                      sourceId: _sourceId,
                      subSource: _subSource,
                      onChanged:
                          (id, sub) => setState(() {
                            _sourceId = id;
                            _subSource = sub;
                          }),
                    ),
                ],
              ),
              const SizedBox(height: 20),
              AdminFormActions(
                onCancel: () => Navigator.of(context).maybePop(),
                onSave: _save,
                loading: _saving,
              ),
            ],
          ),
        ),
      ],
    );
  }
}
