import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/config/product_rules.dart';
import 'package:clicks_technician/core/constants/job_status_labels.dart';
import 'package:clicks_technician/core/helper/action_errors.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/cache_helper.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/signature_pad_sheet.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/waiting_job_strip.dart';
import 'package:clicks_technician/features/job_papers/data/paper_models.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_center.dart';
import 'package:clicks_technician/features/job_papers/ui/papers_parts.dart';
import 'package:clicks_technician/features/job_papers/ui/submit_job_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Notes, customer signature, complete.
class BeginTasksScreen extends StatefulWidget {
  const BeginTasksScreen({super.key, required this.cubit});

  final HomeCubit cubit;

  @override
  State<BeginTasksScreen> createState() => _BeginTasksScreenState();
}

class _BeginTasksScreenState extends State<BeginTasksScreen> {
  final _notesCtrl = TextEditingController();
  final _jobRefCtrl = TextEditingController();
  bool _submitting = false;
  String? _jobRefError;
  bool _draftCleared = false;

  /// Job this sheet was opened for. Pinned once: the 25s session poll keeps
  /// reassigning [HomeCubit.activeJob] while the sheet is open.
  String? _jobId;

  String get _draftKey => 'task_draft_${_jobId ?? 'none'}';
  String get _jobRefDraftKey => 'task_job_ref_${_jobId ?? 'none'}';

  /// The job as it was when Complete was tapped. Completing takes it out of
  /// the live session, and this page stays behind the "completed" message.
  Map<String, dynamic>? _finishing;

  /// The pinned job, looked up from the live session so guards never read a
  /// job the poll swapped in behind the sheet.
  Map<String, dynamic>? get _job {
    if (_finishing != null) return _finishing;
    final active = widget.cubit.activeJob;
    if (_jobId == null) return active;
    if ((active?['_id'] ?? active?['job_id'])?.toString() == _jobId) {
      return active;
    }
    for (final j in widget.cubit.activeJobs) {
      if ((j['_id'] ?? j['job_id'])?.toString() == _jobId) return j;
    }
    return null;
  }

  bool get _isPaid => _job?['payment_status']?.toString() == 'paid';

  String get _jobStatus =>
      (_job?['job_status'] ?? _job?['status'] ?? '').toString();

  bool get _isInProgress => _jobStatus == 'in_progress';

  bool _hasValidSignature() {
    if (widget.cubit.signatureClearedBanner) return false;
    final url = _job?['customerSignatureUrl']?.toString() ?? '';
    final signedAt = _job?['customerSignedAt'];
    return url.isNotEmpty && signedAt != null;
  }

  String? get _readinessMessage =>
      ActionErrors.completionReadiness(_job);

