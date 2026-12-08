import 'package:dio/dio.dart';
import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'media.dart';
import 'technician_api.dart';

Future<T?> _sheet<T>(BuildContext context, Widget child) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
    ),
    builder:
        (ctx) => Padding(
          padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(ctx).bottom),
          child: child,
        ),
  );
}

class _SheetFrame extends StatelessWidget {
  const _SheetFrame({
    required this.title,
    this.subtitle,
    required this.children,
  });
  final String title;
  final String? subtitle;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text(title, style: AdminTypography.heading)),
              IconButton(
                tooltip: 'Close',
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.close),
              ),
            ],
          ),
          if (subtitle != null) ...[
            Text(
              subtitle!,
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
            const SizedBox(height: AppSpacing.md),
          ],
          ...children,
        ],
      ),
    );
  }
}

// --- Update Documents -------------------------------------------------------

/// The website's EditDocumentModal: new front/back pictures of the work
/// permit or driving licence and the expiry date. True when saved.
Future<bool> showUpdateDocumentsSheet(
  BuildContext context, {
  required String technicianId,
  required bool workPermit,
}) async {
  final ok = await _sheet<bool>(
    context,
    _UpdateDocumentsSheet(technicianId: technicianId, workPermit: workPermit),
  );
  return ok == true;
}

class _UpdateDocumentsSheet extends StatefulWidget {
  const _UpdateDocumentsSheet({
    required this.technicianId,
    required this.workPermit,
  });
  final String technicianId;
  final bool workPermit;

  @override
  State<_UpdateDocumentsSheet> createState() => _UpdateDocumentsSheetState();
}

class _UpdateDocumentsSheetState extends State<_UpdateDocumentsSheet> {
  final Map<String, PickedUpload> _files = {};
  String _expiry = '';
  bool _saving = false;

  List<(String, String)> get _fields =>
      widget.workPermit
          ? const [
            ('workPermitFront', 'Work Permit Front'),
            ('workPermitBack', 'Work Permit Back'),
          ]
          : const [
            ('drivingLicenseFront', 'Driving License Front'),
            ('drivingLicenseBack', 'Driving License Back'),
          ];

  Future<void> _submit() async {
    if (_expiry.isEmpty) {
      showToast(context, 'Please select an expiry date', error: true);
      return;
    }
    final form = FormData();
    for (final f in _files.entries) {
      form.files.add(MapEntry(f.key, f.value.toMultipart()));
    }
    form.fields.add(
      MapEntry(
        widget.workPermit ? 'workPermitExpiration' : 'drivingLicenseExpiration',
        _expiry,
      ),
    );
    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: TechApi.uploadDocuments(widget.technicianId),
      data: form,
    );
    if (!mounted) return;
    setState(() => _saving = false);
    if (DioHelper.isOk(res)) {
      Navigator.pop(context, true);
      return;
    }
    // The server says why: a picture too large, a wrong file type.
    showToast(
      context,
      DioHelper.errorMessage(res) ??
          'Failed to upload documents. Please try again.',
      error: true,
    );
  }

  @override
  Widget build(BuildContext context) {
    return _SheetFrame(
      title: 'Update Documents',
      subtitle:
          'Upload new ${widget.workPermit ? 'work permit' : 'driving license'} documents',
      children: [
        for (final (name, label) in _fields)
          UploadBox(
            label: label,
            required: true,
            file: _files[name],
            onPicked: (f) => setState(() => _files[name] = f),
          ),
        DayField(
          label: 'Expiry Date',
          required: true,
          value: _expiry,
          onChanged: (v) => setState(() => _expiry = v),
        ),
        PrimaryButton(
          label: _saving ? 'Uploading...' : 'Submit',
          loading: _saving,
          onPressed: _files.isEmpty || _expiry.isEmpty ? null : _submit,
        ),
      ],
    );
  }
}

// --- Settle Cash Balance ----------------------------------------------------

/// The website's SettleBalanceModal. True when settled.
Future<bool> showSettleBalanceSheet(
  BuildContext context, {
  required String technicianId,
  required num currentBalance,
}) async {
  final ok = await _sheet<bool>(
    context,
    _SettleSheet(technicianId: technicianId, balance: currentBalance),
  );
  if (ok == true && context.mounted) {
    showToast(
      context,
      'Settlement Successful! The balance has been settled successfully.',
    );
  }
  return ok == true;
}

class _SettleSheet extends StatefulWidget {
  const _SettleSheet({required this.technicianId, required this.balance});
  final String technicianId;
  final num balance;

  @override
  State<_SettleSheet> createState() => _SettleSheetState();
}

