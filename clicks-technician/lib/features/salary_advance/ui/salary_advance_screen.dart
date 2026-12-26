import 'dart:async';

import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_events.dart';
import 'package:clicks_technician/features/job_papers/ui/papers_parts.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_parts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../data/salary_advance.dart';
import 'advance_form_screen.dart';
import 'signature_box.dart';

/// "January", from "2027-01".
String advanceMonth(String month) {
  final at = DateTime.tryParse('$month-01');
  return at == null ? '' : DateFormat('MMMM').format(at);
}

/// "5 Dec 2026".
String advanceDay(String day, {String pattern = 'd MMM yyyy'}) {
  final at = DateTime.tryParse(day);
  return at == null ? '' : localDigits(DateFormat(pattern).format(at.toLocal()));
}

String paidByName(String method) => switch (method) {
      'fawran' => t('Fawran'),
      'bank_transfer' => t('Bank transfer'),
      'cash' => t('Cash'),
      _ => method,
    };

/// Ask for part of the salary early, sign the form, and see the answer.
class SalaryAdvanceScreen extends StatefulWidget {
  const SalaryAdvanceScreen({super.key, this.ask = false});

  /// Straight to "How much do you need?".
  final bool ask;

  static const routeName = 'salary-advance';

  static Route<void> route({bool ask = false}) => MaterialPageRoute<void>(
        settings: const RouteSettings(name: routeName),
        builder: (_) => SalaryAdvanceScreen(ask: ask),
      );

  @override
  State<SalaryAdvanceScreen> createState() => _SalaryAdvanceScreenState();
}

enum _Page { state, amount, sign }

class _SalaryAdvanceScreenState extends State<SalaryAdvanceScreen> {
  SalaryAdvanceState? _state;
  String _error = '';
  _Page _page = _Page.state;
  String _typed = '';
  bool _busy = false;
  final _ink = SignatureInk();
  StreamSubscription<void>? _news;

  /// The answer may have come while the phone was in a pocket.
  late final AppLifecycleListener _life;

  @override
  void initState() {
    super.initState();
    _life = AppLifecycleListener(onResume: () {
      if (!_busy) unawaited(_load());
    });
    _news = PapersEvents.advanceUpdates.listen((_) => _load());
    if (widget.ask) _page = _Page.amount;
    unawaited(_load());
  }

  @override
  void dispose() {
    unawaited(_news?.cancel());
    _life.dispose();
    _ink.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (_state == null) setState(() => _error = '');
    final answer = await SalaryAdvanceApi.load();
    if (!mounted) return;
    setState(() {
      if (answer.ok) {
        _state = answer.value;
        _error = '';
        if (!_state!.canAsk) _page = _Page.state;
      } else if (_state == null) {
        _error = answer.message;
      }
    });
  }

  String _money(num value) => moneyAmount(value, _state?.currency ?? '');

  void _back() {
    if (_page == _Page.sign) {
      setState(() => _page = _Page.amount);
    } else if (_page == _Page.amount && _state?.shown != null) {
      setState(() => _page = _Page.state);
    } else {
      Navigator.of(context).pop();
    }
  }

  bool get _leavesOnBack =>
      _page == _Page.state || (_page == _Page.amount && _state?.shown == null);

