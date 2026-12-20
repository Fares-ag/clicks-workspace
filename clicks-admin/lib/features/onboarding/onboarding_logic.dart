// Customer Onboarding: endpoints, labels and the pure rules of the pages
// (a port of clicks-interface/src/pages/Onboarding/onboardingShared.jsx and
// inviteMessage.js). No widgets here, so it can be tested on its own (money
// reads the country the app works in from StaffCountries).
library;

import 'package:intl/intl.dart';

import '../../core/auth/staff_countries.dart';
import '../../core/helper/qatar_date.dart';

/// Endpoints (store/onboardingApi.js).
class OnboardingApi {
  OnboardingApi._();

  static const list = '/onboarding';
  static const summary = '/onboarding/summary';
  static const lookup = '/onboarding/lookup';
  static const catalog = '/onboarding/catalog';
  static const models = '/onboarding/catalog/models';
  static const staff = '/onboarding/staff';
  static String detail(String id) => '/onboarding/$id';
  static String notes(String id) => '/onboarding/$id/notes';
  static String invite(String id) => '/onboarding/$id/invite';
  static String vehicles(String id) => '/onboarding/$id/vehicles';
  static String vehicle(String id, String vehicleId) =>
      '/onboarding/$id/vehicles/$vehicleId';
  static String inspection(String id) => '/onboarding/$id/inspection';
  static String inspectionWithdraw(String id) =>
      '/onboarding/$id/inspection/withdraw';
}

/// Where a badge sits on the colour scale.
enum OnbTone { neutral, info, good, warn, muted }

class OnbMeta {
  const OnbMeta(this.label, this.tone);
  final String label;
  final OnbTone tone;
}

const onboardingStatusMeta = <String, OnbMeta>{
  'account_created': OnbMeta('Account created', OnbTone.neutral),
  'invited': OnbMeta('Invited', OnbTone.info),
  'signed_in': OnbMeta('Signed in', OnbTone.good),
  'unreachable': OnbMeta('Unreachable', OnbTone.warn),
  'not_interested': OnbMeta('Not interested', OnbTone.muted),
};

/// Statuses a person may choose. "Signed in" is set by the app, never by hand.
const manualStatuses = [
  'account_created',
  'invited',
  'unreachable',
  'not_interested',
];

OnbMeta statusMeta(String? status) =>
    onboardingStatusMeta[status] ??
    OnbMeta((status ?? '').isEmpty ? '—' : status!, OnbTone.neutral);

/// Where the customer's free inspection stands.
const inspectionMetaMap = <String, OnbMeta>{
  'none': OnbMeta('Not offered', OnbTone.muted),
  'proposed': OnbMeta('Waiting for customer', OnbTone.info),
  'time_requested': OnbMeta('Asked for another time', OnbTone.warn),
  'confirmed': OnbMeta('Confirmed', OnbTone.good),
  'completed': OnbMeta('Done', OnbTone.neutral),
  'cancelled': OnbMeta('Cancelled', OnbTone.muted),
};

OnbMeta inspectionMeta(String? status) =>
    inspectionMetaMap[status] ?? inspectionMetaMap['none']!;

const noteKindLabel = {'note': 'Note', 'call': 'Call', 'system': 'Update'};

/// A filter card of the list: a status, "due", or a free-inspection state.
class OnbCard {
  const OnbCard(this.key, this.label, this.hint, {this.tone});
  final String key;
  final String label;
  final String hint;

  /// Colour when the count is above zero.
  final OnbTone? tone;
}

const statusCards = [
  OnbCard('all', 'All customers', 'Everyone added so far'),
  OnbCard(
    'due',
    'Follow-ups due',
    'To call today or overdue',
    tone: OnbTone.warn,
  ),
  OnbCard('account_created', 'Account created', 'Invite not sent yet'),
  OnbCard(
    'invited',
    'Invited',
    'Waiting for them to sign in',
    tone: OnbTone.info,
  ),
  OnbCard('signed_in', 'Signed in', 'Using the app', tone: OnbTone.good),
  OnbCard('unreachable', 'Unreachable', 'No answer so far'),
  OnbCard('not_interested', 'Not interested', 'Declined for now'),
];

