import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/config/job_reveal.dart';
import 'package:clicks_technician/core/constants/job_types.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/maps_launcher.dart';
import 'package:clicks_technician/core/helper/notification_time.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/open_active_job_screen.dart';
import 'package:clicks_technician/features/home/ui/view/invoice_screen.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/activity_job_card.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/customer_phone.dart';
import 'package:clicks_technician/features/money_requests/ui/request_money_button.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:url_launcher/url_launcher.dart';

/// Read-only Activity Details — Figma-style sections + Continue / View Receipt.
// The place and the price follow the same rule as the live job screen:
// see `JobReveal`.
/// What the job is shows once the technician accepted it (owner, 2 Dec
/// 2026); an assigned job opened from Activity keeps it hidden.
bool _typeVisible(Map<String, dynamic> job, [HomeCubit? cubit]) =>
    cubit?.typeVisibleFor(job) ?? JobReveal.typeVisible(job);

class ActivityDetailsScreen extends StatefulWidget {
  const ActivityDetailsScreen({
    super.key,
    required this.job,
    this.cubit,
  });

  final Map<String, dynamic> job;
  final HomeCubit? cubit;

  @override
  State<ActivityDetailsScreen> createState() => _ActivityDetailsScreenState();
}

class _ActivityDetailsScreenState extends State<ActivityDetailsScreen> {
  bool _loading = true;
  String? _error;
  Map<String, dynamic>? _job;
  List<Map<String, dynamic>> _repairs = [];
  Map<String, dynamic>? _pricing;
  Map<String, dynamic>? _receipt;

  String get _jobId =>
      (_job?['_id'] ?? widget.job['_id'] ?? widget.job['job_id'] ?? '')
          .toString();

  String get _status =>
      (_job?['job_status'] ??
              _job?['status'] ??
              widget.job['job_status'] ??
              widget.job['status'] ??
              '')
          .toString();

  String get _paymentStatus =>
      (_job?['payment_status'] ?? widget.job['payment_status'] ?? '').toString();

  bool get _canContinue =>
      ['accepted', 'en_route', 'arrived', 'in_progress', 'on_hold']
          .contains(_status) ||
      (_status == 'completed' && _paymentStatus != 'paid');

  /// Assigned jobs need Accept first (multi-job: dispatch may assign a second
  /// job while the technician is busy on another).
  bool get _canAccept => _status == 'assigned' && widget.cubit != null;

  bool get _showReceipt =>
      _status == 'completed' || _paymentStatus == 'paid' || _receipt != null;

  @override
  void initState() {
    super.initState();
    _job = Map<String, dynamic>.from(widget.job);
    _load();
  }

