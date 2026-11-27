import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/notification_time.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import '../../../../core/config/tech_market.dart';

/// Read-only invoice for a completed / paid job.
class InvoiceScreen extends StatefulWidget {
  const InvoiceScreen({super.key, required this.jobId, this.jobReference = ''});

  final String jobId;

  /// Technician-entered Job ID, so the invoice shows the same value as the
  /// activity card / details header. Empty for legacy jobs without one.
  final String jobReference;

  @override
  State<InvoiceScreen> createState() => _InvoiceScreenState();
}

class _InvoiceScreenState extends State<InvoiceScreen> {
  bool _loading = true;
  String? _error;
  Map<String, dynamic>? _receipt;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await DioHelper.getData(
        url: EndPoints.receiptByJob(widget.jobId),
      );
      if (res.statusCode == 200) {
        final receipt = res.data['receipt'];
        if (receipt is Map) {
          _receipt = Map<String, dynamic>.from(receipt);
        } else {
          _error = t('No invoice found for this job');
        }
      } else if (res.statusCode == 404) {
        _error = t('No invoice found for this job');
      } else {
        _error = DioHelper.errorMessage(res) ?? t('Failed to load invoice');
      }
    } catch (_) {
      _error = t('Failed to load invoice');
    }
    if (mounted) setState(() => _loading = false);
  }

  String _formatDate(dynamic raw) => jobDateTimeLabel(raw);

  /// The invoice has always written the amount first in English
  /// ("170.00 QAR"), so it keeps that; Arabic has its one form.
  String _amount(String number) =>
      appIsArabic ? money(number) : '$number ${TechMarket.currency}';

  String _formatAmount(dynamic raw) {
    if (raw is num) return _amount(raw.toStringAsFixed(2));
    final parsed = double.tryParse(raw?.toString() ?? '');
    if (parsed != null) return _amount(parsed.toStringAsFixed(2));
    return '—';
  }

  /// How the job was paid, in the app's language. The server sends its own
  /// word ("cash", "fawran", "paid"); one the app has no Arabic for is
  /// shown as it came.
  static const _paymentWords = {
    'cash',
    'card',
    'wallet',
    'fawran',
    'membership',
    'paid',
    'unpaid',
    'pending',
  };

  String _paymentLabel(String raw) =>
      _paymentWords.contains(raw) ? t(raw) : raw;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: t('Invoice')),
      body: _loading
          ? const Center(
              child: CircularProgressIndicator(color: SanadColors.red),
            )
          : _error != null
              ? Center(
                  child: Padding(
                    padding: EdgeInsets.all(24.w),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.receipt_long_outlined,
                            size: 48.r, color: SanadColors.faint),
                        SizedBox(height: 12.h),
                        Text(
                          _error!,
                          textAlign: TextAlign.center,
                          style: _text(14, SanadColors.muted),
                        ),
                        SizedBox(height: 12.h),
                        TextButton(
                          onPressed: _load,
                          child: Text(t('Retry')),
                        ),
                      ],
                    ),
                  ),
                )
              : SingleChildScrollView(
                  padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 16.h),
                  child: Center(
                    child: ConstrainedBox(
                      constraints: BoxConstraints(maxWidth: 420.w),
                      child: SanadCard(
                        padding: EdgeInsets.fromLTRB(14.w, 14.h, 14.w, 6.h),
                        child: _buildInvoiceBody(),
                      ),
                    ),
                  ),
                ),
    );
  }

  Widget _buildInvoiceBody() {
    final receipt = _receipt!;
    final items = receipt['items'];
    final jobRef = receipt['job_id']?.toString() ?? widget.jobId;
    final fakeJob = <String, dynamic>{
      '_id': jobRef,
      'job_reference':
          receipt['job_reference']?.toString() ?? widget.jobReference,
    };

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          t('INVOICE'),
          // Arabic letters join: spacing them apart breaks the word.
          style: _text(17, SanadColors.ink, weight: FontWeight.w700)
              .copyWith(letterSpacing: appIsArabic ? 0 : 1.2),
        ),
        SizedBox(height: 2.h),
        Text(t('Sanad Technician'), style: _text(12, SanadColors.muted)),
        SizedBox(height: 10.h),
        const Divider(height: 1, color: SanadColors.line),
        SanadKeyValue(t('Job Id'), ltrText(JobDisplay.ocId(fakeJob))),
        SanadKeyValue(
          t('Amount'),
          _formatAmount(receipt['total_amount']),
          valueWidget: Text(
            _formatAmount(receipt['total_amount']),
            textAlign: TextAlign.end,
            style: _text(20, SanadColors.red, weight: FontWeight.w800),
          ),
        ),
        SanadKeyValue(
          t('Payment'),
          _paymentLabel(
            (receipt['payment_method'] ?? receipt['payment_status'] ?? '—')
                .toString(),
          ),
        ),
        SanadKeyValue(
          t('Date'),
          _formatDate(receipt['issued_at'] ?? receipt['createdAt']),
          last: !(items is List && items.isNotEmpty),
        ),
        if (items is List && items.isNotEmpty) ...[
          SizedBox(height: 12.h),
          Text(
            t('Line items'),
            style: _text(12, SanadColors.muted, weight: FontWeight.w600),
          ),
          SizedBox(height: 4.h),
          ...items.whereType<Map>().map((item) {
            final desc = (item['description'] ?? t('Item')).toString();
            final qty = item['quantity'] ?? 1;
            final price = item['price'];
            final lineTotal = price is num
                ? (price * (qty is num ? qty : 1)).toStringAsFixed(2)
                : '—';
            return Padding(
              padding: EdgeInsets.symmetric(vertical: 6.h),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Text(
                      '$desc × ${localDigits('$qty')}',
                      style: _text(13, SanadColors.ink),
                    ),
                  ),
                  SizedBox(width: 12.w),
                  Text(
                    _amount(lineTotal),

                    style: _text(13, SanadColors.ink, weight: FontWeight.w600),
                  ),
                ],
              ),
            );
          }),
          SizedBox(height: 6.h),
        ],
      ],
    );
  }
}

TextStyle _text(
  double size,
  Color color, {
  FontWeight weight = FontWeight.w400,
}) =>
    TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
    );
