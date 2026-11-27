/// Arabic for: Activity, activity details, earnings, receipts, notifications.
///
/// The key is the English sentence exactly as it is written in the code
/// (see `t()` in `lib/core/l10n/tr.dart`); values in braces, such as
/// {count}, are kept as they are and placed where Arabic wants them.
///
/// House rules: the brand is سند; write for a technician at work, short and
/// plain; digits are written 0-9 here and shown as Arabic digits by `t()`.
const Map<String, String> arActivity = {
  // Activity: the list of jobs.
  'Activities': 'النشاط',
  'No activities yet.': 'لا يوجد نشاط بعد.',
  'No jobs in this period.': 'لا توجد مهام في هذه الفترة.',
  'No active jobs right now.': 'لا توجد مهام نشطة الآن.',
  'No {status} jobs.': 'لا توجد مهام بحالة «{status}».',
  'No jobs on {date}': 'لا توجد مهام في {date}',
  'No jobs in {month}': 'لا توجد مهام في {month}',
  'Loading older jobs…': 'جارٍ تحميل المهام الأقدم…',
  'Could not load your jobs. Check your connection, then open this tab again.':
      'تعذّر تحميل مهامك. تحقق من الاتصال ثم افتح هذه الصفحة مرة أخرى.',
  'Page {page} of {count}': 'صفحة {page} من {count}',

  // A job's card in the list.
  'Job Id: {id}': 'رقم المهمة: {id}',
  'view details': 'عرض التفاصيل',
  'Needs accept': 'بانتظار قبولك',
  'Needs payment': 'بانتظار الدفع',
  'At garage': 'في الورشة',
  'On hold — contact dispatch': 'معلّقة — تواصل مع غرفة العمليات',

  // Activity details.
  'Activity Details': 'تفاصيل النشاط',
  'Missing job id': 'رقم المهمة مفقود',
  'Failed to load details': 'تعذّر تحميل التفاصيل',
  'Client Details:': 'بيانات العميل:',
  'Vehicle Details:': 'تفاصيل المركبة:',
  'Job Description:': 'وصف المهمة:',
  'Repaired Procedure:': 'أعمال الإصلاح:',
  'No repair procedures added': 'لم تُضف أعمال إصلاح',
  'Repair': 'إصلاح',
  'View attachment': 'عرض المرفق',
  'Summary:': 'الملخص:',
  'Price:': 'السعر:',
  'Profit : {amount}': 'الربح: {amount}',
  'Accept job': 'قبول المهمة',
  'Continue job': 'متابعة المهمة',
  'Continue to payment': 'المتابعة إلى الدفع',
  'View Receipt': 'عرض الإيصال',
  'Cannot open job right now': 'لا يمكن فتح المهمة الآن',
  'Could not open this job': 'تعذّر فتح هذه المهمة',
  'Cannot accept job right now': 'لا يمكن قبول المهمة الآن',
  'Could not accept this job': 'تعذّر قبول هذه المهمة',

  // The receipt (the screen is headed "Invoice" in English).
  'Invoice': 'الإيصال',
  'INVOICE': 'إيصال',
  'Job Id': 'رقم المهمة',
  'Line items': 'البنود',
  'Item': 'بند',
  'No invoice found for this job': 'لا يوجد إيصال لهذه المهمة',
  'Failed to load invoice': 'تعذّر تحميل الإيصال',
  // How it was paid, as the server names it (cash, card, wallet and
  // membership are with the shared words).
  'fawran': 'فوراً',
  'paid': 'مدفوع',
  'unpaid': 'غير مدفوع',
  'pending': 'قيد الانتظار',

  // Earnings.
  'Welcome {name},': 'مرحباً {name}،',
  'Welcome Technician,': 'مرحباً بك،',
  "Ready for today's jobs?": 'جاهز لمهام اليوم؟',
  'Total Earnings': 'إجمالي الأرباح',
  'Cash Balance': 'الرصيد النقدي',
  'Weekly Hours': 'ساعات الأسبوع',
  'Completed Jobs': 'المهام المكتملة',
  'Rejected Jobs': 'المهام المرفوضة',
  'Canceled Jobs': 'المهام الملغاة',
  '{change} Vs last month': '{change} عن الشهر الماضي',
  'Weekly Earning': 'أرباح الأسبوع',
  'Total earning in this week : {amount}': 'إجمالي أرباح هذا الأسبوع: {amount}',
  'Weekly Performance': 'أداء الأسبوع',
  '{hours} Hrs': '{hours} س',
  'Total Hours Online This Week': 'إجمالي ساعات الاتصال هذا الأسبوع',
  'Failed to load earnings': 'تعذّر تحميل الأرباح',
  // The days under the weekly chart.
  'Sun': 'أحد',
  'Mon': 'اثنين',
  'Tue': 'ثلاثاء',
  'Wed': 'أربعاء',
  'Thu': 'خميس',
  'Fri': 'جمعة',
  'Sat': 'سبت',

  // Notifications.
  'No in-app history yet': 'لا توجد إشعارات سابقة بعد',
  'New job assignments are delivered via push notifications.':
      'المهام الجديدة تصلك عبر إشعارات الهاتف.',
  'Failed to load notifications': 'تعذّر تحميل الإشعارات',
};