const inspectionCards = [
  OnbCard(
    'time_requested',
    'Asked for another time',
    'Offer them a new time',
    tone: OnbTone.warn,
  ),
  OnbCard(
    'proposed',
    'Waiting for customer',
    'Offered, not confirmed yet',
    tone: OnbTone.info,
  ),
  OnbCard(
    'confirmed',
    'Confirmed',
    'Booked and with dispatch',
    tone: OnbTone.good,
  ),
  OnbCard('completed', 'Done', 'Free inspection used'),
];

const inspectionTabPrefix = 'inspection:';

/// The list's query for a tab, as listParams() on the website.
Map<String, dynamic> listQuery({
  required int page,
  required int limit,
  String search = '',
  String tab = 'all',
  bool mine = false,
}) {
  final q = <String, dynamic>{'page': page, 'limit': limit};
  if (search.isNotEmpty) q['search'] = search;
  if (tab == 'due') {
    q['due'] = '1';
  } else if (tab.startsWith(inspectionTabPrefix)) {
    q['inspection'] = tab.substring(inspectionTabPrefix.length);
  } else if (tab != 'all' && tab.isNotEmpty) {
    q['status'] = tab;
  }
  if (mine) q['mine'] = '1';
  return q;
}

/// The figures line above the cards.
String summaryLine(Map? summary) {
  if (summary == null) return 'Choose a card to list those customers.';
  final who = summary['scope'] == 'team' ? 'Added by the team' : 'Added by you';
  final added = asInt(summary['added']);
  final parts = [
    '$who: $added (${asInt(summary['added_week'])} in the last 7 days)',
  ];
  if (added > 0) {
    parts.add(
      'signed in to the app: ${asInt(summary['signed_in'])} '
      '(${_rate(summary['signed_in_rate'])}%)',
    );
  }
  return '${parts.join(' · ')}. Choose a card to list those customers.';
}

String _rate(dynamic v) {
  final n = num.tryParse('$v');
  if (n == null) return '0';
  return n == n.roundToDouble() ? n.toInt().toString() : n.toString();
}

String rateText(dynamic v) => v == null ? '—' : '${_rate(v)}%';

int asInt(dynamic v) => v is num ? v.toInt() : int.tryParse('$v') ?? 0;

String str(dynamic v) => v == null ? '' : v.toString().trim();

Map<String, dynamic> asMap(dynamic v) =>
    v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

List<Map<String, dynamic>> asMapList(dynamic v) =>
    v is List
        ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : <Map<String, dynamic>>[];

// --- Dates -----------------------------------------------------------------

/// "24 Nov 2026" (or with the time).
String formatDate(dynamic raw, {bool withTime = false}) {
  if (raw == null || str(raw).isEmpty) return '—';
  return withTime ? QatarDate.formatDateTime(raw) : QatarDate.formatDay(raw);
}

/// "Tue 24 Nov 2026, 10:00 AM": a booking time, always with its weekday.
String formatWhen(dynamic raw) {
  final dt = raw is DateTime ? raw.toLocal() : QatarDate.parse(raw);
  if (dt == null) return '—';
  return DateFormat('EEE d MMM y, h:mm a').format(dt);
}

/// True when a follow-up date is today or already past.
bool isDue(dynamic raw, {DateTime? now}) {
  final dt = raw is DateTime ? raw.toLocal() : QatarDate.parse(raw);
  if (dt == null) return false;
  final n = now ?? DateTime.now();
  final endOfDay = DateTime(n.year, n.month, n.day, 23, 59, 59, 999);
  return !dt.isAfter(endOfDay);
}

/// Money as the website shows it: "QAR 1,234" (cents only when there are
/// some), in the currency of the country the app works in.
String formatMoney(dynamic v) {
  final n = num.tryParse('$v') ?? 0;
  final whole = n == n.roundToDouble();
  return withCurrency(NumberFormat(whole ? '#,##0' : '#,##0.00').format(n));
}

// --- Names and cars ----------------------------------------------------------