  @override
  void initState() {
    super.initState();
    _jobId = widget.cubit.jobId;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (!_isPaid) {
        AppSnackBars.errorSnackBar(
          t('Collect payment before completing the job'),
        );
        Navigator.of(context).pop();
      }
    });
    _restoreDraft();
  }

  Future<void> _restoreDraft() async {
    final notes = CacheHelper.get(_draftKey)?.toString();
    if (notes != null && notes.isNotEmpty) {
      _notesCtrl.text = notes;
    }
    final jobRef = CacheHelper.get(_jobRefDraftKey)?.toString();
    if (jobRef != null && jobRef.isNotEmpty) {
      _jobRefCtrl.text = jobRef;
    } else {
      // No local draft (reinstall / other device): fall back to the Job ID the
      // server already holds so a re-completion cannot blank it out.
      final saved = _job?['job_reference']?.toString() ?? '';
      if (saved.isNotEmpty) {
        _jobRefCtrl.text = saved;
      }
    }
  }

  Future<void> _saveDraft() async {
    await CacheHelper.save(_draftKey, _notesCtrl.text.trim());
    await CacheHelper.save(_jobRefDraftKey, _jobRefCtrl.text.trim());
    if (mounted) {
      AppSnackBars.successSnackBar(t('Progress saved'));
    }
  }

  Future<void> _collectSignature() async {
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: SanadColors.ground,
      shape: RoundedRectangleBorder(
        borderRadius:
            BorderRadius.vertical(top: Radius.circular(SanadRadius.sheet.r)),
      ),
      builder: (_) => SignaturePadSheet(cubit: widget.cubit),
    );
    if (mounted) setState(() {});
  }

  /// True when the technician wants to submit the papers now. [papers] is
  /// null where job papers are not used: then only Done, as before.
  Future<bool> _showCompletionSuccessDialog(
    String issue,
    PapersOfJob? papers,
  ) async {
    final needed = papers?.needed ?? false;
    final now = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SanadRadius.dialog.r),
        ),
        contentPadding: EdgeInsets.fromLTRB(22.w, 26.h, 22.w, 8.h),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 64.r,
              height: 64.r,
              decoration: const BoxDecoration(
                color: SanadColors.online,
                shape: BoxShape.circle,
              ),
              child: Icon(Icons.check_rounded, color: Colors.white, size: 34.r),
            ),
            SizedBox(height: 16.h),
            Text(
              t('Job completed successfully'),
              style: _text(17, FontWeight.w700, SanadColors.ink),
              textAlign: TextAlign.center,
            ),
            if (issue.isNotEmpty) ...[
              SizedBox(height: 4.h),
              Text(
                issue,
                style: _text(14, FontWeight.w400, SanadColors.muted),
                textAlign: TextAlign.center,
              ),
            ],
            if (papers != null) ...[
              SizedBox(height: 14.h),
              Text(
                needed
                    ? t('Next: photos of the job card and the invoice. You can do it now or another day.')
                    : papers.free
                        ? t('It was free, so there are no papers to submit.')
                        : t('There are no papers to submit for this job.'),
                style: _text(14, FontWeight.w400, SanadColors.ink)
                    .copyWith(height: 1.45),
                textAlign: TextAlign.center,
              ),
            ],
          ],
        ),
        actionsAlignment: MainAxisAlignment.center,
        actionsPadding: EdgeInsets.fromLTRB(22.w, 8.h, 22.w, 22.h),
        actions: [
          SizedBox(
            width: double.infinity,
            child: papers != null && !needed
                ? PlainButton(
                    t('OK'),
                    onPressed: () => Navigator.of(ctx).pop(false),
                  )
                : AppButton(
                    label: needed ? t('Submit now') : t('Done'),
                    onPressed: () => Navigator.of(ctx).pop(needed),
                    bgColor: SanadColors.red,
                    textColor: Colors.white,
                    height: SanadSizes.buttonHeight.h,
                    margin: 0,
                  ),
          ),
          if (needed)
            Padding(
              padding: EdgeInsets.only(top: 10.h),
              child: SizedBox(
                width: double.infinity,
                child: PlainButton(
                  t('Later'),
                  onPressed: () => Navigator.of(ctx).pop(false),
                ),
              ),
            ),
        ],
      ),
    );
    return now ?? false;
  }

  Future<void> _complete() async {
    // Stored with Western digits whatever keyboard it was typed on.
    final jobReference = storedDigits(_jobRefCtrl.text).trim();
    if (jobReference.isEmpty) {
      setState(() => _jobRefError = t('Job ID is required'));
      AppSnackBars.errorSnackBar(t('Enter the Job ID before completing'));
      return;
    }
    if (_jobRefError != null) {
      setState(() => _jobRefError = null);
    }
    if (ProductRules.requireSignatureBeforeComplete) {
      var hasSig = _hasValidSignature();
      if (!hasSig) {
        AppSnackBars.errorSnackBar(t('Customer signature is required'));
        await _collectSignature();
        hasSig = _hasValidSignature();
        if (!hasSig) return;
      }
    }
    setState(() => _submitting = true);
    if (!_isPaid) {
      setState(() => _submitting = false);
      AppSnackBars.errorSnackBar(
        t('Collect payment before completing the job'),
      );
      if (mounted) Navigator.pop(context);
      return;
    }
    // Snapshot the draft keys: completing clears activeJob, and the keys must
    // still resolve to this job's entries afterwards.
    final draftKey = _draftKey;
    final jobRefDraftKey = _jobRefDraftKey;
    final issueLabel = JobDisplay.shown(
      (_job?['issue'] ?? widget.cubit.jobIssue).toString().trim(),
    );
    final job = _job;
    _finishing = job == null ? null : Map.of(job);
    final ok = await widget.cubit.completeJob(
      notes: _notesCtrl.text.trim(),
      jobReference: jobReference,
      jobId: _jobId,
    );
    // The job is completed; the papers are the next step, now or later.
    final jobId = _jobId ?? '';
    final papers =
        ok ? await PapersCenter.instance.afterCompletion(jobId) : null;
    if (!mounted) return;
    setState(() {
      _submitting = false;
      if (!ok) _finishing = null;
    });
    if (!ok) {
      AppSnackBars.errorSnackBar(
        widget.cubit.lastActionError ??
            t('Could not complete the job. Try again.'),
      );
      setState(() {});
      return;
    }
    _draftCleared = true;
    await CacheHelper.remove(draftKey);
    await CacheHelper.remove(jobRefDraftKey);
    if (!mounted) return;
    final submitNow = await _showCompletionSuccessDialog(issueLabel, papers);
    // Back to Home. Closing only this screen left the job screen underneath,
    // empty, as if the completion had failed.
    if (mounted) {
      final nav = Navigator.of(context);
      nav.popUntil((route) => route.isFirst);
      // ignore: discarded_futures
      PapersCenter.instance.refresh();
      if (submitNow) {
        // ignore: discarded_futures
        nav.push(SubmitJobScreen.route(
          jobId,
          title: jobTitleOf(jobReference, papers?.entry.job.service ?? ''),
        ));
      }
    }
    // Home is in view again: show what this job added to the balance.
    // ignore: discarded_futures
    widget.cubit.fetchHomeMeta(force: true);
  }

  @override
  void dispose() {
    // Keep a typed Job ID across sheet closes, same as the notes draft.
    if (!_draftCleared) {
      final jobReference = storedDigits(_jobRefCtrl.text).trim();
      if (jobReference.isNotEmpty) {
        // ignore: discarded_futures
        CacheHelper.save(_jobRefDraftKey, jobReference);
      }
    }
    _jobRefCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: t('Complete Job')),
      body: ListView(
        // Complete Job is the last row: keep it above the gesture bar.
        padding: EdgeInsets.fromLTRB(
          16.w,
          8.h,
          16.w,
          24.h + MediaQuery.viewPaddingOf(context).bottom,
        ),
        children: [
          WaitingJobStrip(cubit: widget.cubit),
          SizedBox(height: 4.h),
          Text(
            JobDisplay.shown(widget.cubit.jobIssue),
            style: _text(23, FontWeight.w700, SanadColors.ink)
                .copyWith(height: 1.2, letterSpacing: -0.2),
          ),
          SizedBox(height: 12.h),
          if (_readinessMessage != null) ...[
            Container(
              width: double.infinity,
              padding: EdgeInsets.all(12.w),
              decoration: BoxDecoration(
                color: SanadColors.dangerBg,
                borderRadius: BorderRadius.circular(SanadRadius.card.r),
                border: Border.all(color: SanadColors.redLine),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    t('Before you can complete'),
                    style: _text(13, FontWeight.w700, SanadColors.danger),
                  ),
                  SizedBox(height: 2.h),
                  Text(
                    _readinessMessage!,
                    style: _text(13, FontWeight.w400, SanadColors.danger),
                  ),
                ],
              ),
            ),
            SizedBox(height: 12.h),
          ],
          if (_jobStatus.isNotEmpty && !_isInProgress) ...[
            Text(
              t('Current status: {status}',
                  {'status': JobStatusLabels.labelFor(_jobStatus)}),
              style: _text(12, FontWeight.w600, SanadColors.amber),
            ),
            SizedBox(height: 12.h),
          ],
          SizedBox(height: 4.h),
          SanadLabel(t('Job ID')),
          SizedBox(height: 6.h),
          TextField(
            controller: _jobRefCtrl,
            maxLength: 64,
            textInputAction: TextInputAction.next,
            // A code: typed and read left to right in Arabic too.
            textDirection: TextDirection.ltr,
            // Finance identifier — never let the IME rewrite what was typed.
            autocorrect: false,
            enableSuggestions: false,
            onChanged: (value) {
              if (_jobRefError != null && value.trim().isNotEmpty) {
                setState(() => _jobRefError = null);
              }
            },
            style: _text(15, FontWeight.w400, SanadColors.ink),
            decoration: _fieldDeco(t('Enter the Job ID')).copyWith(
              errorText: _jobRefError,
              counterText: '',
            ),
          ),
          SizedBox(height: 14.h),
          SanadLabel(t('Notes')),
          SizedBox(height: 6.h),
          TextField(
            controller: _notesCtrl,
            minLines: 5,
            maxLines: 5,
            style: _text(15, FontWeight.w400, SanadColors.ink),
            decoration: _fieldDeco(t('Add notes…')),
          ),
          SizedBox(height: 20.h),
          if (widget.cubit.signatureClearedBanner)
            Container(
              width: double.infinity,
              padding: EdgeInsets.all(12.w),
              margin: EdgeInsets.only(bottom: 12.h),
              decoration: BoxDecoration(
                color: SanadColors.amberBg,
                borderRadius: BorderRadius.circular(SanadRadius.button.r),
                border: Border.all(
                  color: SanadColors.amber.withValues(alpha: 0.3),
                ),
              ),
              child: Text(
                t('Job details changed — customer must sign again.'),
                style: _text(13, FontWeight.w400, SanadColors.amber),
              ),
            ),
          if (!_hasValidSignature()) ...[
            _GreyButton(
              label: t('Collect customer signature'),
              onPressed: _submitting ? null : _collectSignature,
            ),
            SizedBox(height: SanadSizes.gap.h),
          ],
          _GreyButton(
            label: t('Save Progress'),
            onPressed: _submitting ? null : _saveDraft,
          ),
          SizedBox(height: SanadSizes.gap.h),
          // Greyed out while it cannot be used: at full colour it looked
          // ready and did nothing when tapped.
          Opacity(
            opacity: (!_isPaid || !_isInProgress || _readinessMessage != null)
                ? 0.45
                : 1,
            child: AppButton(
              isLoading: _submitting || widget.cubit.isLoadingAction,
              onPressed: (_submitting ||
                      !_isPaid ||
                      !_isInProgress ||
                      _readinessMessage != null)
                  ? null
                  : _complete,
              label: t('Complete Job'),
              margin: 0,
              width: double.infinity,
              bgColor: SanadColors.red,
              textColor: Colors.white,
              height: SanadSizes.buttonHeight.h,
            ),
          ),
        ],
      ),
    );
  }
}