  Future<void> _load() async {
    final id = (widget.job['_id'] ?? widget.job['job_id'] ?? '').toString();
    if (id.isEmpty) {
      setState(() {
        _loading = false;
        _error = t('Missing job id');
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await DioHelper.getData(
        url: EndPoints.jobActivityDetail(id),
      );
      if (res.statusCode == 200) {
        final data = res.data;
        if (data is Map) {
          final job = data['job'];
          if (job is Map) {
            _job = Map<String, dynamic>.from(job);
          }
          final repairs = data['repairs'];
          if (repairs is List) {
            _repairs = repairs
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList();
          }
          final pricing = data['pricing'];
          if (pricing is Map) {
            _pricing = Map<String, dynamic>.from(pricing);
          }
          final receipt = data['receipt'];
          if (receipt is Map) {
            _receipt = Map<String, dynamic>.from(receipt);
          }
        }
      } else {
        _error = DioHelper.errorMessage(res) ?? t('Failed to load details');
      }
    } catch (_) {
      _error = t('Failed to load details');
    }
    if (mounted) setState(() => _loading = false);
  }

  String _fmtDate(dynamic raw) => jobDateTimeLabel(raw);

  String _fmtMoney(dynamic raw) {
    final n = raw is num ? raw : double.tryParse(raw?.toString() ?? '');
    if (n == null) return money('—', short: true);
    // Whole amounts stay short; 150.50 is not shown as 151.
    final whole = n == n.roundToDouble();
    return money(n.toStringAsFixed(whole ? 0 : 2), short: true);
  }

  String _repairName(Map<String, dynamic> r) {
    final name = (r['name'] ?? '').toString().trim();
    if (name.isNotEmpty) return name;
    final desc = (r['description'] ?? '').toString().trim();
    if (desc.isEmpty) return t('Repair');
    final first = desc.split('\n').first.trim();
    return first.length > 40 ? '${first.substring(0, 40)}…' : first;
  }

  Future<void> _onContinue() async {
    final cubit = widget.cubit;
    if (cubit == null) {
      AppSnackBars.errorSnackBar(t('Cannot open job right now'));
      return;
    }
    final ok = await cubit.continueJob(_jobId);
    if (!mounted) return;
    if (ok) {
      Navigator.of(context).pop();
      await openActiveJobScreen(context, cubit);
    } else {
      AppSnackBars.errorSnackBar(t('Could not open this job'));
    }
  }

  Future<void> _onAccept() async {
    final cubit = widget.cubit;
    if (cubit == null) {
      AppSnackBars.errorSnackBar(t('Cannot accept job right now'));
      return;
    }
    final ok = await cubit.acceptJobById(_jobId);
    if (!mounted) return;
    if (!ok) {
      AppSnackBars.errorSnackBar(
        cubit.lastActionError ?? t('Could not accept this job'),
      );
      return;
    }
    await cubit.focusJob(_jobId);
    if (!mounted) return;
    Navigator.of(context).pop();
    await openActiveJobScreen(context, cubit);
  }

  Future<void> _openReceiptImage(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    final job = _job ?? widget.job;

    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: t('Activity Details')),
      body: _loading
          ? const Center(
              child: CircularProgressIndicator(color: SanadColors.red),
            )
          : _error != null && _job == null
              ? Center(
                  child: Padding(
                    padding: EdgeInsets.all(24.w),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!, style: _text(14, SanadColors.muted)),
                        SizedBox(height: 12.h),
                        TextButton(onPressed: _load, child: Text(t('Retry'))),
                      ],
                    ),
                  ),
                )
              : Column(
                  children: [
                    Expanded(
                      child: RefreshIndicator(
                        color: SanadColors.red,
                        onRefresh: _load,
                        child: ListView(
                          padding:
                              EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 16.h),
                          children: [
                            if (_error != null)
                              Padding(
                                padding: EdgeInsets.only(bottom: 8.h),
                                child: Text(
                                  _error!,
                                  style: _text(12, SanadColors.red),
                                ),
                              ),
                            _JobStatusCard(
                              job: job,
                              status: _status,
                              scheduledLabel: _fmtDate(
                                job['dateTime'] ?? job['createdAt'],
                              ),
                              completedLabel: job['completed_at'] != null
                                  ? _fmtDate(job['completed_at'])
                                  : null,
                            ),
                            SizedBox(height: 12.h),
                            _ClientCard(
                              job: job,
                              showLocation: widget.cubit != null
                                  ? widget.cubit!.locationVisibleFor(job)
                                  : JobReveal.locationVisible(job),
                              canRevealPhone: widget.cubit != null
                                  ? widget.cubit!.phoneRevealableFor(job)
                                  : JobReveal.phoneRevealable(job),
                              latitude: widget.cubit?.lastLatitude,
                              longitude: widget.cubit?.lastLongitude,
                            ),
                            SizedBox(height: 12.h),
                            _SectionCard(
                              icon: Icons.directions_car_outlined,
                              title: t('Vehicle Details:'),
                              child: Text(
                                JobDisplay.vehicleLine(job,
                                    typeVisible:
                                        _typeVisible(job, widget.cubit)),
                                style: _text(14, SanadColors.ink),
                              ),
                            ),
                            SizedBox(height: 12.h),
                            _SectionCard(
                              icon: Icons.build_outlined,
                              title: t('Job Description:'),
                              child: _ContentText(
                                _typeVisible(job, widget.cubit)
                                    ? JobDisplay.shown(
                                        (job['task_description'] ??
                                                job['issue'] ??
                                                '—')
                                            .toString(),
                                      )
                                    : JobReveal.typeHiddenText,
                                style: _text(14, SanadColors.ink, height: 1.4),
                              ),
                            ),
                            SizedBox(height: 12.h),
                            _RepairsCard(
                              repairs: _repairs,
                              repairName: _repairName,
                              formatMoney: _fmtMoney,
                              onViewReceipt: _openReceiptImage,
                              showPrices: widget.cubit != null
                                  ? widget.cubit!.priceVisibleFor(job)
                                  : JobReveal.priceVisible(job),
                            ),
                            SizedBox(height: 12.h),
                            if (widget.cubit != null
                                ? widget.cubit!.priceVisibleFor(job)
                                : JobReveal.priceVisible(job))
                              _SummaryCard(
                                pricing: _pricing,
                                jobPrice: job['price'],
                                formatMoney: _fmtMoney,
                              )
                            else
                              _SectionCard(
                                icon: Icons.payments_outlined,
                                title: t('Price:'),
                                child: Text(
                                  JobReveal.priceHiddenText,
                                  style: _text(14, SanadColors.muted),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                    SafeArea(
                      top: false,
                      child: Padding(
                        padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 12.h),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            // Money for a part from this job, at every step
                            // and after it is completed (owner, 10 Dec 2026).
                            if (_jobId.isNotEmpty &&
                                RequestMoneyButton.shownFor(_status)) ...[
                              RequestMoneyButton(
                                jobId: _jobId,
                                jobReference: JobDisplay.ocId(job),
                              ),
                              SizedBox(height: 10.h),
                            ],
                            _bottomAction(job),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
    );
  }

  /// Accept, Continue, or View Receipt, whichever this job is at.
  Widget _bottomAction(Map<String, dynamic> job) {
    if (_canAccept) {
      return AppButton(
        onPressed: _onAccept,
        label: t('Accept job'),
        margin: 0,
        width: double.infinity,
        bgColor: SanadColors.red,
        textColor: Colors.white,
      );
    }
    if (_canContinue && widget.cubit != null) {
      return AppButton(
        onPressed: _onContinue,
        label: _status == 'completed'
            ? t('Continue to payment')
            : t('Continue job'),
        margin: 0,
        width: double.infinity,
        bgColor: SanadColors.red,
        textColor: Colors.white,
      );
    }
    if (!_showReceipt) return const SizedBox.shrink();
    return AppButton(
      onPressed: _jobId.isEmpty
          ? null
          : () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => InvoiceScreen(
                    jobId: _jobId,
                    jobReference: job['job_reference']?.toString() ?? '',
                  ),
                ),
              );
            },
      label: t('View Receipt'),
      margin: 0,
      width: double.infinity,
      bgColor: SanadColors.red,
      textColor: Colors.white,
    );
  }
}

class _JobStatusCard extends StatelessWidget {
  const _JobStatusCard({
    required this.job,
    required this.status,
    required this.scheduledLabel,
    this.completedLabel,
  });

  final Map<String, dynamic> job;
  final String status;
  final String scheduledLabel;
  final String? completedLabel;

  @override
  Widget build(BuildContext context) {
    return _CardShell(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            t('Job Id: {id}', {'id': ltrCode(JobDisplay.ocId(job))}),
            style: _text(17, SanadColors.ink, weight: FontWeight.w700),
          ),
          SizedBox(height: 3.h),
          Text(
            // A job type the app knows is named in the app's language; any
            // other wording is shown as it was written.
            // Until the job is accepted only "Service" (owner, 2 Dec 2026).
            jobTypeLabel(
              _typeVisible(job)
                  ? (job['issue'] ?? job['jobType'] ?? t('Service')).toString()
                  : t('Service'),
            ),
            style: _text(14, SanadColors.ink),
          ),
          SizedBox(height: 3.h),
          Text(scheduledLabel, style: _text(12, SanadColors.muted)),
          if (completedLabel != null) ...[
            SizedBox(height: 6.h),
            SanadPill(completedLabel!, tone: SanadTone.green),
          ],
          SizedBox(height: 8.h),
          Align(
            alignment: AlignmentDirectional.centerEnd,
            child: SanadPill(
              JobDisplay.statusLabel(status),
              tone: activityStatusTone(status),
            ),
          ),
        ],
      ),
    );
  }
}

