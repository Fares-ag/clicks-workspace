/// Arabic for: Words shared across the app: buttons, common errors, job statuses, job types, permission steps, shared components.
///
/// The key is the English sentence exactly as it is written in the code
/// (see `t()` in `lib/core/l10n/tr.dart`); values in braces, such as
/// {count}, are kept as they are and placed where Arabic wants them.
///
/// House rules: the brand is سند; write for a technician at work, short and
/// plain; digits are written 0-9 here and shown as Arabic digits by `t()`.
const Map<String, String> arCore = {
  // Buttons every screen uses.
  'Cancel': 'إلغاء',
  'Save': 'حفظ',
  'OK': 'موافق',
  'Retry': 'إعادة المحاولة',
  'Close': 'إغلاق',
  'Back': 'رجوع',
  'Continue': 'متابعة',
  'Yes': 'نعم',
  'No': 'لا',
  'Done': 'تم',
  'Clear': 'مسح',
  'See all': 'عرض الكل',
  'Show all': 'عرض الكل',

  // Single words more than one screen writes.
  'All': 'الكل',
  'Active': 'نشطة',
  'Name': 'الاسم',
  'Price': 'السعر',
  'Cost': 'التكلفة',
  'Amount': 'المبلغ',
  'Payment': 'الدفع',
  'Date': 'التاريخ',
  'Service': 'خدمة',
  'Other': 'أخرى',
  'Notifications': 'الإشعارات',
  'Notification': 'إشعار',
  'Sanad Technician': 'سند للفنيين',

  // Job statuses (`JobStatusLabels`).
  'Pending': 'قيد الانتظار',
  'Assigned': 'مُسندة',
  'Accepted': 'مقبولة',
  'En route': 'في الطريق',
  'Arrived': 'تم الوصول',
  'In progress': 'قيد التنفيذ',
  'On hold': 'معلّقة',
  'Completed': 'مكتملة',
  'Cancelled': 'ملغاة',
  'Paid': 'مدفوعة',
  'Confirmed': 'مؤكدة',

  // Job types (`jobTypeLabel`).
  'Towing': 'سحب المركبة',
  'Jump Start': 'اشتراك بطارية',
  'Flat Tire': 'إطار مثقوب',
  'Tire Change': 'تغيير الإطار',
  'Lock Out': 'فتح قفل السيارة',
  'Fuel Delivery': 'توصيل وقود',
  'Battery Replacement': 'تغيير البطارية',
  'Accident': 'حادث',
  'Overheating': 'ارتفاع حرارة المحرك',
  'No Start': 'السيارة لا تعمل',
  'Electrical': 'كهرباء',
  'Mechanical': 'ميكانيكا',
  'Gear Box': 'ناقل الحركة',
  'Fuel Bump': 'مضخة الوقود',
  'Body Work': 'سمكرة',
  'Car Wash': 'غسيل سيارة',
  'Oil Change': 'تغيير الزيت',
  'Full Service': 'صيانة كاملة',
  'Car Tinting': 'تظليل السيارة',
  'Tires (legacy)': 'الإطارات (قديم)',
  'Engines (legacy)': 'المحركات (قديم)',
  'Gear Box (legacy)': 'ناقل الحركة (قديم)',
  'Lock Out (legacy)': 'فتح قفل السيارة (قديم)',
  'Tire Change (legacy)': 'تغيير الإطار (قديم)',

  // How a job was paid, inside a sentence (`PaymentReply.label`).
  'Fawran': 'فورا',
  'cash': 'نقداً',
  'card': 'بطاقة',
  'wallet': 'محفظة',
  'membership': 'عضوية',
  'another method': 'طريقة أخرى',

  // Drive time (`JobEta.label`).
  '{minutes} min': '{minutes} د',
  '{hours} hr': '{hours} س',
  '{hours} hr {minutes} min': '{hours} س {minutes} د',

  // When something happened (`notificationWhen`).
  'Today, {time}': 'اليوم، {time}',
  'Yesterday, {time}': 'أمس، {time}',
  '{date}, {time}': '{date}، {time}',

  // What is held back until the job has come far enough (`JobReveal`).
  'The location shows when you accept the job.': 'يظهر الموقع عند قبول المهمة.',
  'The map shows when you accept the job.': 'تظهر الخريطة عند قبول المهمة.',
  'The price shows when you accept the job.': 'يظهر السعر عند قبول المهمة.',
  'The job type shows when you accept the job.': 'يظهر نوع المهمة عند قبولها.',
  'Location not provided': 'الموقع غير محدد',

  // Sign-in, sign-up and password problems (`AccountErrors`).
  'No internet connection. Check your network and try again.':
      'لا يوجد اتصال بالإنترنت. تحقق من الشبكة وحاول مرة أخرى.',
  'The connection is too slow. Try again.': 'الاتصال بطيء جداً. حاول مرة أخرى.',
  'Server problem. Try again in a few minutes.':
      'مشكلة في الخادم. حاول بعد بضع دقائق.',
  'Too many tries. Wait 15 minutes and try again.':
      'محاولات كثيرة. انتظر 15 دقيقة ثم حاول مرة أخرى.',
  'Something went wrong. Try again.': 'حدث خطأ. حاول مرة أخرى.',
  'Wrong or expired code. Check it, or tap Send again.':
      'الرمز خاطئ أو منتهي. تحقق منه، أو اضغط «أرسل مرة أخرى».',

  // Problems with a job action (`ActionErrors`).
  'Could not complete the job: {details}': 'تعذّر إنهاء المهمة: {details}',
  'Could not complete the job. Try again, or contact dispatch if this keeps happening.':
      'تعذّر إنهاء المهمة. حاول مرة أخرى، أو تواصل مع غرفة العمليات إذا تكرر ذلك.',
  'This job is still "{status}". Go back to the job screen and tap Start Job before completing.':
      'هذه المهمة ما زالت «{status}». ارجع إلى شاشة المهمة واضغط «بدء العمل» قبل الإنهاء.',
  'Collect payment before completing the job.': 'حصّل المبلغ قبل إنهاء المهمة.',
  'Customer signature is required. Tap "Collect customer signature" and save it before completing.':
      'توقيع العميل مطلوب. اضغط «أخذ توقيع العميل» واحفظه قبل الإنهاء.',
  'Enter a reason for putting this job on hold.': 'اكتب سبب تعليق هذه المهمة.',
  'A hold request is already pending for this job.':
      'يوجد طلب تعليق قيد الانتظار لهذه المهمة.',
  'Finish or accept pending jobs before going offline.':
      'أكمل مهامك الجارية أو اقبل المهام المنتظرة قبل أن تصبح غير متصل.',
  'This job cannot be put on hold from "{status}".':
      'لا يمكن تعليق هذه المهمة وهي «{status}».',
  'Enter the Job ID before completing.': 'أدخل رقم المهمة قبل الإنهاء.',
  'This Job ID is already used on another of your jobs. Check your book and enter the right number.':
      'رقم المهمة هذا مستخدم في مهمة أخرى لك. راجع دفترك وأدخل الرقم الصحيح.',
  'Job ID is too long (max 64 characters).':
      'رقم المهمة طويل جداً (64 حرفاً كحد أقصى).',
  'This job is no longer available. Pull to refresh or reopen the job from Activity.':
      'هذه المهمة لم تعد متاحة. اسحب للتحديث أو افتح المهمة من النشاط.',
  'You are not assigned to this job anymore.': 'هذه المهمة لم تعد مُسندة إليك.',
  'Session expired — log in again.': 'انتهت الجلسة — سجّل الدخول مرة أخرى.',
  'You do not have permission to do that.': 'ليست لديك صلاحية لذلك.',
  'Job not found. Pull to refresh and try again.':
      'المهمة غير موجودة. اسحب للتحديث وحاول مرة أخرى.',
  'This action conflicted with another update. Pull to refresh and try again.':
      'تعارض هذا الإجراء مع تحديث آخر. اسحب للتحديث وحاول مرة أخرى.',
  'Server is busy. Wait a moment and try again.':
      'الخادم مشغول. انتظر قليلاً وحاول مرة أخرى.',
  'Server error. Try again, or contact dispatch if this continues.':
      'خطأ في الخادم. حاول مرة أخرى، أو تواصل مع غرفة العمليات إذا استمر.',
  'Action failed. Check your connection and try again.':
      'لم يتم الإجراء. تحقق من الاتصال وحاول مرة أخرى.',
  'Job not found. Go back and reopen it from Activity.':
      'المهمة غير موجودة. ارجع وافتحها من «النشاط».',
  'Job status is unknown. Go back and tap Start Job first.':
      'حالة المهمة غير معروفة. ارجع واضغط «بدء العمل» أولاً.',
  'Job must be In progress before completing (currently {status}). Go back and tap Start Job.':
      'يجب أن تكون المهمة «قيد التنفيذ» قبل الإنهاء (حالتها الآن: {status}). ارجع واضغط «بدء العمل».',
  'Set the job price before completing.': 'حدّد سعر المهمة قبل الإنهاء.',
  'Customer signature is required. Tap "Collect customer signature" first.':
      'توقيع العميل مطلوب. اضغط «أخذ توقيع العميل» أولاً.',

  // Accepting a job from the alert (`JobNotificationService`). The last two
  // are saved while the app is closed and shown when it opens.
  'Could not accept job. Open the app and try again.':
      'تعذّر قبول المهمة. افتح التطبيق وحاول مرة أخرى.',
  'Could not accept job from notification. Open the app and tap Accept again.':
      'تعذّر قبول المهمة من الإشعار. افتح التطبيق واضغط «قبول» مرة أخرى.',
  'Test alert only — assign a real job from admin to test Accept.':
      'تنبيه تجريبي فقط — أسنِد مهمة حقيقية من لوحة الإدارة لتجربة القبول.',

  // Text boxes (`AppTextFormField`, `ValidationHelper`, `PasswordValidator`).
  'Please enter {field}': 'أدخل {field}',
  'your mobile number': 'رقم جوالك',
  'Mobile number': 'رقم الجوال',
  'Please enter a valid {field}': 'أدخل {field} بشكل صحيح',
  'Please enter Password': 'أدخل كلمة المرور',
  'Password must contain at least 8 characters,\n one uppercase letter, one lowercase letter,\n one number, and one special character':
      'كلمة المرور: 8 أحرف على الأقل،\n حرف كبير وحرف صغير،\n ورقم ورمز خاص',
  'Password is required': 'كلمة المرور مطلوبة',
  'Password must be at least 8 characters': 'كلمة المرور 8 أحرف على الأقل',
  'Password must contain at least one uppercase letter':
      'يجب أن تحتوي كلمة المرور على حرف كبير واحد على الأقل',
  'Password must contain at least one lowercase letter':
      'يجب أن تحتوي كلمة المرور على حرف صغير واحد على الأقل',
  'Password must contain at least one number':
      'يجب أن تحتوي كلمة المرور على رقم واحد على الأقل',
  'Password must contain at least one special character (!@#\$%^&*)':
      'يجب أن تحتوي كلمة المرور على رمز خاص واحد على الأقل (!@#\$%^&*)',
  'Name is required': 'الاسم مطلوب',
  'Name must be in uppercase': 'يجب كتابة الاسم بأحرف كبيرة',
  'Name must be between 3 and 50 characters':
      'يجب أن يكون الاسم بين 3 و50 حرفاً',
  'Name cannot contain consecutive special characters':
      'لا يمكن أن يحتوي الاسم على رموز متتالية',
  'Name can only contain letters, spaces, apostrophes, and hyphens':
      'الاسم يقبل الحروف والمسافات والفاصلة العليا والشرطة فقط',

  // Vehicle make and model pickers (`VehicleMakeModelFields`).
  'Make *': 'الشركة المصنّعة *',
  'Model *': 'الموديل *',
  'Write the make first': 'اكتب الشركة المصنّعة أولًا',
  'Specify model *': 'اكتب الموديل *',
  'Type to search or scroll': 'اكتب للبحث أو مرّر القائمة',
  'Select a make first': 'اختر الشركة المصنّعة أولاً',
  'No matches': 'لا توجد نتائج',
  'Vehicle catalog unavailable — enter make and model manually.':
      'قائمة المركبات غير متاحة — اكتب الشركة المصنّعة والموديل يدوياً.',
};
