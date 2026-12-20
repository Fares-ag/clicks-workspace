import 'package:flutter/widgets.dart';
import 'package:intl/intl.dart';

import 'api.dart';
import 'json.dart';

/// Every word the app shows, in English and Arabic, and the way it writes
/// numbers, money and dates in each. Arabic uses Arabic digits for amounts,
/// counts, dates and times; job, batch and request numbers stay as typed
/// (owner, 10 Dec 2026), so they match the bank and the paper book.
class Words {
  const Words(this.ar);
  final bool ar;

  static Words of(BuildContext context) => Words(Localizations.maybeLocaleOf(context)?.languageCode == 'ar');

  String tr(String en, String arabic) => ar ? arabic : en;

  // ---------------------------------------------------------------- numbers

  static const _latin = '0123456789';
  static const _arabic = '٠١٢٣٤٥٦٧٨٩';

  /// Latin digits to Arabic digits (Arabic only); with [separators] the
  /// thousands comma and decimal point become their Arabic forms too.
  String digits(String s, {bool separators = false}) {
    if (!ar) return s;
    final out = StringBuffer();
    for (final ch in s.split('')) {
      final i = _latin.indexOf(ch);
      if (i >= 0) {
        out.write(_arabic[i]);
      } else if (separators && ch == ',') {
        out.write('٬');
      } else if (separators && ch == '.') {
        out.write('٫');
      } else {
        out.write(ch);
      }
    }
    return out.toString();
  }

  /// An ID typed by a person (MR-1042, SAN-4821, B-1210): kept as typed, and
  /// set apart so Arabic text around it does not reorder it.
  String id(String s) => ar && s.isNotEmpty ? '\u2068$s\u2069' : s;

  static final _whole = NumberFormat('#,##0', 'en');
  static final _cents = NumberFormat('#,##0.00', 'en');

  /// A count: "1,240" / "١٬٢٤٠".
  String n(Object? v) => digits(_whole.format((v.number ?? 0).round()), separators: true);

  String amount(Object? v) {
    final x = v.number ?? 0;
    final text = (x - x.roundToDouble()).abs() < 0.005 ? _whole.format(x.round()) : _cents.format(x);
    return digits(text, separators: true);
  }

  static const _arabicCurrency = {
    'QAR': 'ر.ق',
    'SAR': 'ر.س',
    'AED': 'د.إ',
    'KWD': 'د.ك',
    'BHD': 'د.ب',
    'OMR': 'ر.ع',
    'EGP': 'ج.م',
    'JOD': 'د.أ',
  };

  String currency(String? code) {
    final c = (code == null || code.isEmpty) ? 'QAR' : code.toUpperCase();
    return ar ? (_arabicCurrency[c] ?? c) : c;
  }

  /// "QAR 1,240" / "١٬٢٤٠ ر.ق".
  String money(Object? v, String? code) => ar ? '${amount(v)} ${currency(code)}' : '${currency(code)} ${amount(v)}';

  // ---------------------------------------------------------------- dates

  String get _locale => ar ? 'ar' : 'en';

  static DateTime? when(Object? v) {
    if (v == null) return null;
    if (v is DateTime) return v.toLocal();
    return DateTime.tryParse('$v')?.toLocal();
  }

  /// "Thursday 10 December" / "الخميس ١٠ ديسمبر".
  String dayLong(DateTime t) => digits(DateFormat('EEEE d MMMM', _locale).format(t));

  /// "7 Dec" / "٧ ديسمبر".
  String day(Object? v) {
    final t = when(v);
    if (t == null) return '';
    return digits(DateFormat(ar ? 'd MMMM' : 'd MMM', _locale).format(t));
  }

  /// A calendar day the server keeps as YYYY-MM-DD.
  String isoDay(String? v) {
    if (v == null || v.length < 10) return '';
    final t = DateTime.tryParse(v.substring(0, 10));
    return t == null ? v : digits(DateFormat(ar ? 'd MMMM' : 'd MMM', _locale).format(t));
  }

  /// "10:42" / "١٠:٤٢".
  String clock(Object? v) {
    final t = when(v);
    return t == null ? '' : digits(DateFormat('HH:mm').format(t));
  }

  /// "December" / "ديسمبر" for "2026-12".
  String month(String? yyyyMm) {
    final t = DateTime.tryParse('${yyyyMm ?? ''}-01');
    return t == null ? '' : DateFormat('MMMM', _locale).format(t);
  }