class _SettleSheetState extends State<_SettleSheet> {
  final _amount = TextEditingController();
  PickedUpload? _receipt;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _amount.dispose();
    super.dispose();
  }

  Future<void> _settle() async {
    final raw = _amount.text.trim();
    if (raw.isEmpty || _receipt == null) {
      setState(() => _error = 'Please enter amount and upload a receipt');
      return;
    }
    final amount = num.tryParse(raw);
    if (amount == null || !amount.isFinite || amount <= 0) {
      setState(() => _error = 'Please enter a valid settlement amount');
      return;
    }
    if (amount > widget.balance) {
      setState(
        () => _error = 'Settlement amount cannot exceed current balance',
      );
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    // As the website: the amount and a note; the receipt stays on the phone.
    final res = await DioHelper.postData(
      url: TechApi.settle(widget.technicianId),
      data: {'amount': amount, 'notes': 'Cash balance settlement'},
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.pop(context, true);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Failed to settle balance';
    });
  }

  @override
  Widget build(BuildContext context) {
    final ready =
        _amount.text.trim().isNotEmpty && _receipt != null && !_saving;
    return _SheetFrame(
      title: 'Settle Cash Balance',
      children: [
        Container(
          padding: const EdgeInsets.all(AppSpacing.md),
          decoration: BoxDecoration(
            color: AppColors.primaryTint,
            borderRadius: BorderRadius.circular(AppRadii.lg),
          ),
          child: Column(
            children: [
              Text('Current Balance', style: AdminTypography.caption),
              const SizedBox(height: 4),
              Text(
                qr(widget.balance),
                style: AdminTypography.pageTitle.copyWith(
                  color: AppColors.primary,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        Text('Settlement Information:', style: AdminTypography.label),
        const SizedBox(height: AppSpacing.sm),
        Text('Settlement Amount*', style: AdminTypography.label),
        const SizedBox(height: 6),
        TextField(
          controller: _amount,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: const InputDecoration(hintText: 'Enter amount'),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 14),
        UploadBox(
          label: 'Upload Receipt',
          required: true,
          file: _receipt,
          onPicked: (f) => setState(() => _receipt = f),
        ),
        if (_receipt != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(AppRadii.md),
              child: Image.memory(
                _receipt!.bytes,
                height: 150,
                cacheHeight: 450,
                fit: BoxFit.contain,
                errorBuilder: (_, __, ___) => const SizedBox.shrink(),
              ),
            ),
          ),
        PrimaryButton(
          label: _saving ? 'Settling...' : 'Settle',
          loading: _saving,
          onPressed: ready ? _settle : null,
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text(
              _error!,
              style: AdminTypography.body.copyWith(color: AppColors.danger),
            ),
          ),
      ],
    );
  }
}

// --- Approve Application ----------------------------------------------------

/// The website's ApproveApplicationModal: the four scans, the expiry dates,
/// and Approve or Reject. True when saved.
Future<bool> showApproveApplicationSheet(
  BuildContext context, {
  required Map technician,
  required Map files,
}) async {
  final message = await _sheet<String>(
    context,
    _ApproveSheet(technician: technician, files: files),
  );
  if (message != null && context.mounted) showToast(context, message);
  return message != null;
}

class _ApproveSheet extends StatefulWidget {
  const _ApproveSheet({required this.technician, required this.files});
  final Map technician;
  final Map files;

  @override
  State<_ApproveSheet> createState() => _ApproveSheetState();
}

class _ApproveSheetState extends State<_ApproveSheet> {
  String _status = 'Approved';
  bool _saving = false;

  Future<void> _submit() async {
    setState(() => _saving = true);
    final res = await DioHelper.putData(
      url: TechApi.technician(techId(widget.technician)),
      data: {'applicationStatus': _status},
    );
    if (!mounted) return;
    setState(() => _saving = false);
    if (DioHelper.isOk(res)) {
      Navigator.pop(
        context,
        _status == 'Approved'
            ? 'Application approved successfully!'
            : 'Application rejected successfully!',
      );
      return;
    }
    showToast(
      context,
      DioHelper.errorMessage(res) ??
          'Failed to update application status. Please try again.',
      error: true,
    );
  }

  Widget _doc(String field, String title) {
    final src = widget.files[field]?.toString();
    final image = imageFor(src, width: 900);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: AdminTypography.label),
          const SizedBox(height: 6),
          InkWell(
            onTap:
                src == null || src.isEmpty
                    ? null
                    : () => showDocumentViewer(context, title: title, src: src),
            child: Container(
              height: 160,
              decoration: BoxDecoration(
                color: AppColors.selection,
                borderRadius: BorderRadius.circular(AppRadii.md),
                border: Border.all(color: AppColors.border),
              ),
              alignment: Alignment.center,
              clipBehavior: Clip.antiAlias,
              child:
                  image != null
                      ? Image(
                        image: image,
                        fit: BoxFit.contain,
                        width: double.infinity,
                      )
                      : Text(
                        src != null && src.isNotEmpty && isPdfSource(src)
                            ? 'PDF on file (tap to open)'
                            : 'No document uploaded',
                        style: AdminTypography.caption,
                      ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.technician;
    final expiries = [
      if (dayOf(t['workPermitExpiration']).isNotEmpty)
        'Work permit: ${QatarDate.formatDay(t['workPermitExpiration'])}',
      if (dayOf(t['drivingLicenseExpiration']).isNotEmpty)
        'Licence: ${QatarDate.formatDay(t['drivingLicenseExpiration'])}',
    ].join(' · ');
    return _SheetFrame(
      title: 'Documents',
      children: [
        _doc('workPermitFront', 'Work Permit Front'),
        _doc('workPermitBack', 'Work Permit Back'),
        _doc('drivingLicenseFront', 'Driving License Front'),
        _doc('drivingLicenseBack', 'Driving License Back'),
        Row(
          children: [
            Text('Expiry Date*  ', style: AdminTypography.label),
            const Icon(Icons.event, size: 18, color: AppColors.muted),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                expiries.isEmpty ? 'Not set' : expiries,
                style: AdminTypography.body,
              ),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.md),
        SegmentedButton<String>(
          segments: const [
            ButtonSegment(
              value: 'Approved',
              label: Text('Approve'),
              icon: Icon(Icons.check),
            ),
            ButtonSegment(
              value: 'Rejected',
              label: Text('Reject'),
              icon: Icon(Icons.close),
            ),
          ],
          selected: {_status},
          onSelectionChanged: (s) => setState(() => _status = s.first),
        ),
        const SizedBox(height: AppSpacing.md),
        PrimaryButton(
          label:
              _saving
                  ? 'Processing...'
                  : (_status == 'Approved'
                      ? 'Approve Application'
                      : 'Reject Document'),
          loading: _saving,
          onPressed: _saving ? null : _submit,
        ),
      ],
    );
  }
}
