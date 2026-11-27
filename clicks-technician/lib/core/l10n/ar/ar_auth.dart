/// Arabic for: Welcome, sign-in, sign-up, password reset, application status, Settings and its screens.
///
/// The key is the English sentence exactly as it is written in the code
/// (see `t()` in `lib/core/l10n/tr.dart`); values in braces, such as
/// {count}, are kept as they are and placed where Arabic wants them.
///
/// House rules: the brand is سند; write for a technician at work, short and
/// plain; digits are written 0-9 here and shown as Arabic digits by `t()`.
const Map<String, String> arAuth = {
  // ---- Welcome ----
  'Assisted Anytime, Anywhere, Just a Click Away':
      'المساعدة في أي وقت وأي مكان، بضغطة واحدة',
  'Get Started': 'ابدأ الآن',

  // ---- Sign-in ----
  'Login': 'تسجيل الدخول',
  'Signup': 'حساب جديد',
  'Password': 'كلمة المرور',
  'Sign In': 'دخول',
  'Forgot password?': 'نسيت كلمة المرور؟',
  'Login Successfully': 'تم تسجيل الدخول',
  'Wrong phone number or password.': 'رقم الهاتف أو كلمة المرور غير صحيحة.',
  'Could not sign in. Try again.': 'تعذّر تسجيل الدخول. حاول مرة أخرى.',

  // ---- Shared by sign-up and password reset ----
  'Back': 'رجوع',
  'Next': 'التالي',
  'Submit': 'إرسال',
  'Confirm': 'تأكيد',
  'Cancel': 'إلغاء',
  'Enter OTP': 'أدخل رمز التحقق',
  'Your OTP code was sent to:': 'أرسلنا رمز التحقق إلى:',
  'A new code was sent': 'تم إرسال رمز جديد',
  'Please Enter Valid OTP': 'أدخل رمز تحقق صحيحًا',
  'Please enter the 6-digit OTP': 'أدخل رمز التحقق المكوّن من 6 أرقام',
  'Please Enter Valid Phone Number': 'أدخل رقم هاتف صحيحًا',
  'Please enter a valid phone number': 'أدخل رقم هاتف صحيحًا',
  '*Please enter valid phone number': '*أدخل رقم هاتف صحيحًا',
  'Please Enter all data required': 'أدخل كل البيانات المطلوبة',
  'Could not send the code. Try again.': 'تعذّر إرسال الرمز. حاول مرة أخرى.',
  '*Password does not match': '*كلمتا المرور غير متطابقتين',
  '*Minimum 8 characters.': '*لا تقل عن 8 أحرف.',
  '*At least one uppercase letter.': '*حرف إنجليزي كبير واحد على الأقل.',
  '*At least one lowercase letter.': '*حرف إنجليزي صغير واحد على الأقل.',
  '*At least one number.': '*رقم واحد على الأقل.',
  '*At least one special character ({symbols}).':
      '*رمز خاص واحد على الأقل ({symbols}).',
  "Are you sure you want to leave?\nYour progress won't be saved.":
      'هل تريد الخروج؟\nلن يُحفظ ما أدخلته.',
  'No, Stay': 'لا، سأبقى',
  'Sure, Exit': 'نعم، خروج',
  '{count} second remaining..': 'الثواني المتبقية: {count}',
  '{count} seconds remaining..': 'الثواني المتبقية: {count}',
  "Didn't receive a code? ": 'لم يصلك الرمز؟ ',
  'Sending..': 'جارٍ الإرسال..',
  'Send Again.': 'أرسل مرة أخرى.',

  // ---- Password reset ----
  'Forgot Password': 'نسيت كلمة المرور',
  'Forgot your password?': 'نسيت كلمة المرور؟',
  'Please enter your phone number to reset a new password.':
      'أدخل رقم هاتفك لتعيين كلمة مرور جديدة.',
  'Reset your password': 'عيّن كلمة مرور جديدة',
  'Please enter a new password.': 'أدخل كلمة مرور جديدة.',
  'Enter new Password': 'كلمة المرور الجديدة',
  'Confirm new password': 'تأكيد كلمة المرور الجديدة',
  'Reset Password': 'تغيير كلمة المرور',
  'Please enter a valid password': 'أدخل كلمة مرور صحيحة',
  'Could not change the password. Try again.':
      'تعذّر تغيير كلمة المرور. حاول مرة أخرى.',
  'Password reset successfully': 'تم تغيير كلمة المرور',
  'Code expired': 'انتهت صلاحية الرمز',
  'Your code has expired. Send a new code to your phone?':
      'انتهت صلاحية الرمز. هل نرسل رمزًا جديدًا إلى هاتفك؟',
  'Send new code': 'أرسل رمزًا جديدًا',
  'Close Forget Password': 'الخروج من استعادة كلمة المرور',

  // ---- Sign-up ----
  'Sign Up': 'إنشاء حساب',
  'Close Registeration Process': 'الخروج من إنشاء الحساب',
  'Send OTP': 'إرسال رمز التحقق',
  'Please enter your phone number. We will send you a verification code.':
      'أدخل رقم هاتفك وسنرسل لك رمز تحقق.',
  'Please Enter Your Email': 'أدخل بريدك الإلكتروني',
  'email address': 'البريد الإلكتروني',
  '*Please enter valid Email Address': '*أدخل بريدًا إلكترونيًا صحيحًا',
  'Please Enter Valid Email Address': 'أدخل بريدًا إلكترونيًا صحيحًا',
  'Please enter the information below': 'أدخل البيانات التالية',
  'First Name': 'الاسم الأول',
  'Last Name': 'اسم العائلة',
  'Confirm Password': 'تأكيد كلمة المرور',
  '*First Name is Required': '*الاسم الأول مطلوب',
  '*Last Name is Required': '*اسم العائلة مطلوب',
  'Final Step! Upload your documents to complete your registration':
      'الخطوة الأخيرة! ارفع مستنداتك لإكمال التسجيل',
  'Profile Picture': 'الصورة الشخصية',
  'Driver License (Front)': 'رخصة القيادة (الوجه الأمامي)',
  'Driver License (Back)': 'رخصة القيادة (الوجه الخلفي)',
  'Work Permit (Front)': 'تصريح العمل (الوجه الأمامي)',
  'Work Permit (Back)': 'تصريح العمل (الوجه الخلفي)',
  'Upload File': 'رفع ملف',
  'Take a photo or browse file': 'التقط صورة أو اختر ملفًا',
  'Take Photo': 'التقط صورة',
  'Check your uploaded documents': 'راجع المستند الذي رفعته',
  'Retake': 'إعادة التصوير',
  'Upload All Images Required': 'ارفع كل الصور المطلوبة',
  'Upload all required images': 'ارفع كل الصور المطلوبة',
  'This file type is not supported. Choose a JPG or PNG photo.':
      'نوع الملف غير مدعوم. اختر صورة بصيغة JPG أو PNG.',
  'This photo is too large (over 2 MB). Take it again or choose a smaller one.':
      'هذه الصورة كبيرة جدًا (أكثر من 2 ميغابايت). التقطها مرة أخرى أو اختر صورة أصغر.',
  'A photo is too large. Take it again and send the application once more.':
      'إحدى الصور كبيرة جدًا. التقطها مرة أخرى ثم أرسل الطلب من جديد.',
  'A photo is in a file type that is not supported. Use JPG or PNG photos.':
      'إحدى الصور بنوع ملف غير مدعوم. استخدم صورًا بصيغة JPG أو PNG.',
  'Could not send your application. Try again.':
      'تعذّر إرسال طلبك. حاول مرة أخرى.',
  'Step 5': 'الخطوة 5',
  'Application submitted\nsuccessfully!': 'تم إرسال طلبك\nبنجاح!',
  'Ok': 'حسنًا',

  // ---- Application status ----
  'Your Application': 'طلب الانضمام',
  'Details': 'التفاصيل',
  'Technician': 'فني',
  'Email': 'البريد الإلكتروني',
  'Status': 'الحالة',
  // The same word is a job's status elsewhere, so it has one Arabic.
  'Pending': 'قيد الانتظار',
  'Approved': 'مقبول',
  'Rejected': 'مرفوض',
  'Reason': 'السبب',
  'Application rejected': 'تم رفض الطلب',
  'We are reviewing your application. This screen updates by itself.':
      'نراجع طلبك الآن. تتحدّث هذه الشاشة تلقائيًا.',
  'Please contact Sanad RSA support about your application.':
      'تواصل مع دعم سند بخصوص طلبك.',
  'We could not find your application. Sign out and sign in again.':
      'لم نجد طلبك. سجّل الخروج ثم سجّل الدخول مرة أخرى.',
  "Can't check right now. We will try again shortly.":
      'تعذّر التحقق الآن. سنحاول مرة أخرى بعد قليل.',
  'Start Your Journey': 'ابدأ العمل',
  'Sign out': 'تسجيل الخروج',

  // ---- The bar at the bottom ----
  'Home': 'الرئيسية',
  'Activity': 'النشاط',
  'Earnings': 'الأرباح',
  'Settings': 'الإعدادات',
  'OK': 'موافق',

  // ---- Settings ----
  'Edit profile': 'تعديل الملف الشخصي',
  'Vehicle Information': 'المركبة',
  'Viewing Vehicle Details': 'عرض بيانات المركبة',
  'General': 'عام',
  'Language': 'اللغة',
  'Help & Support': 'المساعدة والدعم',
  'Contact Us': 'تواصل معنا',
  "FAQ's": 'الأسئلة الشائعة',
  'Legal': 'الشروط والخصوصية',
  'Privacy Policy': 'سياسة الخصوصية',
  'Terms & Conditions': 'الشروط والأحكام',
  'Delete Account': 'حذف الحساب',
  'Logout': 'تسجيل الخروج',
  'Are you sure you want to logout?': 'هل تريد تسجيل الخروج؟',
  'This will deactivate your account. This action cannot be undone.':
      'سيتم إيقاف حسابك. لا يمكن التراجع عن ذلك.',
  'Delete': 'حذف',
  'Account deactivated': 'تم إيقاف الحساب',
  'Failed to delete account': 'تعذّر حذف الحساب',
  'Failed to load profile': 'تعذّر تحميل الملف الشخصي',
  'Failed to load vehicle': 'تعذّر تحميل بيانات المركبة',
  'Retry': 'إعادة المحاولة',

  // ---- Settings: language ----
  'Changing the language takes you back to Home.':
      'تغيير اللغة يعيدك إلى الصفحة الرئيسية.',

  // ---- Settings: edit profile ----
  'Edit Profile': 'تعديل الملف الشخصي',
  'First name': 'الاسم الأول',
  'Last name': 'اسم العائلة',
  'Phone': 'الهاتف',
  'To change your phone number, contact the office.':
      'لتغيير رقم هاتفك، تواصل مع المكتب.',
  'Save': 'حفظ',
  'Saving…': 'جارٍ الحفظ…',
  'Profile updated': 'تم تحديث الملف الشخصي',
  'Failed to update profile': 'تعذّر تحديث الملف الشخصي',

  // ---- Settings: vehicle ----
  'Vehicle Details': 'بيانات المركبة',
  'No vehicle assigned': 'لا توجد مركبة مخصّصة لك',
  'Name': 'الاسم',
  'Year': 'سنة الصنع',
  'Plate number': 'رقم اللوحة',
  'Color': 'اللون',

  // ---- Settings: contact, FAQs, policy, terms ----
  'Subject': 'الموضوع',
  'Message': 'الرسالة',
  'Coming soon': 'قريبًا',
  'Contact form is not available yet. Please call support.':
      'نموذج التواصل غير متاح حاليًا. اتصل بالدعم.',
  'No FAQs available yet': 'لا توجد أسئلة شائعة حاليًا',
  'Failed to load FAQs': 'تعذّر تحميل الأسئلة الشائعة',
  'No privacy policy found': 'لا توجد سياسة خصوصية',
  'Failed to load privacy policy': 'تعذّر تحميل سياسة الخصوصية',
  'No terms found': 'لا توجد شروط وأحكام',
  'Failed to load terms': 'تعذّر تحميل الشروط والأحكام',
  'Failed to load content': 'تعذّر تحميل المحتوى',

  // ---- What the phone must allow before going Online ----
  'Setup required': 'إعداد مطلوب',
  'Step {step} of {total}': 'الخطوة {step} من {total}',
  "Return here after changing the setting — we'll continue automatically.":
      'ارجع إلى هنا بعد تغيير الإعداد وسنكمل تلقائيًا.',
  'Not now': 'ليس الآن',
  'Continue': 'متابعة',
  'Open settings': 'فتح الإعدادات',
  'Allow unrestricted': 'السماح بلا قيود',
  'Allow notifications': 'السماح بالإشعارات',
  'So you never miss a new job assignment, even when the app is closed.':
      'حتى لا تفوتك أي مهمة جديدة، ولو كان التطبيق مغلقًا.',
  'Allow location all the time': 'السماح بالموقع طوال الوقت',
  'Dispatch needs your location on the Live Map while you are Online, even when the screen is off.\n\n'
          'On the next screen: tap Permissions → Location → Allow all the time.':
      'تحتاج غرفة العمليات إلى موقعك على الخريطة المباشرة ما دمت متصلًا، حتى والشاشة مطفأة.\n\n'
          'في الشاشة التالية: اضغط الأذونات ← الموقع ← السماح طوال الوقت.',
  'Allow urgent alerts in Do Not Disturb':
      'السماح بالتنبيهات العاجلة في وضع عدم الإزعاج',
  'Urgent job alarms should ring even when Do Not Disturb is on.\n\n'
          'On the next screen: turn on access for Sanad Technician.':
      'يجب أن يرنّ تنبيه المهام العاجلة حتى مع تشغيل وضع عدم الإزعاج.\n\n'
          'في الشاشة التالية: فعّل الإذن لتطبيق فني سند.',
  'Allow full-screen job alerts': 'السماح بتنبيهات المهام بملء الشاشة',
  'New jobs can pop up over the lock screen so you see them immediately.\n\n'
          'On the next screen: allow full-screen notifications for this app.':
      'تظهر المهام الجديدة فوق شاشة القفل لتراها فورًا.\n\n'
          'في الشاشة التالية: اسمح بإشعارات ملء الشاشة لهذا التطبيق.',
  'Keep app running in background': 'إبقاء التطبيق يعمل في الخلفية',
  'Some phones stop background apps and hide alerts. Unrestricted battery lets the app stay online reliably.\n\n'
          'On the next screen: tap Allow or Unrestricted.':
      'بعض الهواتف توقف التطبيقات في الخلفية وتخفي التنبيهات. استخدام البطارية بلا قيود يُبقي التطبيق متصلًا.\n\n'
          'في الشاشة التالية: اضغط «سماح» أو «غير مقيّد».',

  // ---- Location in the background: what is collected and why ----
  'Background location access': 'الوصول إلى الموقع في الخلفية',
  "Sanad Technician collects your device's precise location, "
          'including when the app is closed or not in use, while your status '
          'is Online or you have an active job.':
      'يجمع تطبيق فني سند الموقع الدقيق لجهازك، حتى عند إغلاق التطبيق أو عدم '
          'استخدامه، ما دامت حالتك «متصل» أو لديك مهمة جارية.',
  'We use location data to:': 'نستخدم بيانات الموقع من أجل:',
  'Show your position on the dispatch Live Map':
      'إظهار موقعك على الخريطة المباشرة لغرفة العمليات',
  'Assign and route you to nearby jobs':
      'إسناد المهام القريبة إليك وتوجيهك إليها',
  'Confirm arrival and job start when required':
      'تأكيد الوصول وبدء المهمة عند الحاجة',
  'Your live location is shared with Sanad RSA operations staff and, '
          'during an active job, with the customer for that job. We do not sell '
          'your location data.':
      'نشارك موقعك المباشر مع فريق عمليات سند، ومع عميل المهمة أثناء تنفيذها. '
          'لا نبيع بيانات موقعك.',
  'You can stop background collection at any time by going Offline or '
          'revoking location permission in your device Settings.':
      'يمكنك إيقاف جمع الموقع في الخلفية في أي وقت بتغيير حالتك إلى «غير متصل» '
          'أو بإلغاء إذن الموقع من إعدادات جهازك.',
  'View Privacy Policy': 'عرض سياسة الخصوصية',
  'Agree': 'موافق',
};