  bool _sameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;

  /// "just now", "12 min ago", "3 h ago", "yesterday", "7 Dec".
  String ago(Object? v, {DateTime? now}) {
    final t = when(v);
    if (t == null) return '';
    final at = now ?? DateTime.now();
    final s = at.difference(t);
    if (s.inMinutes < 1) return tr('just now', 'الآن');
    if (s.inMinutes < 60) return ar ? 'منذ ${n(s.inMinutes)}\u00A0د' : '${s.inMinutes}\u00A0min ago';
    if (s.inHours < 24 && _sameDay(at, t)) return ar ? 'منذ ${n(s.inHours)}\u00A0س' : '${s.inHours}\u00A0h ago';
    if (_sameDay(at.subtract(const Duration(days: 1)), t)) return tr('yesterday', 'أمس');
    if (s.inHours < 24) return ar ? 'منذ ${n(s.inHours)}\u00A0س' : '${s.inHours}\u00A0h ago';
    return day(t);
  }

  /// How long something has waited: "42 min", "3 h", "2 days". Arabic
  /// counts as read after "منذ": ساعة، ساعتين، ٣ ساعات، ١١ ساعة.
  String waited(Object? v, {DateTime? now}) {
    final t = when(v);
    if (t == null) return '';
    final s = (now ?? DateTime.now()).difference(t);
    if (s.inMinutes < 60) {
      final m = s.inMinutes < 1 ? 1 : s.inMinutes;
      return ar ? _arCount(m, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة') : '$m\u00A0min';
    }
    if (s.inHours < 48) return ar ? _arCount(s.inHours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة') : '${s.inHours}\u00A0h';
    return ar ? _arCount(s.inDays, 'يوم', 'يومين', 'أيام', 'يومًا') : '${s.inDays}\u00A0days';
  }

  /// An Arabic count with its noun: 1 and 2 are the noun alone, 3 to 10 take
  /// the plural, 11 and up the singular.
  String _arCount(int c, String one, String two, String few, String many) {
    if (c == 1) return one;
    if (c == 2) return two;
    final last = c % 100;
    return '${n(c)}\u00A0${last >= 3 && last <= 10 ? few : many}';
  }

  // ---------------------------------------------------------------- errors

  /// The server's refusal in the person's language: known codes and a
  /// missing connection are written here, anything else is the server's own
  /// message.
  String error(Object e) {
    if (e is! ApiError) return tr('Something went wrong. Try again.', 'حدث خطأ. حاول مرة أخرى.');
    if (e.offline) {
      return e.timedOut
          ? tr('The server took too long to answer. Try again.', 'تأخر الخادم في الرد. حاول مرة أخرى.')
          : tr('No connection. Check the phone is online.', 'لا يوجد اتصال. تأكد أن الهاتف متصل بالإنترنت.');
    }
    final known = switch (e.code) {
      'NOT_WAITING' => tr('Someone already answered this request.', 'تم الرد على هذا الطلب من قبل.'),
      'NOT_OPEN' => tr('This request was already sent, refused or cancelled.', 'هذا الطلب أُرسل أو رُفض أو أُلغي من قبل.'),
      'NOT_APPROVED' => tr('Only an approved request can be marked as sent.', 'لا يمكن تسجيل الإرسال إلا لطلب معتمد.'),
      'NOT_FOUND' || 'REFUND_NOT_FOUND' => tr('That was not found. It may have been removed.', 'لم يُعثر عليه، ربما حُذف.'),
      'BATCH_REQUIRED' => tr('Type the batch number.', 'اكتب رقم الدفعة.'),
      'BATCH_TOO_LONG' => tr('Keep the batch number to 40 characters or fewer.', 'رقم الدفعة يجب ألا يزيد عن ٤٠ حرفًا.'),
      'INVALID_AMOUNT' => tr('Type an amount above 0.', 'اكتب مبلغًا أكبر من صفر.'),
      'REASON_REQUIRED' => tr('Write the reason for the technician.', 'اكتب سبب الرفض للفني.'),
      'INVALID_DATE' => tr('Choose the day it was sent (not in the future).', 'اختر يوم الإرسال (ليس في المستقبل).'),
      'INVALID_METHOD' => tr('Choose how the money was sent.', 'اختر طريقة إرسال المبلغ.'),
      'PACKAGE_SALE_NOT_WAITING' => tr('This sale is not waiting for finance any more.', 'هذا البيع لم يعد بانتظار المالية.'),
      'REFUND_APPROVER_ROLE' => tr('Only a finance admin can decide refunds.', 'البت في الاسترداد لمسؤول المالية فقط.'),
      'REFUND_SAME_APPROVER' => tr(
        'You asked for this refund, so another finance admin decides it.',
        'أنت من طلب هذا الاسترداد، لذا يقرره مسؤول مالية آخر.',
      ),
      'REFUND_REFERENCE_REQUIRED' => tr('Type the reference of the cash or bank refund.', 'اكتب مرجع الاسترداد النقدي أو البنكي.'),
      'REFUND_NOT_PENDING' => tr('This refund was already decided.', 'تم البت في هذا الاسترداد من قبل.'),
      'SESSION_ENDED' => tr('Your password was changed. Sign in again.', 'تم تغيير كلمة المرور. سجّل الدخول من جديد.'),
      'COUNTRY_NOT_ALLOWED' => tr('You no longer work in that country. Choose another.', 'لم تعد تعمل في هذه الدولة. اختر دولة أخرى.'),
      _ => null,
    };
    if (known != null) return known;
    if (e.status == 429) return tr('Too many tries. Wait a minute and try again.', 'محاولات كثيرة. انتظر دقيقة ثم حاول مرة أخرى.');
    return ar ? 'تعذر ذلك: ${e.message}' : e.message;
  }

  // ---------------------------------------------------------------- common

  String get appName => tr('Sanad Finance', 'سند المالية');
  String get retry => tr('Try again', 'حاول مرة أخرى');
  String get cancel => tr('Cancel', 'إلغاء');
  String get copied => tr('Copied', 'تم النسخ');
  String get showMore => tr('Show more', 'عرض المزيد');
  String updated(Object? at) => tr('Updated ${clock(at)}', 'آخر تحديث ${clock(at)}');
  String get english => 'English';
  String get arabic => 'العربية';
  String get on => tr('On', 'مفعّل');
  String get off => tr('Off', 'متوقف');

  // ---------------------------------------------------------------- sign in and lock

  String get brand => tr('SANAD RSA', 'سند');
  String get signInTitle => tr('Finance', 'المالية');
  String get signInLede => tr(
    'Sign in with the email or phone and the password you use on the finance website.',
    'سجّل الدخول بالبريد الإلكتروني أو رقم الهاتف وكلمة المرور التي تستخدمها في موقع المالية.',
  );
  String get loginLabel => tr('Email or phone', 'البريد الإلكتروني أو الهاتف');
  // The number is set apart so the Arabic word before it does not swap its halves.
  String get loginHint => tr('name@company.com or 5512 3456', 'name@company.com أو \u20665512 3456\u2069');
  String get password => tr('Password', 'كلمة المرور');
  String get showPassword => tr('Show password', 'إظهار كلمة المرور');
  String get hidePassword => tr('Hide password', 'إخفاء كلمة المرور');
  String get signIn => tr('Sign in', 'تسجيل الدخول');
  String get signInNote => tr(
    'Next time the app opens with your 4-digit PIN or fingerprint. It locks itself after 5 minutes away.',
    'في المرة القادمة يفتح التطبيق برمز من ٤ أرقام أو ببصمتك، ويُقفل نفسه بعد ٥ دقائق من عدم الاستخدام.',
  );
  String get typeLogin => tr('Type your email or phone and your password.', 'اكتب بريدك الإلكتروني أو هاتفك وكلمة المرور.');
  String get badLogin => tr('That email, phone or password is not right.', 'البريد الإلكتروني أو الهاتف أو كلمة المرور غير صحيحة.');
  String get forgot => tr('Forgot your password? Head office can reset it.', 'نسيت كلمة المرور؟ يمكن للمكتب الرئيسي إعادة تعيينها.');

  String get choosePin => tr('Choose a 4-digit PIN', 'اختر رمزًا من ٤ أرقام');
  String get againPin => tr('Type it once more', 'اكتبه مرة أخرى');
  String get pinText => tr(
    'The app locks after 5 minutes away. The PIN, or your fingerprint, opens it again.',
    'يُقفل التطبيق بعد ٥ دقائق من عدم الاستخدام، ويفتحه الرمز أو بصمتك.',
  );
  String get pinMismatch => tr('The two PINs were not the same. Choose one again.', 'الرمزان غير متطابقين. اختر رمزًا من جديد.');
  String get keepOldPin => tr('Keep the old PIN', 'إبقاء الرمز القديم');
  String get newPinSaved => tr('New PIN saved.', 'تم حفظ الرمز الجديد.');
  String get locked => tr('Sanad Finance is locked', 'سند المالية مقفل');
  String signedInAs(String name) => tr('Signed in as $name.', 'مسجّل الدخول باسم $name.');
  String wrongPin(int left) => ar
      ? 'الرمز غير صحيح. ${left == 1 ? 'بقيت محاولة واحدة' : 'بقيت ${n(left)} محاولات'} قبل تسجيل الخروج من هذا الهاتف.'
      : 'That PIN is not right. $left ${left == 1 ? 'try' : 'tries'} left before this phone is signed out.';
  String get signOutPhone => tr('Sign out of this phone', 'تسجيل الخروج من هذا الهاتف');
  String get bioReason => tr('Open Sanad Finance', 'افتح سند المالية');
  String get fingerprint => tr('Unlock with fingerprint or face', 'الفتح بالبصمة أو الوجه');
  String get deleteKey => tr('Delete', 'حذف');
  String pinProgress(int typed, int of) => tr('PIN, $typed of $of digits', 'الرمز، ${n(typed)} من ${n(of)} أرقام');

  // ---------------------------------------------------------------- tabs

  String get home => tr('Home', 'الرئيسية');
  String get requests => tr('Requests', 'الطلبات');
  String get more => tr('More', 'المزيد');

  // ---------------------------------------------------------------- home

  String get todayTitle => tr('Finance today', 'المالية اليوم');
  String get moneyRequests => tr('Money requests', 'طلبات المبالغ');
  String welcome(String name) => name.isEmpty ? tr('Welcome', 'مرحبًا') : tr('Welcome $name,', 'مرحبًا $name،');
  String get waitingLabel => tr('Waiting for your approval', 'بانتظار موافقتك');
  String askedCaption(int c, String oldest) => tr('${requestCount(c)} · oldest $oldest', '${requestCount(c)} · الأقدم منذ $oldest');
  String get toSend => tr('Approved, to send', 'معتمدة للإرسال');
  String get withTechs => tr('With technicians', 'مع الفنيين');
  String percent(int p) => tr('$p%', '${n(p)}٪');
  String get whereMoneyIs => tr('Where the money is this month', 'أين المبالغ هذا الشهر');
  String get stepAsked => tr('Asked', 'الطلب');
  String get stepApproved => tr('Approved', 'الموافقة');
  String get stepSent => tr('Sent', 'الإرسال');
  String get stepSettled => tr('Settled', 'التسوية');
  String waitingCaption(String money, String oldest) =>
      tr('$money waiting · oldest $oldest', '$money بانتظار الرد · الأقدم منذ $oldest');
  String get nothingWaiting => tr('Nothing waiting for you', 'لا شيء بانتظارك');
  String get needsYou => tr('Needs you', 'بانتظارك');
  String salesToConfirm(int c) => ar
      ? (c == 1 ? 'بيع باقة بانتظار التأكيد' : '${n(c)} مبيعات باقات بانتظار التأكيد')
      : (c == 1 ? '1 package sale to confirm' : '$c package sales to confirm');
  String get salesToConfirmSub => tr('Fawran · check the money arrived', 'فورا · تأكد من وصول المبلغ');
  String refundsToApprove(int c) => ar
      ? (c == 1 ? 'استرداد بانتظار الموافقة' : '${n(c)} استردادات بانتظار الموافقة')
      : (c == 1 ? '1 refund to approve' : '$c refunds to approve');
  String get nothingElse => tr('Nothing else needs you', 'لا شيء آخر بانتظارك');
  String get jobsAuditedToday => tr('Jobs audited today', 'المهام المدققة اليوم');
  String auditedOf(int a, int b) => tr('$a of $b', '${n(a)} من ${n(b)}');
  String needAttention(int c) => ar ? '${n(c)} تحتاج إلى مراجعة' : '$c need${c == 1 ? 's' : ''} attention';
  String get noneNeedAttention => tr('None need attention', 'لا شيء يحتاج إلى مراجعة');
  String get noJobsToday => tr('No jobs completed yet today', 'لم تكتمل أي مهام اليوم بعد');

  // ---------------------------------------------------------------- requests

  String tabAsked(int c) => tr('Asked ${n(c)}', 'بانتظار الرد ${n(c)}');
  String tabApproved(int c) => tr('Approved ${n(c)}', 'معتمدة ${n(c)}');
  String get tabSent => tr('Sent', 'أُرسلت');
  String get tabRefused => tr('Refused', 'مرفوضة');
  String sentIn(String monthName) => tr('Sent in $monthName', 'أُرسل في $monthName');
  String requestCount(int c) => ar ? (c == 1 ? 'طلب واحد' : '${n(c)} طلبات') : (c == 1 ? '1 request' : '$c requests');
  String withTechnicians(int c) => tr('${n(c)} still with technicians', '${n(c)} ما زالت مع الفنيين');
  String settledThisMonth(int c) => tr('${n(c)} settled this month', '${n(c)} تمت تسويتها هذا الشهر');
  String get emptyAsked => tr('No requests waiting', 'لا توجد طلبات بانتظار الرد');
  String get emptyAskedText => tr(
    'New requests from technicians show here, and as an alert on this phone.',
    'تظهر هنا طلبات الفنيين الجديدة، وتصلك كتنبيه على هذا الهاتف.',
  );
  String get emptyApproved => tr('Nothing approved to send', 'لا توجد طلبات معتمدة للإرسال');
  String get emptySent => tr('Nothing sent yet', 'لم يُرسل شيء بعد');
  String get emptyRefused => tr('Nothing refused', 'لا توجد طلبات مرفوضة');

  String status(String s) => switch (s) {
    'waiting' => tr('asked', 'مطلوب'),
    'approved' => tr('approved', 'معتمد'),
    'sent' => tr('sent', 'أُرسل'),
    'settled' => tr('settled', 'تمت التسوية'),
    'refused' => tr('refused', 'مرفوض'),
    'cancelled' => tr('cancelled', 'ملغى'),
    _ => s,
  };

  String purpose(String p, String fallback) => switch (p) {
    'job_part' => tr('Parts', 'قطع غيار'),
    'battery_stock' => tr('Battery refill', 'تعبئة بطاريات'),
    _ => fallback,
  };

  String method(String m) => switch (m) {
    'fawran' => tr('Fawran', 'فورا'),
    'bank_transfer' => tr('Bank transfer', 'تحويل بنكي'),
    'cash' => tr('Cash', 'نقدًا'),
    'card' => tr('Card', 'بطاقة'),
    _ => m,
  };

  String batch(String b) => tr('batch ${id(b)}', 'الدفعة ${id(b)}');

  // ---------------------------------------------------------------- one request

  String get now => tr('now', 'الآن');
  String get fromTechnician => tr('From the technician', 'من الفني');
  String get jobId => tr('Job ID', 'رقم المهمة');
  String get noJobId => tr('No Job ID given', 'لم يُذكر رقم المهمة');
  String get vendor => tr('Vendor', 'المورد');
  String get sendTo => tr('Send to', 'أرسل إلى');
  String get copyTransfer => tr('Copy the transfer details', 'نسخ بيانات التحويل');
  String get noTransferDetails => tr(
    'No transfer details saved for this vendor. Add them on the finance website.',
    'لا توجد بيانات تحويل محفوظة لهذا المورد. أضفها في موقع المالية.',
  );
  String get seePhoto => tr('See the photo', 'عرض الصورة');
  String get photoTitle => tr('Photo from the technician', 'صورة من الفني');
  String get amountToApprove => tr('Amount to approve', 'المبلغ المعتمد');
  String askedFor(String money) => tr('asked for $money', 'المطلوب $money');
  String get batchNumber => tr('Batch number', 'رقم الدفعة');
  String get batchHint => tr('The payment batch it goes in', 'دفعة الدفع التي يُضاف إليها');
  String get noteOptional => tr('Note (optional)', 'ملاحظة (اختياري)');
  String get noteHint => tr('For the technician', 'للفني');
  String get refuse => tr('Refuse', 'رفض');
  String approveAmount(String money) => tr('Approve $money', 'اعتماد $money');
  String get refuseTitle => tr('Refuse this request?', 'رفض هذا الطلب؟');
  String get reason => tr('Reason', 'السبب');
  String get refuseHint => tr('The technician sees this', 'يظهر هذا للفني');
  String get refuseButton => tr('Refuse request', 'رفض الطلب');
  String get refuseInstead => tr('Refuse this request', 'رفض هذا الطلب');
  String get sentHow => tr('Method', 'طريقة الإرسال');
  String get reasonTooShort => tr('Write a few words.', 'اكتب بضع كلمات.');
  String get refusedToast => tr('Refused. The technician has been told.', 'تم الرفض وأُبلغ الفني.');
  String get approvedToast => tr('Approved. The technician has been told.', 'تم الاعتماد وأُبلغ الفني.');
  String get howSent => tr('How was it sent?', 'كيف أُرسل المبلغ؟');
  String get amountSent => tr('Amount sent', 'المبلغ المرسل');
  String get daySent => tr('Day sent', 'يوم الإرسال');
  String todayIs(String d) => tr('Today, $d', 'اليوم، $d');
  String get referenceOptional => tr('Reference (optional)', 'المرجع (اختياري)');
  String get referenceHint => tr('Transfer reference', 'مرجع التحويل');
  String markSent(String money) => tr('Mark $money as sent', 'تسجيل إرسال $money');
  String sentFootnote(String name) => tr(
    "It goes on $name's open settlement, and $name gets a message that the money is on its way.",
    'يُضاف إلى تسوية $name المفتوحة، ويصله إشعار بأن المبلغ في الطريق.',
  );
  String sentToast(Object? settlementNumber) => settlementNumber == null
      ? tr('Marked as sent.', 'تم تسجيل الإرسال.')
      : tr('Marked as sent. It is on settlement #$settlementNumber.', 'تم تسجيل الإرسال وأُضيف إلى التسوية رقم ${n(settlementNumber)}.');
  String approvedBy(String name) => tr('Approved by $name', 'الاعتماد: $name');
  String sentBy(String name) => tr('Sent by $name', 'الإرسال: $name');
  String refusedBy(String name) => tr('Refused by $name', 'الرفض: $name');
  String settlement(Object? number, bool closed) => ar
      ? 'التسوية رقم ${n(number)} · ${closed ? 'مغلقة' : 'مفتوحة'}'
      : 'Settlement #$number · ${closed ? 'closed' : 'open'}';
  String get notOnSettlement => tr('Not on a settlement yet', 'لم يُضف إلى تسوية بعد');
  String get cancelledByTechnician => tr('The technician cancelled this request.', 'ألغى الفني هذا الطلب.');
  String get amountMissing => tr('Type the amount.', 'اكتب المبلغ.');
  String get batchMissing => tr('Type the batch number.', 'اكتب رقم الدفعة.');

  // ---------------------------------------------------------------- package sales

  String get packageSales => tr('Package sales', 'مبيعات الباقات');
  String get fawranToConfirm => tr('Fawran to confirm', 'فورا بانتظار التأكيد');
  String get fawranRef => tr('Fawran reference (optional)', 'مرجع فورا (اختياري)');
  String get fawranRefHint => tr('From the bank message', 'من رسالة البنك');
  String get notReceived => tr('Not received', 'لم يصل');
  String get moneyArrived => tr('Money arrived', 'وصل المبلغ');
  String get notReceivedTitle => tr('The money did not arrive?', 'لم يصل المبلغ؟');
  String get notReceivedHint => tr('Say why, so the technician can tell the customer', 'اذكر السبب ليبلغ الفني العميل');
  String get notReceivedButton => tr('Mark as not received', 'تسجيل أنه لم يصل');
  String get confirmedToast => tr('Confirmed. The package is on, and the technician has been told.', 'تم التأكيد. الباقة مفعّلة وأُبلغ الفني.');
  String get duplicateToast => tr(
    'Money noted. The car already had this kind of package, so it goes to refunds.',
    'سُجل المبلغ. لدى السيارة باقة من هذا النوع، لذا يُحال إلى الاسترداد.',
  );
  String get notReceivedToast => tr('Marked as not received. The technician has been told.', 'سُجل أنه لم يصل وأُبلغ الفني.');
  String soFar(String monthName) => tr('$monthName so far', '$monthName حتى الآن');
  String sold(int c, String money) => tr('$c sold · $money', '${n(c)} مباعة · $money');
  String get noFawranWaiting => tr('No Fawran payments to confirm', 'لا توجد مدفوعات فورا بانتظار التأكيد');
  String get noFawranText => tr(
    'When a technician sells a package paid by Fawran, it waits here until you see the money arrive.',
    'عندما يبيع فني باقة مدفوعة عبر فورا، تنتظر هنا حتى تتأكد من وصول المبلغ.',
  );
  String soldBy(String name) => tr('sold by $name', 'باعها $name');

  // ---------------------------------------------------------------- refunds

  String get refunds => tr('Refunds', 'الاستردادات');
  String tabToApprove(int c) => tr('To approve ${n(c)}', 'بانتظار الموافقة ${n(c)}');
  String get tabDone => tr('Done', 'منفذة');
  String get tabRejected => tr('Rejected', 'مرفوضة');
  String get jobWord => tr('job', 'مهمة');
  String get packageWord => tr('Package', 'باقة');
  String paidBy(String how) => tr('Paid by $how', 'دُفع ب$how');
  String paymentWord(String m) => switch (m) {
    'card' => tr('card', 'البطاقة'),
    'cash' => tr('cash', 'النقد'),
    'fawran' => tr('Fawran', 'فورا'),
    'wallet' => tr('wallet', 'المحفظة'),
    _ => m,
  };
  String askedBy(String name, String time) => tr('Asked by $name · $time', 'بطلب من $name · $time');
  String get providerNote => tr(
    "Goes back to the customer's card through SkipCash, with a credit note.",
    'يعود المبلغ إلى بطاقة العميل عبر SkipCash مع إشعار دائن.',
  );
  String get manualNote => tr(
    'This payment was not taken by card. Refund it by cash or bank, then type the reference.',
    'لم يُدفع هذا المبلغ بالبطاقة. أعده نقدًا أو بتحويل بنكي ثم اكتب المرجع.',
  );
  String get refundRef => tr('Refund reference', 'مرجع الاسترداد');
  String get refundRefMissing => tr('Type the reference of the refund.', 'اكتب مرجع الاسترداد.');
  String get reject => tr('Reject', 'رفض');
  String get approveRefund => tr('Approve refund', 'الموافقة على الاسترداد');
  String get rejectTitle => tr('Reject this refund?', 'رفض هذا الاسترداد؟');
  String get rejectHint => tr('Why it is rejected', 'سبب الرفض');
  String get rejectButton => tr('Reject refund', 'رفض الاسترداد');
  String get refundApprovedToast => tr('Approved. The refund is on its way.', 'تمت الموافقة، والاسترداد قيد التنفيذ.');
  String get refundDoneToast => tr('Refunded.', 'تم الاسترداد.');
  String get refundRejectedToast => tr('Rejected.', 'تم الرفض.');
  String refunded(String cn) => cn.isEmpty ? tr('Refunded', 'تم الاسترداد') : tr('Refunded · ${id(cn)}', 'تم الاسترداد · ${id(cn)}');
  String get refundProcessing => tr('Being refunded', 'قيد الاسترداد');
  String refundFailed(String why) => tr('The last try failed: $why', 'فشلت المحاولة الأخيرة: $why');
  String rejectedBy(String name) => tr('Rejected by $name', 'الرفض: $name');
  String get onlyAdmins => tr(
    'Only a finance admin can approve or reject, and never the person who asked for the refund.',
    'الموافقة أو الرفض لمسؤول المالية فقط، ولا يكون الشخص نفسه الذي طلب الاسترداد.',
  );
  String get youAsked => tr(
    'You asked for this refund, so another finance admin decides it.',
    'أنت من طلب هذا الاسترداد، لذا يقرره مسؤول مالية آخر.',
  );
  String get emptyToApprove => tr('No refunds to approve', 'لا توجد استردادات بانتظار الموافقة');
  String get emptyDone => tr('No refunds done yet', 'لا توجد استردادات منفذة');
  String get emptyRejected => tr('No rejected refunds', 'لا توجد استردادات مرفوضة');

  // ---------------------------------------------------------------- more

  String role(String r) => r == 'admin' ? tr('Finance admin', 'مسؤول مالية') : tr('Finance staff', 'موظف مالية');
  String packageSalesSub(int c) => c > 0
      ? (ar ? '${n(c)} بانتظار تأكيد فورا' : '$c Fawran sale${c == 1 ? '' : 's'} to confirm')
      : tr('Packages sold by technicians', 'باقات باعها الفنيون');
  String refundsSub(int c) => c > 0 ? tr('$c to approve', '${n(c)} بانتظار الموافقة') : tr('Card and cash refunds', 'استرداد البطاقة والنقد');
  String get alerts => tr('Alerts', 'التنبيهات');
  String get alertsSub => tr('Requests, package sales, refunds', 'الطلبات ومبيعات الباقات والاستردادات');
  String get language => tr('Language', 'اللغة');
  String get pinAndFingerprint => tr('PIN and fingerprint', 'الرمز والبصمة');
  String get openWebsite => tr('Open the finance website', 'فتح موقع المالية');
  String get signOut => tr('Sign out', 'تسجيل الخروج');
  String get signOutQuestion => tr('Sign out of Sanad Finance?', 'تسجيل الخروج من سند المالية؟');
  String get signOutText => tr(
    'This phone stops getting finance alerts until you sign in again.',
    'يتوقف هذا الهاتف عن تلقي تنبيهات المالية حتى تسجل الدخول مرة أخرى.',
  );
  String version(String v) => tr('Sanad Finance $v', 'سند المالية ${digits(v)}');

  // ---------------------------------------------------------------- alerts

  String get alertsLede => tr(
    'This phone gets an alert the moment something waits for finance, even with the app closed. Choose which.',
    'يصلك تنبيه على هذا الهاتف فور وصول ما ينتظر المالية، حتى والتطبيق مغلق. اختر ما تريد.',
  );
  String get alertMoneySub => tr('A technician asks for money', 'عندما يطلب فني مبلغًا');
  String get alertSalesSub => tr('A Fawran payment to confirm', 'دفعة فورا بانتظار التأكيد');
  String get alertRefundsSub => tr('A refund to approve', 'استرداد بانتظار الموافقة');
  String get alertsNotInBuild => tr(
    'Alerts are not switched on in this copy of the app yet. Everything else works.',
    'التنبيهات غير مفعّلة في هذه النسخة من التطبيق بعد. كل شيء آخر يعمل.',
  );
  String get alertsBlocked => tr(
    "Notifications are off for Sanad Finance in the phone's settings.",
    'الإشعارات متوقفة لتطبيق سند المالية في إعدادات الهاتف.',
  );
  String get allowAlerts => tr('Allow alerts', 'السماح بالتنبيهات');
  String get saved => tr('Saved.', 'تم الحفظ.');

  // ---------------------------------------------------------------- PIN and fingerprint

  String get changePin => tr('Change the PIN', 'تغيير الرمز');
  String get useFingerprint => tr('Open with fingerprint or face', 'الفتح بالبصمة أو الوجه');
  String get blockShots => tr('Hide the app in recent apps', 'إخفاء التطبيق في التطبيقات الأخيرة');
  String get blockShotsSub => tr('Also blocks screenshots', 'ويمنع لقطات الشاشة');
  String get lockNow => tr('Lock now', 'القفل الآن');

  // ---------------------------------------------------------------- countries

  String get whichCountry => tr('Which country?', 'أي دولة؟');
  String get whichCountryText => tr(
    'You keep the books of more than one country. Choose the one to work on now; you can switch under More.',
    'أنت مسؤول عن حسابات أكثر من دولة. اختر الدولة التي تعمل عليها الآن، ويمكنك التبديل من قائمة المزيد.',
  );
  String countryGone(String name) =>
      tr('You no longer work in $name. Choose one of your countries.', 'لم تعد تعمل في $name. اختر إحدى دولك.');
  String get switchCountry => tr('Switch country', 'تبديل الدولة');
  String countriesCount(int c) => ar ? _arCount(c, 'دولة', 'دولتان', 'دول', 'دولة') : '$c countries';

  /// "Finance admin · QAR" under a country's name.
  String roleThere(String r, String currencyCode) => '${role(r)} · ${currency(currencyCode)}';
}

/// A server name in the person's language when it has one: {name, name_ar}.
String nameIn(Words w, Json j, [String key = 'name']) {
  final ar = j['${key}_ar'].str().trim();
  return w.ar && ar.isNotEmpty ? ar : j[key].str();
}
