/// Arabic for: Home, the job screens (incoming, active, hold, payment, signature, complete, add job) and their widgets.
///
/// The key is the English sentence exactly as it is written in the code
/// (see `t()` in `lib/core/l10n/tr.dart`); values in braces, such as
/// {count}, are kept as they are and placed where Arabic wants them.
///
/// House rules: the brand is سند; write for a technician at work, short and
/// plain; digits are written 0-9 here and shown as Arabic digits by `t()`.
const Map<String, String> arJob = {
  // ── Home ───────────────────────────────────────────────────────────────
  'Switch To Online': 'التحويل إلى متصل',
  'Switch To Offline': 'التحويل إلى غير متصل',
  'On a job': 'في مهمة',
  'Online — waiting for jobs': 'متصل — بانتظار المهام',
  'Offline': 'غير متصل',
  'Reconnecting…': 'جارٍ إعادة الاتصال…',
  'Add job': 'إضافة مهمة',
  'Change home image': 'تغيير صورة الصفحة الرئيسية',
  'Choose from gallery': 'اختيار من المعرض',
  'Take photo': 'التقاط صورة',
  'Home image updated': 'تم تحديث صورة الصفحة الرئيسية',
  'Could not open image picker': 'تعذّر فتح اختيار الصور',
  'Selected image is empty': 'الصورة المختارة فارغة',
  'Could not read selected image': 'تعذّرت قراءة الصورة المختارة',
  'Upload failed': 'تعذّر الرفع',
  'Upload failed — check network': 'تعذّر الرفع — تحقق من الشبكة',
  'Couldn’t load session. Pull to refresh or retry.':
      'تعذّر تحميل بياناتك. اسحب للتحديث أو أعد المحاولة.',
  'Failed to load session': 'تعذّر تحميل بياناتك',
  'Failed to load session. Pull to retry.':
      'تعذّر تحميل بياناتك. اسحب للأسفل للمحاولة من جديد.',
  'Something went wrong': 'حدث خطأ ما',
  'Action failed, please try again': 'تعذّر تنفيذ الإجراء، حاول من جديد',

  // Going online and offline, and what location needs.
  'Accept pending job assignments before going Offline':
      'اقبل المهام المسندة إليك قبل التحويل إلى غير متصل',
  'Accept pending job assignments before going offline':
      'اقبل المهام المسندة إليك قبل التحويل إلى غير متصل',
  'Finish your active job before going Offline':
      'أنهِ مهمتك الحالية قبل التحويل إلى غير متصل',
  'Finish your active job before going offline':
      'أنهِ مهمتك الحالية قبل التحويل إلى غير متصل',
  'Failed to update status': 'تعذّر تحديث الحالة',
  'Turn on "Use precise location" for this app, then slide to go Online again.':
      'فعّل «استخدام الموقع الدقيق» لهذا التطبيق، ثم اسحب للتحويل إلى متصل من جديد.',
  'On iPhone, location must be set to Always so dispatch can see you on the Live Map when the app is in the background.':
      'على الآيفون، يجب ضبط إذن الموقع على «دائمًا» لتراك غرفة العمليات على الخريطة المباشرة والتطبيق في الخلفية.',
  'On Android, location must be set to Allow all the time so dispatch can see you on the Live Map when the app is in the background.':
      'على أندرويد، يجب ضبط إذن الموقع على «السماح طوال الوقت» لتراك غرفة العمليات على الخريطة المباشرة والتطبيق في الخلفية.',
  'Location must be allowed to go Online. Enable GPS and set location to Always / Allow all the time.':
      'يجب السماح بالموقع لتصبح متصلًا. شغّل تحديد الموقع واضبط الإذن على «دائمًا» أو «السماح طوال الوقت».',
  'Precise location is off, so dispatch cannot see you. Tap, open Permissions > Location and turn on "Use precise location".':
      'الموقع الدقيق متوقف، فلا تراك غرفة العمليات. اضغط هنا، ثم افتح الأذونات ثم الموقع وفعّل «استخدام الموقع الدقيق».',
  'No accurate GPS position yet. Move to open sky; dispatch cannot see you until it arrives.':
      'لا يوجد موقع دقيق بعد. انتقل إلى مكان مكشوف؛ لن تراك غرفة العمليات حتى يُحدَّد موقعك.',
  'Location or alerts need setup — tap to fix permissions (Allow all the time + notifications).':
      'الموقع أو التنبيهات بحاجة إلى إعداد — اضغط لإصلاح الأذونات (السماح طوال الوقت + الإشعارات).',
  // The notice Android keeps up while the technician is online.
  'Sanad Technician: you are online': 'سند للفنيين: أنت متصل',
  'Your location is being shared with dispatch.':
      'موقعك يُشارَك مع غرفة العمليات.',

  // ── A new job, and jobs waiting to be accepted ─────────────────────────
  'Incoming Job': 'مهمة واردة',
  'Customer Details': 'بيانات العميل',
  'New assignment': 'مهمة جديدة',
  'ETA': 'الوقت المتوقع للوصول',
  'ETA {time}': 'الوصول خلال {time}',
  'ETA Working it out…': 'جارٍ حساب وقت الوصول…',
  'ETA Not available': 'وقت الوصول غير متاح',
  'Working it out…': 'جارٍ الحساب…',
  'Not available': 'غير متاح',
  'Issue': 'المشكلة',
  'Vehicle': 'المركبة',
  '+1 more job waiting · View all': 'مهمة أخرى بالانتظار · عرض الكل',
  '+{count} more jobs waiting · View all':
      'مهام أخرى بالانتظار: {count} · عرض الكل',
  '1 job waiting for accept': 'مهمة واحدة بانتظار قبولك',
  '{count} jobs waiting for accept': 'مهام بانتظار قبولك: {count}',
  'New job waiting for you': 'مهمة جديدة بانتظارك',
  '{count} new jobs waiting for you': 'مهام جديدة بانتظارك: {count}',
  'View': 'عرض',
  'Jobs waiting for accept': 'مهام بانتظار القبول',
  'No jobs waiting for accept': 'لا توجد مهام بانتظار القبول',
  'Every assignment has been accepted.': 'قبلتَ كل المهام المسندة إليك.',
  'Accept': 'قبول',
  'Could not accept this job': 'تعذّر قبول هذه المهمة',
  'Could not accept job from notification': 'تعذّر قبول المهمة من الإشعار',
  'Job accepted — find it under Activity': 'قُبلت المهمة — تجدها في «النشاط»',

  // The way back to a job, on Home.
  'Job in progress': 'مهمة قيد التنفيذ',
  '1 more job under Activity': 'مهمة أخرى في «النشاط»',
  '{count} more jobs under Activity': 'مهام أخرى في «النشاط»: {count}',

  // A job that left the technician's list.
  'The office gave this job to another technician.':
      'أسند المكتب هذه المهمة إلى فني آخر.',
  'The customer cancelled this job.': 'ألغى العميل هذه المهمة.',
  'This job was cancelled.': 'أُلغيت هذه المهمة.',
  'Another of your jobs was given to another technician.':
      'أُسندت إحدى مهامك الأخرى إلى فني آخر.',
  'Another of your jobs was cancelled.': 'أُلغيت إحدى مهامك الأخرى.',

  // ── The job screen ─────────────────────────────────────────────────────
  'Active Job': 'المهمة الحالية',
  'You have Arrived!': 'لقد وصلت!',
  'Job In Progress': 'المهمة قيد التنفيذ',
  'Job Completed': 'اكتملت المهمة',
  'Job completed': 'اكتملت المهمة',
  'Accept Job': 'قبول المهمة',
  'Start En Route': 'بدء التوجّه',
  "I've Arrived": 'وصلت',
  'You will be marked as arrived automatically':
      'يُسجَّل وصولك تلقائيًا',
  '{away} from the customer. Arrival is marked within {max} m.':
      'تبعد {away} عن العميل. يُسجَّل الوصول ضمن {max} م.',
  'Arrival is marked within {max} m of the customer.':
      'يُسجَّل الوصول ضمن {max} م من موقع العميل.',
  'You are {away} from the customer. Arrival is marked within {max} m.':
      'تبعد {away} عن العميل. يُسجَّل الوصول ضمن {max} م.',
  'Could not mark the arrival. Check your connection and try again.':
      'تعذّر تسجيل الوصول. تحقق من الاتصال وحاول مرة أخرى.',
  'Check my location': 'تحقّق من موقعي',
  '{n} m': '{n} م',
  '{n} km': '{n} كم',
  'Start Job': 'بدء العمل',
  'Collect Payment': 'تحصيل المبلغ',
  'Complete Job': 'إنهاء المهمة',
  'Resume Job': 'استئناف المهمة',
  'Job resumed': 'استؤنفت المهمة',
  'Could not resume the job': 'تعذّر استئناف المهمة',
  'Could not resume the job. Check your connection and try again.':
      'تعذّر استئناف المهمة. تحقق من الاتصال وحاول من جديد.',
  "You've arrived. Marked by GPS.": 'وصلت. سُجّل وصولك تلقائيًا من موقعك.',
  'Ready to start (GPS not required for your job)':
      'جاهز للبدء (لا يلزم تحديد الموقع لمهمتك)',
  'Waiting for GPS…': 'بانتظار تحديد الموقع…',
  'You are near the job location': 'أنت قريب من موقع المهمة',
  'Move within {max}m to start ({away}m away)':
      'اقترب حتى {max} م للبدء (تبعد الآن {away} م)',
  'The office closed this job. Record the payment to finish it.':
      'أغلق المكتب هذه المهمة. سجّل الدفع لإنهائها.',
  'Collect payment before completing the job': 'حصّل المبلغ قبل إنهاء المهمة',
  'Swipe up for job details': 'اسحب للأعلى لتفاصيل المهمة',
  'Job details': 'تفاصيل المهمة',

  // Client, vehicle and place.
  'Client': 'العميل',
  'Customer': 'العميل',
  'Client details': 'بيانات العميل',
  'Name: {name}': 'الاسم: {name}',
  'Phone: {phone}': 'الهاتف: {phone}',
  'Issue: {issue}': 'المشكلة: {issue}',
  'Phone': 'الهاتف',
  'Editable after you arrive': 'يمكن التعديل بعد وصولك',

  // The customer's number, hidden until Reveal (`CustomerPhone`). The
  // server's refusals come through [t] too.
  'Reveal': 'إظهار',
  'Leave empty to keep the number': 'اتركه فارغًا للإبقاء على الرقم',
  'Could not show the number. Try again.': 'تعذّر إظهار الرقم. حاول من جديد.',
  'Could not show the number. Check your connection and try again.':
      'تعذّر إظهار الرقم. تحقق من الاتصال وحاول من جديد.',
  "Accept the job to see the customer's phone.":
      'اقبل المهمة لترى رقم العميل.',
  'This job has no customer phone number.': 'لا يوجد رقم للعميل في هذه المهمة.',
  'Job not found': 'المهمة غير موجودة',
  'Could not save. Check your connection and try again.':
      'تعذّر الحفظ. تحقق من الاتصال وحاول من جديد.',
  'Customer must sign again after job edits':
      'يجب أن يوقّع العميل من جديد بعد تعديل المهمة',
  'Could not open dialer': 'تعذّر فتح الاتصال الهاتفي',
  'Roadside assistance': 'مساعدة على الطريق',
  'Vehicle details': 'بيانات المركبة',
  'Vehicle details unavailable': 'بيانات المركبة غير متوفرة',
  'Select make and model': 'اختر الشركة المصنّعة والموديل',
  'Year': 'سنة الصنع',
  'Plate': 'رقم اللوحة',
  'VIN': 'رقم الهيكل',
  'Plate No. {plate}': 'لوحة رقم {plate}',
  '{vehicle} (Plate No. {plate})': '{vehicle} (لوحة رقم {plate})',
  'Location': 'الموقع',
  'Note': 'ملاحظة',
  'Navigate': 'الملاحة',
  'Could not open maps': 'تعذّر فتح الخرائط',

  // The map.
  'You': 'أنت',
  'Enable location to see yourself on the map':
      'فعّل الموقع لترى نفسك على الخريطة',
  'Could not get your GPS position': 'تعذّر تحديد موقعك',
  'Customer location missing on this job': 'موقع العميل غير موجود في هذه المهمة',
  'Could not locate customer': 'تعذّر تحديد موقع العميل',
  'Map geocode failed': 'تعذّر العثور على العنوان على الخريطة',
  'Maps key missing — rebuild with GOOGLE_MAPS_API_KEY':
      'مفتاح الخرائط غير موجود — أعد بناء التطبيق مع GOOGLE_MAPS_API_KEY',

  // The price.
  'Adjust before collecting payment': 'عدّل السعر قبل تحصيل الدفع',
  'Not saved yet. Tap Save.': 'لم يُحفظ بعد. اضغط «حفظ».',
  'Enter the price in digits, for example 150 or 150.50':
      'أدخل السعر بالأرقام، مثل 150 أو 150.50',
  'Price cannot be more than {amount}': 'لا يمكن أن يزيد السعر على {amount}',
  'Price is already {amount}': 'السعر {amount} بالفعل',
  'Price updated to {amount}': 'تم تحديث السعر إلى {amount}',
  'Could not update the price. Check your connection and try again.':
      'تعذّر تحديث السعر. تحقق من الاتصال وحاول من جديد.',

  // ── Hold ───────────────────────────────────────────────────────────────
  'Request hold': 'طلب تعليق',
  'Request hold again': 'طلب تعليق من جديد',
  'Why should this job be put on hold?': 'لماذا يجب تعليق هذه المهمة؟',
  'Submit': 'إرسال',
  'Hold request sent to dispatch': 'أُرسل طلب التعليق إلى غرفة العمليات',
  'Could not submit hold request': 'تعذّر إرسال طلب التعليق',
  'Failed to submit hold request': 'تعذّر إرسال طلب التعليق',
  'Hold requested — waiting for dispatch approval':
      'طُلب التعليق — بانتظار موافقة غرفة العمليات',
  'Cancel request': 'إلغاء الطلب',
  'Hold request cancelled': 'أُلغي طلب التعليق',
  'Could not cancel hold request': 'تعذّر إلغاء طلب التعليق',
  'Failed to cancel hold request': 'تعذّر إلغاء طلب التعليق',
  'Dispatch declined your hold request.': 'رفضت غرفة العمليات طلب التعليق.',
  'Hold request declined: {note}': 'رُفض طلب التعليق: {note}',
  'This job is on hold. Tap Resume Job when you carry on.':
      'هذه المهمة معلّقة. اضغط «استئناف المهمة» عند المتابعة.',
  'On hold: {reason}': 'معلّقة: {reason}',

  // ── Payment ────────────────────────────────────────────────────────────
  'Collect your Payment': 'حصّل المبلغ',
  'Cash': 'نقدًا',
  'Card': 'بطاقة',
  'Wallet': 'محفظة',
  'Re-check card payment': 'إعادة التحقق من الدفع بالبطاقة',
  'Customer paid by card in the app': 'دفع العميل بالبطاقة من التطبيق',
  'Cancel card payment, take cash': 'إلغاء الدفع بالبطاقة والتحصيل نقدًا',
  'Checks SkipCash first': 'يتحقق من سكيب كاش أولًا',
  'Confirm payment': 'تأكيد الدفع',
  'by {method}': 'طريقة الدفع: {method}',
  'The price is {amount}. If the customer is paying, go back and set the price first.':
      'السعر {amount}. إذا كان العميل سيدفع، فارجع وحدّد السعر أولًا.',
  "The customer's card payment is cancelled first.":
      'يُلغى أولًا دفع العميل بالبطاقة.',
  'After you confirm, the price and the payment method cannot be changed.':
      'بعد التأكيد لا يمكن تغيير السعر ولا طريقة الدفع.',
  'Confirm': 'تأكيد',
  'Confirm {amount}': 'تأكيد {amount}',
  'Card payment not received yet': 'لم يصل الدفع بالبطاقة بعد',
  'Payment recorded. The job is closed.': 'سُجّل الدفع. أُغلقت المهمة.',
  'This job was already paid by {method}. Do not collect it again.':
      'هذه المهمة مدفوعة من قبل، وطريقة الدفع: {method}. لا تحصّل المبلغ مرة أخرى.',
  // The method on record, as `PaymentReply.label` names it.

  // ── Complete and signature ─────────────────────────────────────────────
  'Before you can complete': 'قبل الإنهاء',
  'Current status: {status}': 'الحالة الحالية: {status}',
  'Job ID': 'رقم المهمة',
  'Enter the Job ID': 'أدخل رقم المهمة',
  'Job ID is required': 'رقم المهمة مطلوب',
  'Enter the Job ID before completing': 'أدخل رقم المهمة قبل الإنهاء',
  'Notes': 'ملاحظات',
  'Add notes…': 'أضف ملاحظات…',
  'Job details changed — customer must sign again.':
      'تغيّرت تفاصيل المهمة — يجب أن يوقّع العميل من جديد.',
  'Collect customer signature': 'أخذ توقيع العميل',
  'Customer signature is required': 'توقيع العميل مطلوب',
  'Save Progress': 'حفظ التقدّم',
  'Progress saved': 'تم حفظ التقدّم',
  'Could not complete the job. Try again.': 'تعذّر إنهاء المهمة. حاول من جديد.',
  'Please wait — another action is still in progress.':
      'انتظر قليلًا — هناك إجراء آخر لم ينتهِ بعد.',
  'Job completed successfully': 'اكتملت المهمة بنجاح',
  'Customer signature': 'توقيع العميل',
  'Ask the customer to sign below before completing the job.':
      'اطلب من العميل التوقيع أدناه قبل إنهاء المهمة.',
  'Save signature': 'حفظ التوقيع',
  'Please provide a signature': 'يُرجى التوقيع أولًا',
  'Failed to save signature': 'تعذّر حفظ التوقيع',
  'Failed to upload signature': 'تعذّر رفع التوقيع',

  // ── Add job ────────────────────────────────────────────────────────────
  'Customer name *': 'اسم العميل *',
  'Location *': 'الموقع *',
  'Address, lat/lng, or Google Maps / Waze link':
      'العنوان، أو الإحداثيات، أو رابط من خرائط جوجل أو ويز',
  'Use current location': 'استخدام الموقع الحالي',
  'Getting location…': 'جارٍ تحديد الموقع…',
  'Current location added': 'أُضيف الموقع الحالي',
  'Turn on location services to use GPS': 'شغّل خدمات الموقع لتحديد مكانك',
  'Allow location in Settings to use GPS':
      'اسمح بالموقع من الإعدادات لتحديد مكانك',
  'Could not get current location': 'تعذّر تحديد الموقع الحالي',
  'Issue *': 'المشكلة *',
  'Price *': 'السعر *',
  'Job type': 'نوع المهمة',
  'Create job': 'إنشاء المهمة',
  "The customer's number is not a valid mobile number.":
      'رقم العميل ليس رقم جوال صحيحًا.',
  'Job created — you can start now': 'أُنشئت المهمة — يمكنك البدء الآن',
  'Failed to create job': 'تعذّر إنشاء المهمة',

  // Add job, 1.2.21: each box says what is wrong with it.
  "Add the customer's name": 'أضف اسم العميل',
  "Enter the customer's number": 'أدخل رقم العميل',
  "Enter the customer's 8-digit number, for example 55123456":
      'أدخل رقم العميل المكوّن من 8 أرقام، مثل 55123456',
  "Enter the customer's Egyptian mobile, for example 010 1234 5678":
      'أدخل رقم جوال العميل المصري، مثل 010 1234 5678',
  'Choose or type the car make': 'اختر الشركة المصنّعة من القائمة أو اكتبها',
  'Choose or type the car model': 'اختر الموديل من القائمة أو اكتبه',
  'Add the location or press Use current location':
      'أضف الموقع أو اضغط زر استخدام الموقع الحالي',
  'Describe the problem': 'اكتب وصف المشكلة',
  'Enter the price': 'أدخل السعر',
  'customer name': 'اسم العميل',
  'phone number': 'رقم الهاتف',
  'car make': 'الشركة المصنّعة',
  'car model': 'الموديل',
  'location': 'الموقع',
  'issue': 'المشكلة',
  'price': 'السعر',
  ', ': '، ',
  'Check: {fields}': 'راجِع: {fields}',

  // ── Add subscription ───────────────────────────────────────────────────
  'Add subscription': 'إضافة اشتراك',
  'Phone *': 'الهاتف *',
  'Plate *': 'رقم اللوحة *',
  'Plan name *': 'اسم الباقة *',
  'Duration (months) *': 'المدة (بالأشهر) *',
  'Sell subscription': 'بيع اشتراك',
  'Fill all required fields': 'املأ جميع الحقول المطلوبة',
  'Subscription created': 'أُنشئ الاشتراك',
  'Failed to create subscription': 'تعذّر إنشاء الاشتراك',
};
