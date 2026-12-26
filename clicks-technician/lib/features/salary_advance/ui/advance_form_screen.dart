import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/job_papers/ui/papers_parts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../data/salary_advance.dart';

/// The form's terms before signing, in the app's language and large enough
/// to read.
class AdvanceTermsScreen extends StatelessWidget {
  const AdvanceTermsScreen({super.key, required this.state});

  final SalaryAdvanceState state;

  static Route<void> route(SalaryAdvanceState state) => MaterialPageRoute<void>(
        settings: const RouteSettings(name: 'salary-advance-terms'),
        builder: (_) => AdvanceTermsScreen(state: state),
      );

  @override
  Widget build(BuildContext context) {
    final ar = appIsArabic;
    return PapersPageFrame(
      title: t('The form'),
      bottom: [
        BigRedButton(t('OK'), onPressed: () => Navigator.of(context).pop()),
      ],
      children: [
        for (final (i, term) in state.terms.indexed)
          Padding(
            padding: EdgeInsets.only(bottom: 12.h),
            child: SanadCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('${localDigits('${i + 1}')}. ${ar ? term.ar : term.en}',
                      style: papersText(15, SanadColors.ink,
                          weight: FontWeight.w700, height: 1.4)),
                  SizedBox(height: 4.h),
                  Text(ar ? term.textAr : term.text,
                      style: papersText(14.5, SanadColors.ink, height: 1.5)),
                ],
              ),
            ),
          ),
        Text(ar ? state.acknowledgementAr : state.acknowledgement,
            style: papersText(14, SanadColors.muted, height: 1.5)),
      ],
    );
  }
}

/// The signed form, as HR and finance print it. Pinch to read it closer.
class AdvanceFormScreen extends StatefulWidget {
  const AdvanceFormScreen({super.key, required this.advanceId});

  final String advanceId;

  static Route<void> route(String id) => MaterialPageRoute<void>(
        settings: const RouteSettings(name: 'salary-advance-form'),
        builder: (_) => AdvanceFormScreen(advanceId: id),
      );

  @override
  State<AdvanceFormScreen> createState() => _AdvanceFormScreenState();
}

class _AdvanceFormScreenState extends State<AdvanceFormScreen> {
  SignedAdvanceForm? _form;
  String _error = '';

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    setState(() => _error = '');
    final answer = await SalaryAdvanceApi.form(widget.advanceId);
    if (!mounted) return;
    setState(() {
      _form = answer.value;
      _error = answer.ok ? '' : answer.message;
    });
  }

  @override
  Widget build(BuildContext context) {
    final form = _form;
    return Scaffold(
      backgroundColor: const Color(0xFFE9ECF1),
      appBar: SanadAppBar(title: t('My signed form')),
      body: SafeArea(
        top: false,
        child: form != null
            ? LayoutBuilder(
                builder: (context, box) => InteractiveViewer(
                  maxScale: 5,
                  constrained: false,
                  child: SizedBox(
                    width: box.maxWidth,
                    child: Padding(
                      padding: EdgeInsets.all(8.w),
                      child: FittedBox(
                        fit: BoxFit.fitWidth,
                        child: AdvanceFormSheet(form: form),
                      ),
                    ),
                  ),
                ),
              )
            : Center(
                child: _error.isEmpty
                    ? const CircularProgressIndicator(color: SanadColors.red)
                    : Padding(
                        padding: EdgeInsets.all(24.w),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(_error,
                                textAlign: TextAlign.center,
                                style: papersText(15, SanadColors.muted,
                                    height: 1.5)),
                            SizedBox(height: 16.h),
                            PlainButton(t('Try again'),
                                onPressed: () => unawaited(_load())),
                          ],
                        ),
                      ),
              ),
      ),
    );
  }
}

/// The paper itself: always in both languages, left to right, whatever the
/// app's language, because it is the company's document. The words come from
/// the server with the form, except the headings, which are the same on
/// every form.
class AdvanceFormSheet extends StatelessWidget {
  const AdvanceFormSheet({super.key, required this.form});