  Future<void> _send() async {
    final amount = typedAmount(_typed);
    if (_busy || amount == null) return;
    if (!_ink.signed) {
      AppSnackBars.errorSnackBar(t('Sign in the box first.'));
      return;
    }
    setState(() => _busy = true);
    final answer = await SalaryAdvanceApi.ask(amount, await _ink.toDataUrl());
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (answer.ok) {
        _state = answer.value;
        _page = _Page.state;
        _typed = '';
        _ink.clear();
      }
    });
    if (!answer.ok) {
      AppSnackBars.errorSnackBar(answer.message);
      if (!answer.offline) unawaited(_load());
    }
  }

  Future<void> _cancel(Advance advance) async {
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(SanadRadius.dialog.r)),
        content: Text(
          t('Cancel your request for {amount}?',
              {'amount': _money(advance.amount)}),
          style: papersText(15, SanadColors.ink,
              weight: FontWeight.w600, height: 1.45),
        ),
        actions: [
          TextButton(
            style: TextButton.styleFrom(foregroundColor: SanadColors.muted),
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(t('Keep it')),
          ),
          TextButton(
            style: TextButton.styleFrom(foregroundColor: SanadColors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(t('Yes, cancel')),
          ),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    setState(() => _busy = true);
    final answer = await SalaryAdvanceApi.cancel(advance.id);
    if (!mounted) return;
    setState(() => _busy = false);
    if (answer.ok) {
      Navigator.of(context).pop();
      AppSnackBars.successSnackBar(t('Your request is cancelled.'));
    } else {
      AppSnackBars.errorSnackBar(answer.message);
      unawaited(_load());
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _leavesOnBack && !_busy,
      onPopInvokedWithResult: (popped, _) {
        if (!popped && !_busy) _back();
      },
      child: _content(),
    );
  }

  Widget _content() {
    final state = _state;
    if (state == null) {
      return PapersPageFrame(
        title: t('Salary advance'),
        bottom: [
          if (_error.isNotEmpty)
            PlainButton(t('Try again'), onPressed: () => unawaited(_load())),
        ],
        children: [
          SizedBox(height: 120.h),
          _error.isEmpty
              ? const Center(
                  child: CircularProgressIndicator(color: SanadColors.red))
              : Text(_error,
                  textAlign: TextAlign.center,
                  style: papersText(15, SanadColors.muted, height: 1.5)),
        ],
      );
    }
    final shown = state.shown;
    if (_page == _Page.sign && state.canAsk) return _sign(state);
    if (state.canAsk && (_page == _Page.amount || shown == null)) {
      return _amount(state);
    }
    return switch (shown?.phase) {
      AdvancePhase.waiting => _waiting(shown!),
      AdvancePhase.approved => _approved(shown!),
      AdvancePhase.sent => _sent(shown!),
      AdvancePhase.payingBack => _payingBack(shown!),
      AdvancePhase.refused => _refused(shown!, state.canAsk),
      AdvancePhase.over || null => _notNow(state),
    };
  }

  // -------------------------------------------------------------- asking --

  Widget _amount(SalaryAdvanceState state) {
    final amount = typedAmount(_typed);
    final tooMuch = amount != null && state.max > 0 && amount > state.max;
    return PapersPageFrame(
      title: t('Salary advance'),
      onBack: _back,
      keypad: NumberKeys(
        value: _typed,
        decimals: false,
        onChanged: (v) => setState(() => _typed = v),
      ),
      children: [
        BigQuestion(t('How much do you need?')),
        Text(
          t('You can ask for up to {amount}.', {'amount': _money(state.max)}),
          style: papersText(14, tooMuch ? SanadColors.danger : SanadColors.muted,
              weight: tooMuch ? FontWeight.w600 : FontWeight.w400, height: 1.4),
        ),
        SizedBox(height: 14.h),
        AmountBox(_typed, currency: state.currency),
        SizedBox(height: 16.h),
        BigRedButton(
          t('Next'),
          onPressed: amount == null || tooMuch
              ? null
              : () => setState(() => _page = _Page.sign),
        ),
      ],
    );
  }

  Widget _point(IconData icon, String text) => Padding(
        padding: EdgeInsets.symmetric(vertical: 7.h),
        child: Row(
          children: [
            Container(
              width: 42.r,
              height: 42.r,
              decoration: BoxDecoration(
                color: SanadColors.redWash,
                borderRadius: BorderRadius.circular(SanadRadius.button.r),
              ),
              child: Icon(icon, size: 21.r, color: SanadColors.red),
            ),
            SizedBox(width: 13.w),
            Expanded(
              child: Text(text,
                  style: papersText(14, SanadColors.ink, height: 1.4)),
            ),
          ],
        ),
      );

  Widget _sign(SalaryAdvanceState state) {
    final amount = typedAmount(_typed) ?? 0;
    return PapersPageFrame(
      title: t('Salary advance'),
      onBack: _back,
      bottom: [
        BigRedButton(
          t('Sign and send'),
          loading: _busy,
          onPressed: () => unawaited(_send()),
        ),
      ],
      children: [
        Text(t('You are asking for'),
            style: papersText(14, SanadColors.muted, height: 1.3)),
        _bigMoney(amount),
        SizedBox(height: 12.h),
        SanadCard(
          padding: EdgeInsets.symmetric(horizontal: 13.w, vertical: 7.h),
          child: Column(
            children: [
              _point(Icons.attach_money_rounded,
                  t('It comes off your salary each month until it is paid back.')),
              _point(Icons.schedule_rounded, t('One advance at a time.')),
              _point(Icons.description_outlined,
                  t('If you leave, the rest comes off your final pay.')),
            ],
          ),
        ),
        SizedBox(height: 8.h),
        UnderlinedLink(
          t('Read the full form'),
          atStart: true,
          onTap: () =>
              Navigator.of(context).push(AdvanceTermsScreen.route(state)),
        ),
        SizedBox(height: 8.h),
        Row(
          children: [
            Expanded(
              child: Text(t('Sign here'),
                  style: papersText(14, SanadColors.ink,
                      weight: FontWeight.w600)),
            ),
            TextButton(
              style: TextButton.styleFrom(foregroundColor: SanadColors.red),
              onPressed: _busy ? null : _ink.clear,
              child: Text(t('Clear'),
                  style:
                      papersText(14, SanadColors.red, weight: FontWeight.w600)),
            ),
          ],
        ),
        SignatureBox(ink: _ink, enabled: !_busy),
      ],
    );
  }

  // ------------------------------------------------------------- answers --

  Widget _bigMoney(num value) => FittedBox(
        fit: BoxFit.scaleDown,
        alignment: AlignmentDirectional.centerStart,
        child: Text(
          _money(value),
          style: papersText(40, SanadColors.ink,
              weight: FontWeight.w700, height: 1.25),
        ),
      );

  Widget _facts(List<(String, String)> rows) => SanadCard(
        padding: EdgeInsets.symmetric(horizontal: 16.w, vertical: 6.h),
        child: Column(
          children: [
            for (final (i, row) in rows.indexed)
              SanadKeyValue(row.$1, row.$2, last: i == rows.length - 1),
          ],
        ),
      );

  Widget _why(String note) {
    final layout = contentLayout(note);
    return SanadCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(t('Why'),
              style:
                  papersText(12, SanadColors.muted, weight: FontWeight.w600)),
          SizedBox(height: 4.h),
          Text(note,
              textDirection: layout.direction,
              textAlign: layout.align,
              style: papersText(15, SanadColors.ink, height: 1.4)),
        ],
      ),
    );
  }

  List<(String, String)> _payBack(Advance a, {bool all = true}) => [
        if (advanceMonth(a.firstMonth).isNotEmpty)
          (t('Comes off your salary from'), advanceMonth(a.firstMonth)),
        if (all && a.monthlyUpTo > 0)
          (t('Each month, up to'), _money(a.monthlyUpTo)),
        if (all && a.paid == null) (t('Paid back'), _money(a.paidBack)),
        (t('Left to pay back'), _money(a.left)),
      ];

  List<Widget> _formButton(Advance a, {bool waiting = false}) => [
        if (waiting)
          Row(
            children: [
              Icon(Icons.schedule_rounded,
                  size: 20.r, color: SanadColors.amber),
              SizedBox(width: 9.w),
              Expanded(
                child: Text(t('Finance will send you the money.'),
                    style: papersText(14, SanadColors.ink, height: 1.4)),
              ),
            ],
          ),
        if (a.hasForm)
          PlainButton(
            t('See my signed form'),
            icon: Icons.description_outlined,
            onPressed: () =>
                Navigator.of(context).push(AdvanceFormScreen.route(a.id)),
          ),
      ];

  Widget _step(int number, String title, String under, {bool done = false}) =>
      Padding(
        padding: EdgeInsets.symmetric(vertical: 8.h),
        child: Row(
          children: [
            Container(
              width: 36.r,
              height: 36.r,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: done ? SanadColors.green : null,
                border: done ? null : Border.all(color: SanadColors.fieldLine),
              ),
              child: done
                  ? Icon(Icons.check_rounded, size: 20.r, color: Colors.white)
                  : Text(localDigits('$number'),
                      style: papersText(14, SanadColors.muted,
                          weight: FontWeight.w600)),
            ),
            SizedBox(width: 13.w),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title,
                      style: papersText(15, SanadColors.ink,
                          weight: FontWeight.w600, height: 1.4)),
                  Text(under,
                      style: papersText(12.5, SanadColors.muted, height: 1.4)),
                ],
              ),
            ),
          ],
        ),
      );

  Widget _waiting(Advance a) => PapersPageFrame(
        title: t('Salary advance'),
        bottom: [
          PlainButton(
            t('Cancel my request'),
            onPressed: _busy ? null : () => unawaited(_cancel(a)),
          ),
        ],
        children: [
          BigQuestion(t('Sent. Please wait.'),
              under: t('We will send you a message.')),
          SanadCard(
            padding: EdgeInsets.symmetric(horizontal: 15.w, vertical: 10.h),
            child: Column(
              children: [
                _step(
                  1,
                  t('You asked for {amount}', {'amount': _money(a.amount)}),
                  t('{day}, signed',
                      {'day': paperDay(DateTime.tryParse(a.askedOn))}),
                  done: true,
                ),
                _step(2, t('HR or finance says yes or no'), t('Waiting')),
                _step(3, t('You get the money'), t('After they say yes')),
              ],
            ),
          ),
        ],
      );

  Widget _approved(Advance a) => PapersPageFrame(
        title: t('Salary advance'),
        pill: SanadPill(t('Approved'), tone: SanadTone.green),
        bottom: _formButton(a, waiting: true),
        children: [
          Text(
            a.isLess
                ? t('You asked for {amount}. You get',
                    {'amount': _money(a.amount)})
                : t('Approved'),
            style: papersText(14, SanadColors.muted, height: 1.4),
          ),
          _bigMoney(a.approvedAmount),
          SizedBox(height: 14.h),
          if (a.note.isNotEmpty) ...[_why(a.note), SizedBox(height: 14.h)],
          _facts(_payBack(a, all: !a.isLess)),
        ],
      );

  Widget _sent(Advance a) => PapersPageFrame(
        title: t('Salary advance'),
        pill: SanadPill(t('Money sent'), tone: SanadTone.green),
        bottom: _formButton(a),
        children: [
          Text(t('We sent you'),
              style: papersText(14, SanadColors.muted, height: 1.4)),
          _bigMoney(a.approvedAmount),
          SizedBox(height: 14.h),
          _facts([
            (t('How'), paidByName(a.paid!.method)),
            if (a.paid!.day.isNotEmpty || a.paid!.at != null)
              (
                t('When'),
                a.paid!.day.isNotEmpty
                    ? advanceDay(a.paid!.day, pattern: 'd MMM')
                    : moneyWhen(a.paid!.at),
              ),
            if (a.paid!.reference.isNotEmpty)
              (t('Reference'), ltrCode(a.paid!.reference)),
          ]),
          SizedBox(height: 14.h),
          _facts(_payBack(a)),
        ],
      );

  Widget _payingBack(Advance a) {
    final total = a.paidBack + a.left;
    return PapersPageFrame(
      title: t('Salary advance'),
      bottom: _formButton(a),
      children: [
        BigQuestion(t('You can’t ask for a new one yet'),
            under: t('You are still paying back the last one.')),
        SanadCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(t('Left to pay back'),
                        style: papersText(14, SanadColors.muted)),
                  ),
                  SizedBox(width: 10.w),
                  Text(_money(a.left),
                      style: papersText(20, SanadColors.ink,
                          weight: FontWeight.w700)),
                ],
              ),
              SizedBox(height: 10.h),
              ClipRRect(
                borderRadius: BorderRadius.circular(99),
                child: LinearProgressIndicator(
                  value: total > 0 ? (a.paidBack / total).toDouble() : 0,
                  minHeight: 9.h,
                  color: SanadColors.red,
                  backgroundColor: SanadColors.line,
                ),
              ),
              SizedBox(height: 9.h),
              Text(
                t('{paid} of {total} is paid back',
                    {'paid': _money(a.paidBack), 'total': _money(total)}),
                style: papersText(12.5, SanadColors.muted),
              ),
            ],
          ),
        ),
        SizedBox(height: 18.h),
        _speakTo(t('Is it urgent? Speak to HR or finance.')),
      ],
    );
  }

  Widget _refused(Advance a, bool canAsk) => PapersPageFrame(
        title: t('Salary advance'),
        pill: SanadPill(t('Not approved'), tone: SanadTone.danger),
        bottom: [
          if (canAsk)
            PlainButton(
              t('Ask again'),
              onPressed: () => setState(() => _page = _Page.amount),
            ),
        ],
        children: [
          BigQuestion(
            t('Not approved this time'),
            under: t('You asked for {amount} on {day}.', {
              'amount': _money(a.amount),
              'day': advanceDay(a.askedOn, pattern: 'd MMM'),
            }),
          ),
          if (a.note.isNotEmpty) ...[_why(a.note), SizedBox(height: 18.h)],
          _speakTo(t('Any questions? Speak to HR.')),
        ],
      );

  Widget _speakTo(String text) =>
      Text(text, style: papersText(14.5, SanadColors.ink, height: 1.45));

  Widget _notNow(SalaryAdvanceState state) {
    final (title, under, facts, tail) = switch (state.why) {
      'not_yet' => (
          t('You can ask from {day}',
              {'day': advanceDay(state.from, pattern: 'd MMMM')}),
          t('An advance is possible after three months, when probation is over.'),
          [
            if (state.started.isNotEmpty)
              (t('You started'), advanceDay(state.started)),
            if (state.threeMonthsOn.isNotEmpty)
              (t('Three months on'), advanceDay(state.threeMonthsOn)),
          ],
          t('Is it urgent? Speak to HR or finance.'),
        ),
      'no_pay' => (
          t('Not possible yet'),
          t('HR has to add your salary first.'),
          const <(String, String)>[],
          t('Please speak to HR.'),
        ),
      'no_file' || 'not_ready' => (
          t('Not possible yet'),
          t('HR has to finish your staff file first.'),
          const <(String, String)>[],
          t('Please speak to HR.'),
        ),
      _ => (
          t('Not possible yet'),
          t('You can’t ask for an advance now.'),
          const <(String, String)>[],
          t('Any questions? Speak to HR.'),
        ),
    };
    return PapersPageFrame(
      title: t('Salary advance'),
      children: [
        BigQuestion(title, under: under),
        if (facts.isNotEmpty) ...[_facts(facts), SizedBox(height: 18.h)],
        _speakTo(tail),
      ],
    );
  }
}