TextStyle _text(double size, FontWeight weight, Color color) => TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
    );

/// White field with a grey hairline, red when focused.
InputDecoration _fieldDeco(String hint) {
  final radius = BorderRadius.circular(SanadRadius.field.r);
  return InputDecoration(
    hintText: hint,
    hintStyle: _text(15, FontWeight.w400, SanadColors.faint),
    filled: true,
    fillColor: SanadColors.ground,
    contentPadding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 13.h),
    border: OutlineInputBorder(
      borderRadius: radius,
      borderSide: const BorderSide(color: SanadColors.fieldLine),
    ),
    enabledBorder: OutlineInputBorder(
      borderRadius: radius,
      borderSide: const BorderSide(color: SanadColors.fieldLine),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: radius,
      borderSide: const BorderSide(color: SanadColors.red, width: 1.2),
    ),
  );
}

/// White button with a grey outline: the steps before completing.
class _GreyButton extends StatelessWidget {
  const _GreyButton({required this.label, required this.onPressed});

  final String label;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return OutlinedButton(
      onPressed: onPressed,
      style: OutlinedButton.styleFrom(
        minimumSize: Size(double.infinity, SanadSizes.buttonHeight.h),
        foregroundColor: SanadColors.ink,
        side: const BorderSide(color: SanadColors.fieldLine),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SanadRadius.button.r),
        ),
      ),
      child: Text(label, style: _text(15, FontWeight.w600, SanadColors.ink)),
    );
  }
}

/// Legacy sheet wrapper (unused by new flow; kept for imports).
class CompleteJobSheet extends StatelessWidget {
  const CompleteJobSheet({
    super.key,
    required this.price,
    required this.issue,
    required this.isLoading,
    required this.onSubmit,
  });

  final double? price;
  final String issue;
  final bool isLoading;
  final Future<bool> Function({
    required String notes,
    required List<String> photoLabels,
  }) onSubmit;

  @override
  Widget build(BuildContext context) {
    return const SizedBox.shrink();
  }
}