  final SignedAdvanceForm form;

  static const _navy = Color(0xFF0F3647);
  static const _grey = Color(0xFF6B7280);
  static const _cream = Color(0xFFF6F1EA);
  static const _rule = Color(0xFFE3DACD);
  static const _width = 780.0;

  static TextStyle _s(double size,
          {Color color = const Color(0xFF374151),
          FontWeight weight = FontWeight.w400,
          double height = 1.45}) =>
      TextStyle(
        fontFamily: 'Poppins',
        fontSize: size,
        color: color,
        fontWeight: weight,
        height: height,
        letterSpacing: 0,
      );

  static String _day(String iso) {
    final at = DateTime.tryParse(iso);
    if (at == null) return '';
    final day = iso.length > 10 ? at.toLocal() : at;
    String two(int n) => '$n'.padLeft(2, '0');
    return '${two(day.day)}/${two(day.month)}/${day.year}';
  }

  static String _amount(num value) => NumberFormat(
          value == value.roundToDouble() ? '#,##0' : '#,##0.00', 'en')
      .format(value);

  static String _arabicDigits(int n) =>
      String.fromCharCodes('$n'.codeUnits.map((c) => c - 48 + 0x660));

  static Widget _ar(String text, TextStyle style, {TextAlign? align}) => Text(
        text,
        textDirection: TextDirection.rtl,
        textAlign: align ?? TextAlign.right,
        style: style,
      );

  Widget _bar(String en, String ar) => Container(
        color: _navy,
        margin: const EdgeInsets.only(top: 12),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
        child: Row(
          children: [
            Expanded(
              child: Text(en.toUpperCase(),
                  style: _s(12.5, color: Colors.white, weight: FontWeight.w600)),
            ),
            _ar(ar, _s(13, color: Colors.white, weight: FontWeight.w600)),
          ],
        ),
      );

  static const _line = BorderSide(color: _rule);

  Widget _table(List<(String, Widget, String)> rows) => Table(
        border: const TableBorder(
            left: _line, right: _line, bottom: _line,
            horizontalInside: _line, verticalInside: _line),
        columnWidths: const {
          0: FlexColumnWidth(30),
          1: FlexColumnWidth(43),
          2: FlexColumnWidth(27),
        },
        defaultVerticalAlignment: TableCellVerticalAlignment.middle,
        children: [
          for (final (en, value, ar) in rows)
            TableRow(children: [
              _label(Text(en,
                  style: _s(12.5, color: _navy, weight: FontWeight.w600))),
              Padding(
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
                child: value,
              ),
              _label(_ar(ar, _s(13, color: _navy, weight: FontWeight.w600))),
            ]),
        ],
      );