class _ClientCard extends StatelessWidget {
  const _ClientCard({
    required this.job,
    required this.showLocation,
    required this.canRevealPhone,
    this.latitude,
    this.longitude,
  });

  /// False before the job is accepted: the address is not written or opened.
  final bool showLocation;

  /// The number shows hidden; Reveal is offered once the job is accepted,
  /// never on a cancelled job (see [CustomerPhone]).
  final bool canRevealPhone;
  final double? latitude;
  final double? longitude;

  final Map<String, dynamic> job;

  @override
  Widget build(BuildContext context) {
    final customer = job['customer_id'] ?? job['customer'];
    final phoneFromCustomer = customer is Map
        ? (customer['phone'] ?? customer['phone_number'] ?? '').toString()
        : '';
    final phone = (job['clientMobileNumber'] ?? phoneFromCustomer).toString();
    final name = (job['clientName'] ?? '—').toString();
    final location = formatJobLocationDisplayFromMap(job);
    final coords = jobLatLngFromMap(job);

    return _SectionCard(
      icon: Icons.person_outline,
      title: t('Client Details:'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            name,
            style: _text(14, SanadColors.ink, weight: FontWeight.w700),
          ),
          if (phone.isNotEmpty) ...[
            SizedBox(height: 6.h),
            CustomerPhone(
              key: const ValueKey('activity-phone'),
              jobId: (job['_id'] ?? job['job_id'])?.toString(),
              phone: phone,
              canReveal: canRevealPhone,
              screen: 'activity',
              style: _text(14, SanadColors.ink, weight: FontWeight.w600),
              latitude: latitude,
              longitude: longitude,
            ),
          ],
          SizedBox(height: 6.h),
          if (!showLocation)
            Text(
              JobReveal.locationHiddenText,
              style: _text(14, SanadColors.muted),
            )
          else
          InkWell(
            onTap: location == '—'
                ? null
                : () => openJobLocationInMaps(
                      location,
                      lat: coords?.lat,
                      lng: coords?.lng,
                    ),
            child: Text(
              // A pin ("25.28, 51.53") reads left to right, latitude first.
              // Arabic digits would swap the two numbers round the comma
              // without the left-to-right mark put after it. An address
              // is shown as it was written. Maps above gets [location].
              coords != null && appIsArabic
                  ? ltrText(location.replaceAll(', ', ',‎ '))
                  : jobLocationLabel(location),
              style: _text(14, SanadColors.red, weight: FontWeight.w600)
                  .copyWith(
                decoration: TextDecoration.underline,
                decorationColor: SanadColors.red,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _RepairsCard extends StatelessWidget {
  const _RepairsCard({
    required this.repairs,
    required this.repairName,
    required this.formatMoney,
    required this.onViewReceipt,
    required this.showPrices,
  });

  /// False until the technician has arrived: names only, no amounts.
  final bool showPrices;
  final List<Map<String, dynamic>> repairs;
  final String Function(Map<String, dynamic>) repairName;
  final String Function(dynamic) formatMoney;
  final Future<void> Function(String url) onViewReceipt;

  @override
  Widget build(BuildContext context) {
    return _SectionCard(
      icon: Icons.settings_outlined,
      title: t('Repaired Procedure:'),
      child: repairs.isEmpty
          ? Text(t('No repair procedures added'),
              style: _text(14, SanadColors.muted))
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        t('Name'),
                        style: _text(12, SanadColors.muted,
                            weight: FontWeight.w600),
                      ),
                    ),
                    if (showPrices)
                      Text(
                        t('Price'),
                        style: _text(12, SanadColors.muted,
                            weight: FontWeight.w600),
                      ),
                  ],
                ),
                SizedBox(height: 6.h),
                ...repairs.map((r) {
                  final price = r['price'];
                  final qty = r['quantity'] is num ? r['quantity'] as num : 1;
                  final line = price is num ? price * qty : price;
                  return Padding(
                    padding: EdgeInsets.only(bottom: 4.h),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            repairName(r),
                            style: _text(14, SanadColors.ink),
                          ),
                        ),
                        if (showPrices)
                          Text(
                            formatMoney(line),
                            style: _text(14, SanadColors.green,
                                weight: FontWeight.w600),
                          ),
                      ],
                    ),
                  );
                }),
                SizedBox(height: 12.h),
                ...repairs.map((r) {
                  final desc = (r['description'] ?? '').toString();
                  final notes = (r['notes'] ?? '').toString();
                  final receiptUrl = (r['receipt_image_url'] ?? '').toString();
                  final price = r['price'];
                  final qty = r['quantity'] is num ? r['quantity'] as num : 1;
                  final line = price is num ? price * qty : price;
                  return Container(
                    margin: EdgeInsets.only(bottom: 10.h),
                    padding: EdgeInsets.all(12.w),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(SanadRadius.field.r),
                      border: Border.all(color: SanadColors.line),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                repairName(r),
                                style: _text(14, SanadColors.ink,
                                    weight: FontWeight.w600),
                              ),
                            ),
                            Text(
                              formatMoney(line),
                              style: _text(14, SanadColors.muted,
                                  weight: FontWeight.w600),
                            ),
                          ],
                        ),
                        if (desc.isNotEmpty) ...[
                          SizedBox(height: 8.h),
                          _ContentText(
                            desc,
                            style: _text(12, SanadColors.ink, height: 1.35),
                          ),
                        ],
                        if (receiptUrl.isNotEmpty) ...[
                          SizedBox(height: 8.h),
                          InkWell(
                            onTap: () => onViewReceipt(receiptUrl),
                            child: Row(
                              children: [
                                Icon(Icons.attach_file,
                                    size: 16.r, color: SanadColors.red),
                                SizedBox(width: 4.w),
                                Expanded(
                                  child: Text(
                                    t('View attachment'),
                                    style: _text(12, SanadColors.red,
                                            weight: FontWeight.w600)
                                        .copyWith(
                                      decoration: TextDecoration.underline,
                                      decorationColor: SanadColors.red,
                                    ),
                                  ),
                                ),
                                Icon(Icons.visibility_outlined,
                                    size: 18.r, color: SanadColors.muted),
                              ],
                            ),
                          ),
                        ],
                        if (notes.isNotEmpty) ...[
                          SizedBox(height: 8.h),
                          _ContentText(
                            notes,
                            style: _text(12, SanadColors.muted),
                          ),
                        ],
                      ],
                    ),
                  );
                }),
              ],
            ),
    );
  }
}

