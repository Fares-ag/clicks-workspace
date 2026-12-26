import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/job_papers/data/papers_api.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_parts.dart';

String _text(Object? v) => (v ?? '').toString().trim();
num _num(Object? v) => v is num ? v : num.tryParse('${v ?? ''}') ?? 0;
DateTime? _date(Object? v) => DateTime.tryParse(_text(v));
Map<String, dynamic> _map(Object? v) =>
    v is Map ? v.map((k, value) => MapEntry('$k', value)) : const {};
List<Object?> _list(Object? v) => v is List ? v : const [];

/// Where an advance stands, as its page shows it.
enum AdvancePhase { waiting, refused, approved, sent, payingBack, over }

/// The money finance sent.
class AdvancePayment {
  const AdvancePayment({this.at, this.day = '', this.method = '', this.reference = ''});

  final DateTime? at;

  /// "2026-12-27".
  final String day;

  /// `fawran`, `bank_transfer` or `cash`.
  final String method;
  final String reference;

  static AdvancePayment? tryParse(Object? raw) {
    if (raw is! Map) return null;
    return AdvancePayment(
      at: _date(raw['at']),
      day: _text(raw['day']),
      method: _text(raw['method']),
      reference: _text(raw['reference']),
    );
  }
}

/// One salary advance.
class Advance {
  const Advance({
    required this.id,
    required this.status,
    required this.amount,
    this.approvedAmount = 0,
    this.askedOn = '',
    this.decidedAt,
    this.note = '',
    this.firstMonth = '',
    this.monthlyUpTo = 0,
    this.paidBack = 0,
    this.left = 0,
    this.paid,
    this.hasForm = false,
  });

  final String id;
  final String status;
  final num amount;
  final num approvedAmount;
  final String askedOn;
  final DateTime? decidedAt;

  /// What HR or finance wrote.
  final String note;

  /// "2027-01".
  final String firstMonth;
  final num monthlyUpTo;
  final num paidBack;
  final num left;
  final AdvancePayment? paid;
  final bool hasForm;

  AdvancePhase get phase => switch (status) {
        'requested' => AdvancePhase.waiting,
        'refused' => AdvancePhase.refused,
        'approved' when left <= 0 => AdvancePhase.over,
        'approved' when paidBack > 0 => AdvancePhase.payingBack,
        'approved' when paid != null => AdvancePhase.sent,
        'approved' => AdvancePhase.approved,
        _ => AdvancePhase.over,
      };

  bool get isLess => approvedAmount > 0 && approvedAmount < amount;

  static Advance? tryParse(Object? raw) {
    final m = _map(raw);
    final id = _text(m['id']);
    if (id.isEmpty) return null;
    return Advance(
      id: id,
      status: _text(m['status']),
      amount: _num(m['amount']),
      approvedAmount: _num(m['approved_amount']),
      askedOn: _text(m['asked_on']).isEmpty
          ? _text(m['asked_at'])
          : _text(m['asked_on']),
      decidedAt: _date(m['decided_at']),
      note: _text(m['note']),
      firstMonth: _text(m['first_month']),
      monthlyUpTo: _num(m['monthly_up_to']),
      paidBack: _num(m['paid_back']),
      left: _num(m['left']),
      paid: AdvancePayment.tryParse(m['paid']),
      hasForm: m['has_form'] == true,
    );
  }
}

/// One line of the form's terms, in both languages.
class AdvanceTerm {
  const AdvanceTerm(this.en, this.text, this.ar, this.textAr);

  final String en;
  final String text;
  final String ar;
  final String textAr;

  static List<AdvanceTerm> list(Object? raw) => [
        for (final item in _list(raw).map(_map))
          AdvanceTerm(_text(item['en']), _text(item['text']),
              _text(item['ar']), _text(item['textAr'])),
      ];
}

/// Everything the Salary advance card and its pages show.
class SalaryAdvanceState {
  const SalaryAdvanceState({
    this.enabled = false,
    this.canAsk = false,
    this.why = '',
    this.from = '',
    this.started = '',
    this.threeMonthsOn = '',
    this.max = 0,
    this.currency = '',
    this.current,
    this.owing,
    this.terms = const [],
    this.acknowledgement = '',
    this.acknowledgementAr = '',
  });

  final bool enabled;
  final bool canAsk;

  /// `no_file`, `not_ready`, `no_pay`, `not_yet`, `waiting`, `paying_back`.
  final String why;
  final String from;
  final String started;
  final String threeMonthsOn;
  final num max;
  final String currency;

  /// The newest one.
  final Advance? current;