/// "Ali Hassan Saleh" -> first "Ali", last "Hassan Saleh".
({String first, String last}) splitName(String full) {
  final parts =
      full.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return (first: '', last: '');
  if (parts.length == 1) return (first: parts[0], last: '');
  return (first: parts[0], last: parts.sublist(1).join(' '));
}

int _carSeq = 0;

/// One car being typed: make and model are catalogue ids.
class CarDraft {
  CarDraft({
    this.makeId = '',
    this.modelId = '',
    this.year = '',
    this.color = '',
    this.plate = '',
    this.modelHint = '',
  }) : key = ++_carSeq;

  /// Stable identity for the row's widget.
  final int key;
  String makeId;
  String modelId;
  String year;
  String color;
  String plate;

  /// A model name known from a past job; picked once the models load.
  String modelHint;

  /// A car row counts as filled once anything was typed into it.
  bool get isStarted =>
      makeId.isNotEmpty ||
      modelId.isNotEmpty ||
      year.trim().isNotEmpty ||
      color.trim().isNotEmpty ||
      plate.trim().isNotEmpty;

  /// What is missing, in words; '' when it is complete.
  String problem(int position) {
    if (makeId.isEmpty || modelId.isEmpty) {
      return 'Car $position: choose the make and the model';
    }
    if (year.trim().isEmpty) return 'Car $position: enter the year';
    if (plate.trim().isEmpty) return 'Car $position: enter the plate number';
    return '';
  }

  Map<String, dynamic> toPayload() => {
    'vehicle_make': makeId,
    'vehicle_model': modelId,
    'year': int.tryParse(year.trim()) ?? 0,
    'vehicle_color': color.trim(),
    'plate_number': plate.trim(),
  };
}

/// "Toyota Camry 2021 plate 123456" for a car seen on past jobs.
String knownCarText(Map v) => [
  str(v['make']),
  str(v['model']),
  str(v['year']),
  if (str(v['plate']).isNotEmpty) 'plate ${str(v['plate'])}',
].where((s) => s.isNotEmpty && s != 'null').join(' ');

String carLabel(Map? v) {
  if (v == null) return '';
  return [
    str(v['make']),
    str(v['model']),
    str(v['year']),
  ].where((s) => s.isNotEmpty && s != 'null').join(' ');
}

// --- Messages to the customer (inviteMessage.js) ------------------------------

const customerAppLink =
    'https://play.google.com/store/apps/details?id=com.roya.clicks_user';

const _arabicDigits = '٠١٢٣٤٥٦٧٨٩';

String arabicDigits(String text) => text.replaceAllMapped(
  RegExp(r'\d'),
  (m) => _arabicDigits[int.parse(m[0]!)],
);

/// "+97455512345" -> "5551 2345" for a Qatar number, otherwise unchanged.
String readablePhone(String? phone) {
  final digits = (phone ?? '').replaceAll(RegExp(r'\D'), '');
  if (digits.startsWith('974') && digits.length == 11) {
    return '${digits.substring(3, 7)} ${digits.substring(7)}';
  }
  return phone ?? '';
}

String inviteMessage({
  required String firstName,
  required String phone,
  String language = 'en',
}) {
  final number = readablePhone(phone);
  if (language == 'ar') {
    return [
      'مرحباً $firstName، معكم سند.',
      'حسابكم في تطبيق سند جاهز.',
      'حمّلوا التطبيق، اختاروا «تسجيل الدخول» وأدخلوا رقمكم ${arabicDigits(number)}. سيصلكم رمز تحقق برسالة نصية لإتمام الدخول.',
      customerAppLink,
    ].join('\n');
  }
  return [
    'Hello $firstName, this is Sanad RSA.',
    'Your Sanad account is ready.',
    'Download the app, tap Sign in and enter your number $number. You will get a code by text message to finish signing in.',
    customerAppLink,
  ].join('\n');
}

const _arWeekdays = [
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
  'الأحد',
];
const _arMonths = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

