/// Arabic for money requests: purchase money asked from finance, sent by
/// Fawran (written فورا).
///
/// The key is the English sentence exactly as it is written in the code
/// (see `t()` in `lib/core/l10n/tr.dart`); values in braces are kept as they
/// are and placed where Arabic wants them. Digits are written 0-9 here and
/// shown as Arabic digits by `t()`.
const Map<String, String> arMoney = {
  // The job screen and the Earnings card.
  'Request money for this job': 'طلب مبلغ لهذه المهمة',
  'Money requests': 'طلبات المبالغ',
  'Request money': 'طلب مبلغ',
  '{count} waiting': '{count} بانتظار الرد',
  '{count} approved': '{count} تمت الموافقة عليها',
  '{count} sent this week': '{count} أُرسلت هذا الأسبوع',
  'Ask finance for money to buy parts.': 'اطلب من المالية مبلغًا لشراء القطع.',

  // What the money is for, and the job it may name.
  'Parts': 'قطع غيار',
  'Parts for job {id}': 'قطع غيار للمهمة {id}',
  'Battery refill': 'تعبئة البطاريات',
  'Battery refill for job {id}': 'تعبئة بطاريات للمهمة {id}',

  // Where a request is.
  'Waiting': 'بانتظار الرد',
  'Sent': 'أُرسل',
  'Refused': 'مرفوض',
  'sent by Fawran': 'أُرسل عبر فورا',
  'finance is sending it': 'المالية ترسله الآن',

  // The form.
  'What is it for?': 'لأي غرض؟',
  'Job ID': 'رقم المهمة',
  'The job this money is for': 'المهمة التي تطلب المبلغ لها',
  'Enter the Job ID.': 'أدخل رقم المهمة.',
  'Keep the job ID under 60 letters.': 'اجعل رقم المهمة أقل من 60 حرفًا.',
  'Vendor': 'المورّد',
  'Choose the vendor': 'اختر المورّد',
  'Choose the vendor.': 'اختر المورّد.',
  'Search by name, in English or Arabic': 'ابحث بالاسم، بالعربية أو الإنجليزية',
  'There are no vendors yet. Ask finance to add the vendor, then try again.':
      'لا يوجد مورّدون بعد. اطلب من المالية إضافة المورّد ثم حاول مرة أخرى.',
  'No vendor has this name. Check the spelling, or ask finance to add the vendor.':
      'لا يوجد مورّد بهذا الاسم. تحقق من الكتابة، أو اطلب من المالية إضافة المورّد.',
  'Could not load the vendors. Check your connection and try again.':
      'تعذّر تحميل المورّدين. تحقق من الاتصال ثم حاول مرة أخرى.',
  'This vendor is no longer on the list. Choose the vendor again.':
      'هذا المورّد لم يعد في القائمة. اختر المورّد مرة أخرى.',
  'Additional details': 'تفاصيل إضافية',
  'Note': 'ملاحظة',
  'What you are buying and why': 'ماذا ستشتري ولماذا',
  '(optional)': '(اختياري)',
  'Add a photo': 'أضف صورة',
  'Photo added': 'أُضيفت الصورة',
  'Remove photo': 'إزالة الصورة',
  'Take a photo': 'التقاط صورة',
  'Could not open the camera or gallery.': 'تعذّر فتح الكاميرا أو المعرض.',
  'Finance sends approved money to you by Fawran.':
      'ترسل المالية المبلغ المعتمد إليك عبر فورا.',
  'Send request': 'إرسال الطلب',
  'Request sent to finance.': 'أُرسل الطلب إلى المالية.',
  'Enter the amount.': 'أدخل المبلغ.',
  'Keep the note under 500 letters.': 'اجعل الملاحظة أقل من 500 حرف.',
  'This photo is still too large after shrinking. Take it again closer up, or send the request without a photo.':
      'الصورة ما زالت كبيرة بعد تصغيرها. التقطها مرة أخرى من مسافة أقرب، أو أرسل الطلب بدون صورة.',

  // The server's reasons.
  'Choose what the money is for.': 'اختر الغرض من المبلغ.',
  'Enter an amount above zero, up to 100,000.':
      'أدخل مبلغًا أكبر من صفر وحتى 100,000.',
  'Write a short note: what you are buying and why.':
      'اكتب ملاحظة قصيرة: ماذا ستشتري ولماذا.',
  'That Job ID is not one of your jobs. Check the number, or open the job and ask from there.':
      'رقم المهمة هذا ليس من مهامك. تحقق من الرقم، أو افتح المهمة واطلب المبلغ منها.',
  'You already have 5 requests waiting. Wait for finance to answer them first.':
      'لديك 5 طلبات بانتظار الرد. انتظر رد المالية عليها أولًا.',
  'The photo is too large. Take it again, or send the request without it.':
      'الصورة كبيرة جدًا. التقطها مرة أخرى، أو أرسل الطلب بدونها.',
  'This request was not found.': 'لم يُعثر على هذا الطلب.',
  'This request has no photo.': 'لا توجد صورة لهذا الطلب.',
  'Finance has already answered this request, so it cannot be cancelled.':
      'ردّت المالية على هذا الطلب، لذا لا يمكن إلغاؤه.',
  'Could not load your money requests. Check your connection and try again.':
      'تعذّر تحميل طلبات المبالغ. تحقق من الاتصال ثم حاول مرة أخرى.',
  'Could not send your request. Check your connection and try again.':
      'تعذّر إرسال طلبك. تحقق من الاتصال ثم حاول مرة أخرى.',
  'Could not load this request. Check your connection and try again.':
      'تعذّر تحميل هذا الطلب. تحقق من الاتصال ثم حاول مرة أخرى.',
  'Could not cancel this request. Check your connection and try again.':
      'تعذّر إلغاء هذا الطلب. تحقق من الاتصال ثم حاول مرة أخرى.',
  'Could not load the photo.': 'تعذّر تحميل الصورة.',

  // Finance's answers, told while the app is open.
  'Finance approved your money request.': 'وافقت المالية على طلب المبلغ.',
  'Finance sent your money by Fawran.': 'أرسلت المالية المبلغ إليك عبر فورا.',
  'Finance refused your money request. Open it to see why.':
      'رفضت المالية طلب المبلغ. افتحه لمعرفة السبب.',
  'Open': 'فتح',

  // The list.
  'New': 'جديد',
  'Show more': 'عرض المزيد',
  'No money requests yet. When you need money to buy something for work, tap New.':
      'لا توجد طلبات مبالغ بعد. عندما تحتاج مبلغًا لشراء شيء للعمل، اضغط «جديد».',
  'No requests waiting for finance.': 'لا توجد طلبات بانتظار رد المالية.',
  'No money sent to you yet.': 'لم يُرسل إليك أي مبلغ بعد.',
  'No refused or cancelled requests.': 'لا توجد طلبات مرفوضة أو ملغاة.',

  // One request.
  'Money request': 'طلب مبلغ',
  'Cancel this request?': 'إلغاء هذا الطلب؟',
  'Finance will not see it any more.': 'لن تراه المالية بعد الآن.',
  'Keep it': 'إبقاؤه',
  'Request cancelled.': 'أُلغي الطلب.',
  'Waiting for finance': 'بانتظار رد المالية',
  'Approved. Finance is sending it.': 'تمت الموافقة. المالية ترسله الآن.',
  'Sent to you by Fawran': 'أُرسل إليك عبر فورا',
  'Refused by finance': 'رفضته المالية',
  'You cancelled this request': 'ألغيت هذا الطلب',
  'You asked for {amount}': 'طلبت {amount}',
  'You asked': 'طلبت',
  'Finance approves': 'موافقة المالية',
  'Sent by Fawran': 'الإرسال عبر فورا',
  'Finance approved {amount}': 'وافقت المالية على {amount}',
  'Finance refused it': 'رفضته المالية',
  'You cancelled it': 'ألغيته',
  'Request': 'الطلب',
  'For': 'الغرض',
  'Your note': 'ملاحظتك',
  'Photo': 'الصورة',
  'View photo': 'عرض الصورة',
};
