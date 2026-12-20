import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/constants/job_types.dart';
import '../../core/forms/dispatch_fields.dart';
import '../../core/forms/form_fields.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../main/main_frame.dart';

/// Convert a lead to a job — mirrors clicks-interface ConvertLead.jsx.
class ConvertLeadScreen extends StatefulWidget {
  const ConvertLeadScreen({super.key, required this.leadId});
  final String leadId;

  @override
  State<ConvertLeadScreen> createState() => _ConvertLeadScreenState();
}

class _ConvertLeadScreenState extends State<ConvertLeadScreen> {
  Map<String, dynamic>? _lead;
  bool _loading = true;
  bool _saving = false;
  String? _error;

  final _location = TextEditingController();
  final _locationLabel = TextEditingController();
  final _customerNote = TextEditingController();
  final _price = TextEditingController();
  final _issue = TextEditingController();
  String? _jobType;
  String? _technicianId;
  DateTime? _dateTime;

  @override
  void initState() {
    super.initState();
    _location.addListener(() => setState(() {}));
    _load();
  }

  @override
  void dispose() {
    for (final c in [
      _location,
      _locationLabel,
      _customerNote,
      _price,
      _issue,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load({bool refill = true}) async {
    final res = await DioHelper.getData(url: EndPoints.lead(widget.leadId));
    if (!mounted) return;
    if (!DioHelper.isOk(res) || res.data is! Map) {
      setState(() {
        _error = DioHelper.errorMessage(res) ?? 'Lead not found';
        _loading = false;
      });
      return;
    }
    final lead = Map<String, dynamic>.from(
      ((res.data as Map)['lead'] ?? res.data) as Map,
    );
    setState(() {
      _lead = lead;
      _loading = false;
      _error = null;
      if (!refill) return;
      String s(String k) => (lead[k] ?? '').toString();
      _location.text = s('location');
      _issue.text = s('inquiry');
      _locationLabel.text = s('location_label');
      _customerNote.text = s('customer_note');
      final type =
          s('suggestedJobType').isNotEmpty
              ? s('suggestedJobType')
              : s('serviceType');
      _jobType = type.isEmpty ? null : type;
      if (lead['proposedPrice'] != null) {
        _price.text = lead['proposedPrice'].toString();
      }
      _dateTime = QatarDate.parse(lead['preferredDateTime']) ?? DateTime.now();
    });
  }

  Future<void> _convert() async {
    final priceText = _price.text.trim().replaceAll(',', '');
    final price = double.tryParse(priceText);
    if (_location.text.trim().isEmpty ||
        _dateTime == null ||
        _jobType == null ||
        _issue.text.trim().isEmpty) {
      showToast(
        context,
        'Fill in the place, time, job type and issue',
        error: true,
      );
      return;
    }
    if (price == null || price < 0) {
      showToast(context, 'Enter the price (0 for a free job)', error: true);
      return;
    }

    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: EndPoints.leadConvert(widget.leadId),
      data: {
        'location': _location.text.trim(),
        'dateTime': QatarDate.toServer(_dateTime!),
        'jobType': _jobType,
        if (_technicianId != null && _technicianId!.isNotEmpty)
          'assignedTechnician': _technicianId,
        'price': price,
        'issue': _issue.text.trim(),
        'location_label': _locationLabel.text.trim(),
        'customer_note': _customerNote.text.trim(),
      },
    );
    if (!mounted) return;
    setState(() => _saving = false);
    final data = res.data is Map ? res.data as Map : const {};
    if (DioHelper.isOk(res)) {
      final job = data['job'];
      final jobId = job is Map ? (job['_id'] ?? job['id'])?.toString() : null;
      showToast(context, 'Lead converted to job');
      if (jobId != null && jobId.isNotEmpty) {
        Navigator.of(context).pushReplacementNamed(Routes.jobDetailPath(jobId));
      } else {
        openMenuPage(Routes.jobs);
      }
      return;
    }
    // The server says why (a cancelled booking, another dispatcher, a value
    // the job cannot take). When a job already exists, open it.
    showToast(
      context,
      DioHelper.errorMessage(res) ?? 'Could not convert the lead',
      error: true,
    );
    final existing = data['job_id']?.toString();
    if (existing != null && existing.isNotEmpty) {
      Navigator.of(
        context,
      ).pushReplacementNamed(Routes.jobDetailPath(existing));
    } else if (data['code'] == 'LEAD_ALREADY_CONVERTED' ||
        data['code'] == 'SERVICE_REQUEST_CLOSED') {
      _load(refill: false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    if (_error != null || _lead == null) {
      return AdminEmptyState(
        message: _error ?? 'Lead not found',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(label: 'Try again', onPressed: _load),
      );
    }

    final lead = _lead!;
    final status = (lead['status'] ?? '').toString();
    final lostReason = (lead['lost_reason'] ?? '').toString();
    // Mirrors CONVERTIBLE_LEAD_STATUSES on the API: lost leads may be converted.
    if (!['new', 'contacted', 'qualified', 'lost'].contains(status)) {
      final jobId = lead['job_id']?.toString();
      return AdminEmptyState(
        message:
            status == 'converted'
                ? 'This lead is already a job.'
                : 'This lead cannot be converted ($status).',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(
          label:
              jobId != null && jobId.isNotEmpty
                  ? 'Open the job'
                  : 'Back to lead',
          onPressed:
              () =>
                  jobId != null && jobId.isNotEmpty
                      ? Navigator.of(
                        context,
                      ).pushReplacementNamed(Routes.jobDetailPath(jobId))
                      : Navigator.pop(context),
        ),
      );
    }

    return AdminPageContent(
      children: [
        AdminDetailHeader(
          title: 'Convert Lead to Job',
          subtitle: lead['clientName']?.toString(),
        ),
        const SizedBox(height: AppSpacing.md),
        AdminCard(
          margin: const EdgeInsets.only(bottom: AppSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                (lead['clientName'] ?? 'Lead').toString(),
                style: AdminTypography.heading,
              ),
              const SizedBox(height: 4),
              Text(
                (lead['clientMobileNumber'] ?? '').toString(),
                style: AdminTypography.body.copyWith(color: AppColors.muted),
              ),
              if ([
                lead['vehicleMake'],
                lead['vehicleModel'],
                lead['vehicleYear'],
              ].any((v) => (v ?? '').toString().isNotEmpty))
                InfoLine(
                  Icons.directions_car_outlined,
                  [
                        lead['vehicleMake'],
                        lead['vehicleModel'],
                        lead['vehicleYear'],
                        lead['licensePlate'],
                      ]
                      .where((v) => (v ?? '').toString().trim().isNotEmpty)
                      .join(' '),
                ),
              CardActions(
                children: [
                  SmallAction(
                    label: 'Edit lead details',
                    icon: Icons.edit_outlined,
                    onPressed: () async {
                      await Navigator.of(
                        context,
                      ).pushNamed(Routes.leadEditPath(widget.leadId));
                      if (mounted) _load(refill: false);
                    },
                  ),
                ],
              ),
            ],
          ),
        ),
        if (status == 'lost')
          Container(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: AppColors.warning.withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color: AppColors.warning.withValues(alpha: 0.4),
              ),
            ),
            child: Text(
              'This lead was marked lost. Converting it creates a job and '
              'reopens the lead.'
              '${lostReason.isEmpty ? '' : '\nPrevious reason: $lostReason'}',
              style: AdminTypography.body,
            ),
          ),
        AdminCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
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
                        hintText:
                            'Address, lat/lng, or Google Maps / Waze link',
                      ),
                    ),
                    LocationPreview(value: _location.text),
                  ],
                ),
              ),
              AdminLabeledField(
                label: 'Address for the technician',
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
                label: 'Note for the technician',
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
              AdminLabeledField(
                label: 'Date & Time',
                required: true,
                child: DateTimePickerField(
                  value: _dateTime,
                  onChanged: (dt) => setState(() => _dateTime = dt),
                ),
              ),
              AdminDropdown<String>(
                label: 'Type of Job',
                required: true,
                value: _jobType,
                items: [
                  if (_jobType != null &&
                      !kJobTypes.any((j) => j.value == _jobType))
                    _jobType!,
                  ...kJobTypes.map((j) => j.value),
                ],
                itemLabel: jobTypeLabel,
                onChanged:
                    (v) => setState(() {
                      _jobType = v;
                      _technicianId = null;
                    }),
              ),
              AdminLabeledField(
                label: 'Price (${currentCurrency()})',
                required: true,
                child: TextField(
                  controller: _price,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(
                    hintText: '0 for a free job',
                  ),
                ),
              ),
              AdminLabeledField(
                label: 'Issue',
                required: true,
                child: TextField(controller: _issue, maxLines: 3, minLines: 2),
              ),
              TechnicianPicker(
                jobType: _jobType,
                value: _technicianId,
                onChanged: (v) => setState(() => _technicianId = v),
              ),
              const SizedBox(height: 16),
              AdminFormActions(
                onCancel: () => Navigator.of(context).maybePop(),
                onSave: _convert,
                saveLabel: 'Convert to job',
                loading: _saving,
              ),
            ],
          ),
        ),
      ],
    );
  }
}