class _SummaryCard extends StatelessWidget {
  const _SummaryCard({
    required this.pricing,
    required this.jobPrice,
    required this.formatMoney,
  });

  final Map<String, dynamic>? pricing;
  final dynamic jobPrice;
  final String Function(dynamic) formatMoney;

  @override
  Widget build(BuildContext context) {
    final total = pricing?['total'] ?? jobPrice;
    final cost = pricing?['costTotal'] ?? 0;
    final profit = pricing?['profit'];
    final profitVal = profit is num
        ? profit
        : (total is num && cost is num ? total - cost : null);

    return _SectionCard(
      icon: Icons.attach_money,
      title: t('Summary:'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sumRow(t('Price'), formatMoney(total)),
          SizedBox(height: 6.h),
          _sumRow(t('Cost'), formatMoney(cost)),
          SizedBox(height: 8.h),
          Text(
            t('Profit : {amount}', {'amount': formatMoney(profitVal)}),
            style: _text(14, SanadColors.ink, weight: FontWeight.w700),
          ),
        ],
      ),
    );
  }

  Widget _sumRow(String label, String value) {
    return Row(
      children: [
        Expanded(
          child: Text(label, style: _text(14, SanadColors.muted)),
        ),
        Text(
          value,
          style: _text(14, SanadColors.ink, weight: FontWeight.w600),
        ),
      ],
    );
  }
}