  Widget _label(Widget child) => TableCell(
        verticalAlignment: TableCellVerticalAlignment.fill,
        child: ColoredBox(
          color: _cream,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
            child: Align(
              alignment: child is Text &&
                      child.textDirection == TextDirection.rtl
                  ? Alignment.centerRight
                  : Alignment.centerLeft,
              child: child,
            ),
          ),
        ),
      );

  Widget _twoLines(String en, String ar) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(en, style: _s(12.5)),
          if (ar.isNotEmpty) _ar(ar, _s(12.5)),
        ],
      );

  Widget _signer({
    required String en,
    required String ar,
    required String name,
    required String day,
    Uint8List? image,
    (String, String)? stamp,
  }) =>
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(en,
                    style: _s(12.5, color: _navy, weight: FontWeight.w600)),
              ),
              _ar(ar, _s(13, color: _navy, weight: FontWeight.w600)),
            ],
          ),
          SizedBox(
            height: 74,
            child: Center(
              child: image != null
                  ? Image.memory(image,
                      fit: BoxFit.contain,
                      errorBuilder: (_, __, ___) => const SizedBox.shrink())
                  : stamp != null
                      ? Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 14, vertical: 5),
                          decoration: BoxDecoration(
                            border: Border.all(color: _navy, width: 1.4),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(stamp.$1,
                                  style: _s(12.5,
                                      color: _navy, weight: FontWeight.w600)),
                              _ar(stamp.$2, _s(12, color: _navy)),
                            ],
                          ),
                        )
                      : null,
            ),
          ),
          const Divider(color: _rule, height: 1, thickness: 1.4),
          const SizedBox(height: 4),
          Text(name.isEmpty ? ' ' : name, style: _s(12.5, color: _grey)),
          const SizedBox(height: 8),
          Row(
            children: [
              Text('Date',
                  style: _s(12.5, color: _navy, weight: FontWeight.w600)),
              Expanded(
                child: Text(day,
                    textAlign: TextAlign.center,
                    style: _s(13, color: const Color(0xFF111827))),
              ),
              _ar('التاريخ', _s(13, color: _navy, weight: FontWeight.w600)),
            ],
          ),
        ],
      );

  static Uint8List? _picture(String dataUrl) {
    final comma = dataUrl.indexOf(',');
    if (!dataUrl.startsWith('data:image/') || comma < 0) return null;
    try {
      return base64Decode(dataUrl.substring(comma + 1));
    } catch (_) {
      return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final company = form.at('company', 'legal_name');
    final currency = form.currency;
    final position = [
      form.at('employee', 'team'),
      form.at('employee', 'job_title'),
    ].where((p) => p.isNotEmpty).join(' / ');
    final wording = form.data['wording'];
    String words(String key) =>
        wording is Map ? (wording[key] ?? '').toString() : '';
    final approved = form.at('approval', 'status') == 'approved';
    final email = form.at('company', 'email');
    final registration = form.at('company', 'registration_no');
    final footer = [
      form.at('company', 'footer_name').isEmpty
          ? company
          : form.at('company', 'footer_name'),
      form.at('company', 'website'),
      email,
    ].where((p) => p.isNotEmpty).join('  ·  ');
    return Directionality(
      textDirection: TextDirection.ltr,
      child: Container(
        width: _width,
        color: Colors.white,
        padding: const EdgeInsets.fromLTRB(44, 34, 44, 26),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Image.asset('assets/images/letterhead_logo.png', width: 176),
                const SizedBox(width: 20),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(company.toUpperCase(),
                          textAlign: TextAlign.right,
                          style:
                              _s(16, color: _navy, weight: FontWeight.w600)),
                      const SizedBox(height: 4),
                      for (final line in [
                        if (registration.isNotEmpty)
                          'Commercial Registration No: $registration',
                        ...form.addressLines,
                        if (email.isNotEmpty) email,
                      ])
                        Text(line,
                            textAlign: TextAlign.right,
                            style: _s(11.5, color: _grey, height: 1.5)),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            const Divider(color: _navy, height: 2, thickness: 2),
            const SizedBox(height: 7),
            Row(
              children: [
                Text('Doc Ref: ${form.refNo}',
                    style: _s(11, color: _navy, weight: FontWeight.w500)),
                const SizedBox(width: 16),
                Expanded(
                  child: Text('Issued by: $company — HR & Operations',
                      textAlign: TextAlign.right,
                      style: _s(11, color: _grey)),
                ),
              ],
            ),
            const SizedBox(height: 9),
            Container(
              decoration: BoxDecoration(border: Border.all(color: _navy)),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
              child: Row(
                children: [
                  Expanded(
                    child: Text.rich(TextSpan(children: [
                      TextSpan(
                          text: 'SALARY ADVANCE REQUEST FORM ',
                          style:
                              _s(13, color: _navy, weight: FontWeight.w700)),
                      TextSpan(
                          text: '— Employee Declaration',
                          style:
                              _s(12.5, color: _navy, weight: FontWeight.w500)),
                    ])),
                  ),
                  _ar('طلب سلفة على الراتب — إقرار الموظف',
                      _s(13.5, color: _navy, weight: FontWeight.w600)),
                ],
              ),
            ),
            _bar('Employee Details', 'بيانات الموظف'),
            _table([
              (
                'Employer',
                _twoLines(company, form.at('company', 'legal_name_ar')),
                'صاحب العمل'
              ),
              (
                'Employee name',
                _twoLines(form.at('employee', 'name'),
                    form.at('employee', 'name_ar')),
                'اسم الموظف'
              ),
              (
                'Employee ID',
                Text(form.at('employee', 'staff_no'), style: _s(12.5)),
                'رقم الموظف'
              ),
              (
                'Department / Position',
                _twoLines(position, form.at('employee', 'job_title_ar')),
                'القسم / المسمى الوظيفي'
              ),
            ]),
            _bar('Advance Request Details', 'تفاصيل طلب السلفة'),
            _table([
              (
                'Amount requested ($currency)',
                Text(_amount(form.numberAt('advance', 'amount')),
                    style: _s(13, color: _navy, weight: FontWeight.w700)),
                'المبلغ المطلوب (${arabicCurrency(currency)})'
              ),
              (
                'Date of request',
                Text(_day(form.at('advance', 'requested_on')),
                    style: _s(12.5)),
                'تاريخ الطلب'
              ),
            ]),
            if (form.terms.isNotEmpty)
              _bar('Terms & Conditions of the Advance', 'شروط وأحكام السلفة'),
            if (form.terms.isNotEmpty) Table(
              border: const TableBorder(
                  left: _line, right: _line, bottom: _line,
                  horizontalInside: _line, verticalInside: _line),
              children: [
                for (final (i, term) in form.terms.indexed)
                  TableRow(
                    decoration:
                        BoxDecoration(color: i.isOdd ? _cream : Colors.white),
                    children: [
                      Padding(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 12, vertical: 6),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text('${i + 1}. ${term.en}',
                                style: _s(11.5,
                                    color: _navy, weight: FontWeight.w600)),
                            Text(term.text, style: _s(11)),
                          ],
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 12, vertical: 6),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            _ar('${_arabicDigits(i + 1)}. ${term.ar}',
                                _s(12, color: _navy, weight: FontWeight.w600)),
                            _ar(term.textAr, _s(11.5)),
                          ],
                        ),
                      ),
                    ],
                  ),
              ],
            ),
            if (words('acknowledgement').isNotEmpty)
              _bar('Acknowledgement', 'إقرار'),
            if (words('acknowledgement').isNotEmpty) Container(
              decoration: const BoxDecoration(
                border:
                    Border(left: _line, right: _line, bottom: _line),
              ),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(words('acknowledgement'), style: _s(11)),
                  const SizedBox(height: 3),
                  _ar(words('acknowledgementAr'), _s(11.5)),
                ],
              ),
            ),
            const SizedBox(height: 20),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: _signer(
                    en: 'Employee Signature',
                    ar: 'توقيع الموظف',
                    name: form.at('employee', 'name'),
                    image: _picture(form.at('signature', 'image')),
                    day: _day(form.at('signature', 'signed_at')),
                  ),
                ),
                const SizedBox(width: 56),
                Expanded(
                  child: _signer(
                    en: 'Authorized Approval',
                    ar: 'الموافقة المعتمدة',
                    name: [
                      form.at('approval', 'name'),
                      form.at('approval', 'role'),
                    ].where((p) => p.isNotEmpty).join(', '),
                    stamp: !form.has('approval')
                        ? null
                        : approved
                            ? (
                                'Approved: $currency ${_amount(form.numberAt('approval', 'amount'))}',
                                'تمت الموافقة'
                              )
                            : ('Not approved', 'لم تتم الموافقة'),
                    day: _day(form.at('approval', 'on')),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 34),
            Image.asset('assets/images/letterhead_tape.png',
                height: 7, fit: BoxFit.cover),
            const SizedBox(height: 8),
            Text(footer,
                textAlign: TextAlign.center,
                style: _s(11.5, color: _navy, weight: FontWeight.w500)),
          ],
        ),
      ),
    );
  }
}
