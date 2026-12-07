/// Arabic for selling packages from the technician app (Settings > Sell a
/// package, My package sales).
/// Sanad is written سند and Fawran فورا.
///
/// The key is the English sentence exactly as it is written in the code
/// (see `t()` in `lib/core/l10n/tr.dart`); values in braces are kept as they
/// are and placed where Arabic wants them. Digits are written 0-9 here and
/// shown as Arabic digits by `t()`.
const Map<String, String> arSales = {
  // Settings.
  'Packages': 'الباقات',
  'Sell a package': 'بيع باقة',
  'NEW': 'جديد',
  'My package sales': 'مبيعاتي من الباقات',
  '{n} this month · {m} waiting for finance':
      '{n} هذا الشهر، {m} بانتظار المالية',
  '{n} this month': '{n} هذا الشهر',

  // Ways to pay.
  'Card machine': 'جهاز البطاقات',

  // Answers from the server.
  'Enter the customer\'s full mobile number.': 'أدخل رقم جوال العميل كاملًا.',
  'This number belongs to a deleted account. The customer can bring it back by signing up in the app again.':
      'هذا الرقم لحساب محذوف. يمكن للعميل استعادته بالتسجيل في التطبيق من جديد.',
  'This number already has an account. Search for it instead.':
      'لهذا الرقم حساب بالفعل. ابحث عنه بدلًا من ذلك.',
  'Numbers from this country are not open for sign-up.':
      'التسجيل غير متاح لأرقام هذه الدولة.',
  'Enter the customer\'s first and last name.':
      'أدخل الاسم الأول واسم العائلة للعميل.',
  'Choose the car\'s make and model from the list.':
      'اختر نوع السيارة وطرازها من القائمة.',
  'Enter the car\'s year.': 'أدخل سنة صنع السيارة.',
  'Enter the plate number.': 'أدخل رقم اللوحة.',
  'This plate is already on another account.': 'هذه اللوحة مسجلة في حساب آخر.',
  'This car already has a package of this kind.':
      'لهذه السيارة باقة من هذا النوع بالفعل.',
  'A package of this kind is already waiting for payment on this car.':
      'هناك باقة من هذا النوع بانتظار الدفع لهذه السيارة.',
  'Enter the receipt number from the card machine.':
      'أدخل رقم الإيصال من جهاز البطاقات.',
  'Selling packages is switched off right now.': 'بيع الباقات متوقف حاليًا.',
  'Card payment is not available right now. Choose another way to pay.':
      'الدفع بالبطاقة غير متاح حاليًا. اختر طريقة دفع أخرى.',
  'A sale for this car is already being made. Wait a moment.':
      'هناك عملية بيع جارية لهذه السيارة. انتظر قليلًا.',
  'This sale is not waiting for payment any more.':
      'هذه العملية لم تعد بانتظار الدفع.',
  'This package is not sold any more. Choose another.':
      'هذه الباقة لم تعد متاحة للبيع. اختر غيرها.',
  'Check your connection and try again.': 'تحقق من الاتصال وحاول مرة أخرى.',
  'Could not look up this number. {why}': 'تعذر البحث عن هذا الرقم. {why}',
  'Could not add the customer. {why}': 'تعذرت إضافة العميل. {why}',
  'Could not add the car. {why}': 'تعذرت إضافة السيارة. {why}',
  'Could not load the packages. {why}': 'تعذر تحميل الباقات. {why}',
  'Could not start the sale. {why}': 'تعذر بدء البيع. {why}',
  'Could not load your package sales. {why}':
      'تعذر تحميل مبيعاتك من الباقات. {why}',
  'Could not load the sale. {why}': 'تعذر تحميل عملية البيع. {why}',
  'Could not cancel the offer. {why}': 'تعذر إلغاء العرض. {why}',

  // Notices when a sale changes.
  'Finance confirmed a Fawran package payment.':
      'أكدت المالية دفع باقة عبر فورا.',
  'Finance did not receive a Fawran package payment.':
      'لم تستلم المالية دفعة باقة عبر فورا.',
  'A package payment is being refunded.': 'يجري استرداد دفعة باقة.',

  // Find the customer.
  'Find customer': 'البحث عن العميل',
  'Next: choose a package': 'التالي: اختيار الباقة',
  'Customer\'s phone number': 'رقم جوال العميل',
  '5512 3344': '5512 3344',
  'Which car?': 'أي سيارة؟',
  'No car on this account yet. Add one.':
      'لا توجد سيارة في هذا الحساب بعد. أضف سيارة.',
  'Add another car': 'إضافة سيارة أخرى',
  '{phone} is not in Sanad RSA yet.': '{phone} غير مسجل في سند بعد.',
  'Add them with their name, car and plate. They sign in to the app later with a code sent to this number.':
      'أضفه باسمه وسيارته ولوحته. يدخل التطبيق لاحقًا برمز يُرسل إلى هذا الرقم.',
  'Add a new customer': 'إضافة عميل جديد',
  'Has the Sanad RSA app': 'لديه تطبيق سند',
  'No app yet': 'ليس لديه التطبيق بعد',
  'Found': 'تم العثور عليه',
  '{plan}: Fawran waiting for finance': '{plan}: فورا بانتظار المالية',
  'No package': 'بلا باقة',
  'Has {plan} until {date}': 'لديه {plan} حتى {date}',
  'Car': 'السيارة',

  // A new customer or car.
  'New customer': 'عميل جديد',
  'Add a car': 'إضافة سيارة',
  'Add car': 'إضافة السيارة',
  '{phone} is not in Sanad RSA yet. Fill in three things and we make their account.':
      '{phone} غير مسجل في سند بعد. املأ ثلاثة أشياء وننشئ له حسابًا.',
  'A car for {name}.': 'سيارة لـ {name}.',
  'Customer\'s name': 'اسم العميل',
  'First and last name': 'الاسم الأول واسم العائلة',
  'Car make and model': 'نوع السيارة وطرازها',
  'What the customer gets': 'ما يصل إلى العميل',
  'A text with the receipt once the package is paid. It also invites them to the Sanad RSA app: they sign in with a code sent to this number, and their package is already there.':
      'رسالة فيها الإيصال بعد دفع الباقة. وتدعوه أيضًا إلى تطبيق سند: يدخل برمز يُرسل إلى هذا الرقم، وباقته موجودة فيه.',

  // Choose a package.
  'Choose a package': 'اختيار الباقة',
  'For {name}': 'لـ {name}',
  'No packages are on sale right now.': 'لا توجد باقات معروضة للبيع حاليًا.',
  'Prices are set by Sanad and can\'t be changed here. The package is for this car only.':
      'الأسعار تحددها سند ولا يمكن تغييرها هنا. الباقة لهذه السيارة فقط.',
  '{n} {service} a month': '{n} {service} شهريًا',
  '{n} {service} a week': '{n} {service} أسبوعيًا',
  '{n} {service}': '{n} {service}',
  '{p}% off other services': 'خصم {p}% على الخدمات الأخرى',
  '/ year': '/ سنة',
  '/ month': '/ شهر',
  'Sell {plan}': 'بيع {plan}',
  'On this car now.': 'مفعّلة على هذه السيارة الآن.',
  'On this car until {date}': 'مفعّلة على هذه السيارة حتى {date}',
  'Not now: this car already has a package of this kind.':
      'ليس الآن: لهذه السيارة باقة من هذا النوع.',
  'Not now: a sale of this kind is waiting for payment.':
      'ليس الآن: هناك بيع من هذا النوع بانتظار الدفع.',

  // How will they pay?
  'How will they pay?': 'كيف سيدفع العميل؟',
  'Customer pays by Fawran': 'العميل يدفع عبر فورا',
  '{car}, until {date}': '{car}، حتى {date}',
  'You take {price}. It is added to your cash balance.':
      'تستلم {price}. يُضاف إلى رصيدك النقدي.',
  'The customer taps their card on your machine.':
      'يمرر العميل بطاقته على جهازك.',
  'The customer sends {price} to Sanad. Finance confirms it.':
      'يحوّل العميل {price} إلى سند. وتؤكد المالية الاستلام.',

  // Take the payment.
  'Take the payment': 'استلام الدفعة',
  'Confirm cash received': 'تأكيد استلام النقد',
  'Confirm card payment': 'تأكيد الدفع بالبطاقة',
  'Take from {name}': 'استلم من {name}',
  'I have received {price} in cash': 'استلمت {price} نقدًا',
  'Cash with you now': 'النقد معك الآن',
  'After this sale': 'بعد هذا البيع',
  'The package switches on as soon as you confirm. You hand the cash over at settlement, the same as job cash.':
      'تتفعّل الباقة فور تأكيدك. تسلّم النقد عند التسوية، مثل نقد المهام.',
  'Receipt number': 'رقم الإيصال',
  'From the card machine slip': 'من إيصال جهاز البطاقات',
  'The package switches on as soon as you confirm. Nothing is added to your cash.':
      'تتفعّل الباقة فور تأكيدك. لا يُضاف شيء إلى رصيدك النقدي.',

  // My package sales.
  'Today': 'اليوم',
  'Yesterday': 'أمس',
  'Sold this month': 'المبيع هذا الشهر',
  'Paid this month': 'المدفوع هذا الشهر',
  '{n} Fawran sales waiting for finance': '{n} مبيعات فورا بانتظار المالية',
  'No package sales yet. Sell one from Settings > Sell a package.':
      'لا توجد مبيعات باقات بعد. بِع باقة من الإعدادات > بيع باقة.',
  '"Not paid" means the offer was cancelled before it was paid. Nothing was switched on.':
      '"لم يُدفع" تعني أن العرض أُلغي قبل الدفع. لم يُفعّل شيء.',
  '1 year': 'سنة واحدة',
  '1 month': 'شهر واحد',
  '{n} months': '{n} أشهر',
  'Fawran, waiting': 'فورا، بالانتظار',
  'Not paid': 'لم يُدفع',
  'Not received': 'لم يُستلم',
  'Refunding': 'قيد الاسترداد',

  // One sale.
  'Cancel the offer?': 'إلغاء العرض؟',
  'The offer ends and nothing is switched on.': 'ينتهي العرض ولا يُفعّل شيء.',
  'Cancel the offer': 'إلغاء العرض',
  'Package sale': 'بيع باقة',
  'Paid by Fawran': 'الدفع عبر فورا',
  '{plan} switches on when finance confirms the {price} arrived. You get a notification.':
      'تتفعّل {plan} عندما تؤكد المالية وصول {price}. يصلك إشعار.',
  'Ask the customer to send': 'اطلب من العميل تحويل',
  'To': 'إلى',
  'Note on the transfer': 'ملاحظة التحويل',
  'The money goes to Sanad, not to you, so nothing is added to your cash.':
      'المبلغ يذهب إلى سند وليس إليك، فلا يُضاف شيء إلى رصيدك النقدي.',
  '{price} in cash': '{price} نقدًا',
  '{price} by card machine': '{price} بجهاز البطاقات',
  '{price} by Fawran': '{price} عبر فورا',
  'Paid. {plan} is on.': 'تم الدفع. {plan} مفعّلة.',
  '{name} can see it in the Sanad RSA app now. Package discounts work on this car from today.':
      'يمكن لـ {name} رؤيتها في تطبيق سند الآن. خصومات الباقة سارية على هذه السيارة من اليوم.',
  'Package': 'الباقة',
  'Reference': 'المرجع',
  'Valid until': 'سارية حتى',
  'Sale number': 'رقم البيع',
  '{price} was added to your cash balance. Hand it in at settlement.':
      'أُضيف {price} إلى رصيدك النقدي. سلّمه عند التسوية.',
  'Not paid: the offer was cancelled before it was paid. Nothing was switched on.':
      'لم يُدفع: أُلغي العرض قبل الدفع. لم يُفعّل شيء.',
  'Finance did not receive the Fawran transfer. Nothing was switched on.':
      'لم تستلم المالية تحويل فورا. لم يُفعّل شيء.',
  'Finance did not receive the Fawran transfer: {note}':
      'لم تستلم المالية تحويل فورا: {note}',
  'The customer paid, but the car already had a package of this kind. The payment is being refunded.':
      'دفع العميل، لكن للسيارة باقة من هذا النوع بالفعل. يجري استرداد المبلغ.',
  'This package was cancelled.': 'أُلغيت هذه الباقة.',
  '{name} can see it after signing in to the Sanad RSA app with this number. Package discounts work on this car from today.':
      'يمكن لـ {name} رؤيتها بعد تسجيل الدخول إلى تطبيق سند بهذا الرقم. خصومات الباقة سارية على هذه السيارة من اليوم.',
  'You cancelled the offer. Nothing was switched on.':
      'ألغيت العرض. لم يُفعّل شيء.',
  'Tick the box once the customer has paid you the cash.':
      'ضع علامة في المربع بعد أن يدفع لك العميل نقدًا.',
  'e.g. {example}': 'مثلًا {example}',
};