  /// The one still being paid back, when there is one.
  final Advance? owing;
  final List<AdvanceTerm> terms;
  final String acknowledgement;
  final String acknowledgementAr;

  /// The one the page is about; null when there is nothing to show but the
  /// way to ask.
  Advance? get shown {
    final now = current;
    if (now != null && now.phase != AdvancePhase.over) return now;
    return owing;
  }

  static SalaryAdvanceState? tryParse(Object? raw) {
    if (raw is! Map || raw['enabled'] is! bool) return null;
    final m = _map(raw);
    final all = [
      Advance.tryParse(m['current']),
      for (final e in _list(m['earlier'])) Advance.tryParse(e),
    ].whereType<Advance>();
    final wording = _map(m['wording']);
    return SalaryAdvanceState(
      enabled: m['enabled'] == true,
      canAsk: m['can_ask'] == true,
      why: _text(m['why']),
      from: _text(m['from']),
      started: _text(m['started']),
      threeMonthsOn: _text(m['three_months_on']),
      max: _num(m['max']),
      currency: _text(m['currency']),
      current: Advance.tryParse(m['current']),
      owing: all
          .where((a) => a.status == 'approved' && a.left > 0)
          .firstOrNull,
      terms: AdvanceTerm.list(wording['terms']),
      acknowledgement: _text(wording['acknowledgement']),
      acknowledgementAr: _text(wording['acknowledgementAr']),
    );
  }
}

/// The form as it was signed, with the answer.
class SignedAdvanceForm {
  const SignedAdvanceForm(this.refNo, this.data);

  final String refNo;
  final Map<String, dynamic> data;

  String at(String group, String field) => _text(_map(data[group])[field]);
  num numberAt(String group, String field) => _num(_map(data[group])[field]);
  bool has(String group) => _map(data[group]).isNotEmpty;
  String get currency => _text(data['currency']);
  List<String> get addressLines => [
        for (final line in _list(_map(data['company'])['address_lines']))
          if (_text(line).isNotEmpty) _text(line),
      ];
  List<AdvanceTerm> get terms =>
      AdvanceTerm.list(_map(data['wording'])['terms']);

  static SignedAdvanceForm? tryParse(Object? raw) {
    final form = _map(_map(raw)['form']);
    final data = _map(form['data']);
    return data.isEmpty ? null : SignedAdvanceForm(_text(form['ref_no']), data);
  }
}

/// The salary advance calls of the technician API.
class SalaryAdvanceApi {
  SalaryAdvanceApi._();

  static String? _words(String code, Map<dynamic, dynamic> data) =>
      switch (code) {
        'OFF' => t('Salary advances are not in the app now. Speak to HR.'),
        'BAD_AMOUNT' => t('Enter how much you need.'),
        'TOO_MUCH' => t('You can ask for up to {amount}.', {
            'amount': moneyAmount(_num(data['max']), _text(data['currency'])),
          }),
        'SIGN_FIRST' => t('Sign first.'),
        'SIGNATURE_TOO_LARGE' => t('Clear the signature and sign again.'),
        'DECIDED' => t('This request already has an answer.'),
        'NOT_FOUND' => t('The form is not here yet.'),
        'NO_FILE' ||
        'NOT_READY' ||
        'NO_PAY' ||
        'NOT_YET' ||
        'WAITING' ||
        'PAYING_BACK' =>
          t('You can’t ask for an advance now.'),
        _ => null,
      };

  static Future<PapersAnswer<SalaryAdvanceState>> load() => PapersApi.call(
        () => DioHelper.getData(url: EndPoints.salaryAdvance),
        SalaryAdvanceState.tryParse,
        words: _words,
      );

  static Future<PapersAnswer<SalaryAdvanceState>> ask(
          num amount, String signature) =>
      PapersApi.call(
        () => DioHelper.postData(
          url: EndPoints.salaryAdvance,
          data: {'amount': amount, 'signature': signature},
        ),
        SalaryAdvanceState.tryParse,
        words: _words,
      );

  static Future<PapersAnswer<SalaryAdvanceState>> cancel(String id) =>
      PapersApi.call(
        () => DioHelper.postData(
            url: EndPoints.cancelSalaryAdvance(id), data: const {}),
        SalaryAdvanceState.tryParse,
        words: _words,
      );

  static Future<PapersAnswer<SignedAdvanceForm>> form(String id) =>
      PapersApi.call(
        () => DioHelper.getData(url: EndPoints.salaryAdvanceForm(id)),
        SignedAdvanceForm.tryParse,
        words: _words,
      );
}