class _SectionCard extends StatelessWidget {
  const _SectionCard({
    required this.icon,
    required this.title,
    required this.child,
  });

  final IconData icon;
  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return _CardShell(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 16.r, color: SanadColors.red),
              SizedBox(width: 8.w),
              Text(
                title,
                style: _text(12, SanadColors.muted, weight: FontWeight.w700),
              ),
            ],
          ),
          SizedBox(height: 6.h),
          child,
        ],
      ),
    );
  }
}

/// Words the app did not write (the job's description, a repair note): read
/// in their own language's direction, lined up with the rest of the card.
class _ContentText extends StatelessWidget {
  const _ContentText(this.text, {required this.style});

  final String text;
  final TextStyle style;

  @override
  Widget build(BuildContext context) {
    final layout = contentLayout(text);
    return SizedBox(
      width: double.infinity,
      child: Text(
        text,
        textDirection: layout.direction,
        textAlign: layout.align,
        style: style,
      ),
    );
  }
}

class _CardShell extends StatelessWidget {

  const _CardShell({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return SanadCard(padding: EdgeInsets.all(14.w), child: child);
  }
}

TextStyle _text(
  double size,
  Color color, {
  FontWeight weight = FontWeight.w400,
  double? height,
}) =>
    TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
      height: height,
    );