/// "Saturday 28 November at 12:40 PM", or in Arabic with Arabic digits.
String visitTime(dynamic raw, String language) {
  final dt = raw is DateTime ? raw.toLocal() : QatarDate.parse(raw);
  if (dt == null) return '';
  if (language == 'ar') {
    final day =
        '${_arWeekdays[dt.weekday - 1]}، ${arabicDigits('${dt.day}')} ${_arMonths[dt.month - 1]}';
    final h = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
    final time = arabicDigits('$h:${dt.minute.toString().padLeft(2, '0')}');
    return '$day الساعة $time ${dt.hour < 12 ? 'ص' : 'م'}';
  }
  return '${DateFormat('EEEE d MMMM').format(dt)} at ${DateFormat('h:mm a').format(dt)}';
}

/// A message to a customer who is already in the app: a reminder of a booked
/// free inspection, a nudge to confirm one that was offered, or just the
/// greeting for staff to finish.
String customerMessage({
  required String firstName,
  String language = 'en',
  Map? inspection,
}) {
  final status = str(inspection?['status']);
  final booking = asMap(inspection?['booking']);
  final when = visitTime(
    booking['scheduled_for'] ?? inspection?['proposed_for'],
    language,
  );
  final place = str(booking['address']);
  final pending = status == 'proposed' || status == 'time_requested';
  if (language == 'ar') {
    final lines = ['مرحباً $firstName، معكم سند.'];
    if (status == 'confirmed' && when.isNotEmpty) {
      lines.add(
        'نذكّركم بموعد الفحص المجاني لسيارتكم يوم $when${place.isNotEmpty ? ' في $place' : ''}.',
      );
      lines.add(
        'إذا احتجتم موعداً آخر يمكنكم تغييره من تطبيق سند أو الرد على هذه الرسالة.',
      );
    } else if (pending && when.isNotEmpty) {
      lines.add('عرضنا عليكم فحصاً مجانياً لسيارتكم يوم $when.');
      lines.add('يرجى تأكيده من تطبيق سند، أو الرد بالموعد المناسب لكم.');
    } else {
      lines.add('');
    }
    return lines.join('\n');
  }
  final lines = ['Hello $firstName, this is Sanad RSA.'];
  if (status == 'confirmed' && when.isNotEmpty) {
    lines.add(
      'A reminder of your free car inspection on $when${place.isNotEmpty ? ' in $place' : ''}.',
    );
    lines.add(
      'If you need another time, you can change it in the Sanad app or reply to this message.',
    );
  } else if (pending && when.isNotEmpty) {
    lines.add('We have offered you a free car inspection on $when.');
    lines.add(
      'Please confirm it in the Sanad app, or reply with a time that suits you.',
    );
  } else {
    lines.add('');
  }
  return lines.join('\n');
}

/// The note saved when a message is sent to a signed-in customer.
String messageNote({required bool whatsapp, required String message}) {
  final lines = message.trim().split('\n');
  final said = lines.length > 1 ? lines.sublist(1).join(' ').trim() : '';
  final what = whatsapp ? 'Opened WhatsApp' : 'Copied a message';
  if (said.isEmpty) return '$what to the customer.';
  final cut = said.length > 280 ? said.substring(0, 280) : said;
  return '$what to the customer: “$cut”';
}

// --- Free inspection lines (FreeInspectionCard.jsx) --------------------------

/// How the last offer ended: withdrawn by staff, or its booking was cancelled.
String cancelledLine(Map inspection) {
  final at = inspection['cancelled_at'];
  final on = at != null ? ' on ${formatDate(at, withTime: true)}' : '';
  final events = asMapList(inspection['events']);
  if (events.isNotEmpty && events.first['kind'] == 'booking_cancelled') {
    return 'The booking was cancelled$on.';
  }
  final reason = str(inspection['cancel_reason']);
  return reason.isNotEmpty && reason != 'Withdrawn by staff'
      ? 'The offer was withdrawn$on: $reason.'
      : 'The offer was withdrawn$on.';
}

String progressLine(Map? booking) {
  if (booking == null || booking.isEmpty) return '';
  if (booking['stage'] == 'job_created') {
    final ref = str(booking['job_reference']);
    return ref.isNotEmpty
        ? 'Dispatch has created the job ($ref).'
        : 'Dispatch has created the job.';
  }
  if (booking['stage'] == 'done') return 'The visit is done.';
  return 'It is with dispatch as a lead, waiting to be made into a job.';
}
