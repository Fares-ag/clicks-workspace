// The screens rendered by arabic_screens_test.dart, built the way the router
// builds them, with representative data.
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/components/app_button.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/activity/activity_details_screen.dart';
import 'package:clicks_user/features/activity/activity_screen.dart';
import 'package:clicks_user/features/activity/cubit/activity_cubit.dart';
import 'package:clicks_user/features/activity/models/activity_repos.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/features/home/home_screen.dart';
import 'package:clicks_user/features/inspection/free_inspection_api.dart';
import 'package:clicks_user/features/inspection/free_inspection_sheet.dart';
import 'package:clicks_user/features/home/rating_bottom_sheet.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/my_cars/models/car_response_model.dart';
import 'package:clicks_user/features/services/booking_time_picker.dart';
import 'package:clicks_user/features/services/service_location_sheet.dart';
import 'package:clicks_user/features/services/service_request_sheet.dart';
import 'package:clicks_user/features/activity/models/job_history_response.dart';
import 'package:clicks_user/features/auth/forget_password/ui/cubit/forget_password_cubit.dart';
import 'package:clicks_user/features/auth/forget_password/ui/view/forget_password_screen.dart';
import 'package:clicks_user/features/auth/login/ui/cubit/login_cubit.dart';
import 'package:clicks_user/features/auth/login/ui/view/login_screen.dart';
import 'package:clicks_user/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_user/features/auth/register/ui/view/register_screen.dart';
import 'package:clicks_user/features/home/finding_technician_screen.dart';
import 'package:clicks_user/features/home/inspection_fee.dart';
import 'package:clicks_user/features/home/in_call_screen.dart';
import 'package:clicks_user/features/home/job_in_progress_screen.dart';
import 'package:clicks_user/features/home/payment_hold_screen.dart';
import 'package:clicks_user/features/home/technician_tracking_screen.dart';
import 'package:clicks_user/features/home/timer_sos_screen.dart';
import 'package:clicks_user/features/language/change_language_screen.dart';
import 'package:clicks_user/features/main/ui/cubit/home_cubit.dart';
import 'package:clicks_user/features/main/ui/view/main_screen.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_hub_screen.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:clicks_user/features/membership/membership_plans_screen.dart';
import 'package:clicks_user/features/membership/membership_review_screen.dart';
import 'package:clicks_user/features/home/skipcash_checkout_screen.dart';
import 'package:clicks_user/features/my_cars/my_cars_screen.dart';
import 'package:clicks_user/features/activity/widgets/contact_support_sheet.dart';
import 'package:clicks_user/features/notifications/cubit/notifications_cubit.dart';
import 'package:clicks_user/features/notifications/models/notification_model.dart';
import 'package:clicks_user/features/notifications/notifications_screen.dart';
import 'package:clicks_user/features/settings/ui/view/privacy_policy_screen.dart';
import 'package:clicks_user/features/settings/ui/view/settings_screen.dart';
import 'package:clicks_user/features/settings/ui/view/terms_conditions_screen.dart';
import 'package:clicks_user/features/payment_cards/payment_cards_screen.dart';
import 'package:clicks_user/features/payment_cards/saved_cards.dart';
import 'package:clicks_user/features/services/service_waiting_screen.dart';
import 'package:clicks_user/features/settings/ui/view/change_password_screen.dart';
import 'package:clicks_user/features/settings/ui/view/contact_us_screen.dart';
import 'package:clicks_user/features/settings/ui/view/edit_profile_screen.dart';
import 'package:clicks_user/features/settings/ui/view/faqs_screen.dart';
import 'package:clicks_user/features/settings/ui/view/my_requests_screen.dart';
import 'package:clicks_user/features/welcome/ui/welcome_screen.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/features/market/market_switch.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';

class ShotScreen {
  const ShotScreen(this.name, this.build, {this.after, this.pushed = false});

  final String name;
  final Widget Function(BuildContext context) build;

  /// Something to do once the screen is up (switch tab, open a sheet).
  final Future<void> Function(WidgetTester tester)? after;

  /// True for a screen the app opens on top of another one, so its header
  /// shows the back arrow as it does in the app.
  final bool pushed;
}

const _phone = '+974 5512 3456';

/// Sample saved cards (made-up numbers).
const _sampleCards = [
  SavedCard(id: 'c1', brand: 'visa', last4: '1111', expiry: '03/2031'),
  SavedCard(id: 'c2', brand: 'mastercard', last4: '4444', expiry: '11/2028'),
  SavedCard(id: 'c3', brand: 'visa', last4: '0002', expiry: '01/2024', expired: true),
];

/// The sample technician's picture. The harness answers this address with
/// test_visual/technician.jpg (a generated portrait, not a real person).
const technicianPhotoUrl = 'https://harness.invalid/technician.jpg';

/// The language being rendered; set by the harness before any screen builds.
/// The people on the screens are named in that language.
String shotLocale = 'en';
bool get _ar => shotLocale == 'ar';
String get customerFirstName => _ar ? 'أحمد' : 'Ahmed';
String get customerLastName => _ar ? 'محمد' : 'Mohamed';
String get technicianFirstName => _ar ? 'خالد' : 'Khalid';
String get technicianLastName => _ar ? 'حسن' : 'Hassan';
String get technicianName => '$technicianFirstName $technicianLastName';

Future<void> Function(WidgetTester) _tab(int index) => (tester) async {
      final context = tester.element(find.byType(MainScreen));
      context.read<HomeCubit>().changeBottomNavIndex(index);
    };

JobDto _job(String status, {Map<String, dynamic>? fee}) => JobDto.fromJson({
      if (fee != null) 'inspection_fee': fee,
      '_id': '6af6fea823056263b0d66d9d',
      'job_reference': 'CLK-26-0147',
      'job_status': status,
      'jobType': 'Tire Change',
      'issue': 'Tire Change',
      'location': 'Al Nasr Tower B, Doha',
      'dateTime': '2026-11-13T14:30:00.000Z',
      'createdAt': '2026-11-13T14:30:00.000Z',
      'price': 150,
      'payment_status': 'unpaid',
      'vehicleMake': 'Audi',
      'vehicleModel': 'A6',
      'vehicleYear': 2016,
      'licensePlate': '129874',
      'assignedTechnician': {
        'firstName': technicianFirstName,
        'lastName': technicianLastName,
        'phone': _phone,
        'profilePicture': technicianPhotoUrl,
      },
    });

/// An activity list that already holds jobs (the real one loads them).
class _SeededActivityCubit extends ActivityCubit {
  _SeededActivityCubit() : super(ActivityRepository()) {
    emit(
      ActivitySuccess(
        [
          _job('en_route'),
          _job('in_progress'),
          _job('completed'),
          _job('cancelled'),
        ],
        // A booking still waiting for a technician: listed first.
        pendingBookings: [
          {
            'id': 'booking1',
            'status': 'pending',
            'service_type': 'Car Wash - Full',
            'scheduled_for': DateTime(2026, 11, 26, 16, 30).toUtc().toIso8601String(),
            'vehicle': {'id': 'car1', 'make': 'Audi', 'model': 'A6', 'plate': '129874'},
            'location': {'address': _ar ? 'اللؤلؤة، الدوحة' : 'The Pearl, Doha'},
          },
        ],
      ),
    );
  }

  @override
  Future<void> loadHistory() async {}

  @override
  Future<void> refresh() async {}
}

List<CarResponseModel> _cars() => [
      CarResponseModel.fromJson({
        '_id': 'car1',
        'vehicle_make': {'_id': 'm1', 'makeName': 'Audi'},
        'vehicle_model': {'_id': 'mo1', 'modelName': 'A6'},
        'year': 2016,
        'plate_number': '129874',
        'color': 'Black',
      }),
      CarResponseModel.fromJson({
        '_id': 'car2',
        'vehicle_make': {'_id': 'm2', 'makeName': 'Toyota'},
        'vehicle_model': {'_id': 'mo2', 'modelName': 'Land Cruiser'},
        'year': 2022,
        'plate_number': '55210',
        'color': 'White',
      }),
    ];

/// Puts cars into the shared cubit after the screen's own (failing) load.
Future<void> _seedCars(WidgetTester tester, Type screen) async {
  final context = tester.element(find.byType(screen).first);
  final cubit = context.read<MyCarsCubit>();
  cubit.cars = _cars();
  // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
  cubit.emit(SuccessGetMyCarsState());
}

/// Inbox rows as the API sends them: English at the top level, Arabic in data.
List<NotificationModel> _notifications() => [
      for (final n in [
        ['technician_assigned', 'Technician assigned', '$technicianName has been assigned to your request.', 'تم تعيين فني', 'تم تعيين $technicianName لطلبك.', false],
        ['en_route', 'On the way', 'Your technician is heading to your location.', 'في الطريق', 'الفني في طريقه إلى موقعك.', false],
        ['payment_received', 'Payment received', 'Payment of QAR 187.50 confirmed. Thank you!', 'تم استلام الدفع', 'تم تأكيد دفع 187.50 ر.ق. شكراً لك!', true],
        ['support_ticket_reply', 'Reply on ticket CU-000123', 'Thanks, we have refunded the difference.', 'رد على طلبك', 'رد فريق دعم كليكس على طلبك.', true],
      ])
        NotificationModel.fromJson({
          '_id': 'n${n[0]}',
          'customer_id': 'c1',
          'title': n[1],
          'message': n[2],
          'type': n[0],
          'read': n[5],
          'createdAt': '2026-11-13T14:30:00.000Z',
          'data': {'title_ar': n[3], 'body_ar': n[4], 'job_id': 'job1'},
        }),
    ];

DateTime _inspectionTime({int days = 3, int hour = 10}) {
  final day = DateTime.now().add(Duration(days: days));
  return DateTime(day.year, day.month, day.day, hour);
}

/// The free inspection as the server sends it on the Home session.
Map<String, dynamic> _inspection({
  String status = 'proposed',
  DateTime? requested,
}) =>
    {
      'id': 'insp1',
      'status': status,
      'service_type': 'Free Inspection',
      'proposed_for': _inspectionTime().toUtc().toIso8601String(),
      'time_passed': false,
      'note': _ar
          ? 'نفحص البطارية والإطارات والفرامل والسوائل. نحو 30 دقيقة.'
          : 'We check the battery, tyres, brakes and fluids. About 30 minutes.',
      'vehicle': {'id': 'car1', 'make': 'Audi', 'model': 'A6', 'plate': '129874'},
      'requested_for': requested?.toUtc().toIso8601String(),
      'requested_note': '',
    };

/// Where a sample booking should happen.
BookingPlace _place({bool pinned = false}) => BookingPlace(
      latitude: 25.2769,
      longitude: 51.4840,
      address: _ar ? 'شارع 840، الوعب، الدوحة' : 'Street 840, Al Waab, Doha',
      pinned: pinned,
    );

Future<void> Function(WidgetTester) _sheet(
  Future<void> Function(BuildContext context) open,
) =>
    (tester) async {
      final context = tester.element(find.byType(Scaffold).first);
      // ignore: unawaited_futures
      open(context);
      await tester.pump(const Duration(milliseconds: 500));
    };

/// The server's answer to sign-up for a number that has an account.
class _AlreadyRegistered implements HttpClientAdapter {
  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    if (!options.path.contains('otp/send')) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'no network in the screenshot harness',
      );
    }
    return ResponseBody.fromString(
      '{"code":"PHONE_ALREADY_REGISTERED","error":"This phone number is already registered"}',
      409,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

/// Sample packages of two kinds, and what a customer who holds two of them
/// sees. The names and prices are examples, not a price list.
MembershipState _packagesState() {
  const fullWash = ['Car Wash - Full'];
  final plans = [
    MembershipPlan(
      id: 'aaaaaaaaaaaaaaaaaaaaaaa1',
      code: 'plus',
      nameEn: 'Weekly Wash',
      nameAr: 'غسيل أسبوعي',
      category: 'wash',
      descriptionEn: 'Three full washes every week and a polish once a month.',
      descriptionAr: 'ثلاث غسلات كاملة كل أسبوع وتلميع مرة في الشهر.',
      discountPercent: 10,
      eligibleServiceTypes: const [],
      intervals: const [
        MembershipPlanInterval(
          interval: 'month',
          durationMonths: 1,
          priceQar: 249,
          included: [
            MembershipIncluded(serviceTypes: fullWash, quota: 3, bucket: 'wash', per: 'week'),
            MembershipIncluded(
              serviceTypes: ['Car Wash - Full Polish'],
              quota: 1,
              bucket: 'polish',
              per: 'month',
            ),
          ],
        ),
      ],
    ),
    MembershipPlan(
      id: 'aaaaaaaaaaaaaaaaaaaaaaa2',
      code: 'wash-lite',
      nameEn: 'Wash Lite',
      nameAr: 'غسيل خفيف',
      category: 'wash',
      descriptionEn: 'One exterior wash every week.',
      descriptionAr: 'غسلة خارجية واحدة كل أسبوع.',
      discountPercent: 0,
      eligibleServiceTypes: const [],
      intervals: const [
        MembershipPlanInterval(
          interval: 'month',
          durationMonths: 1,
          priceQar: 99,
          included: [
            MembershipIncluded(
              serviceTypes: ['Car Wash - Exterior'],
              quota: 1,
              bucket: 'wash',
              per: 'week',
            ),
          ],
        ),
      ],
    ),
    MembershipPlan(
      id: 'aaaaaaaaaaaaaaaaaaaaaaa3',
      code: 'care',
      nameEn: 'Care',
      nameAr: 'عناية',
      category: 'maintenance',
      descriptionEn: 'An oil change and a battery check-up, with a discount on other services.',
      descriptionAr: 'تغيير زيت وفحص للبطارية مع خصم على الخدمات الأخرى.',
      discountPercent: 15,
      eligibleServiceTypes: const ['Battery Change', 'Tyre Change'],
      intervals: const [
        MembershipPlanInterval(
          interval: 'month',
          durationMonths: 1,
          priceQar: 149,
          included: [
            MembershipIncluded(serviceTypes: ['Oil Change'], quota: 1, bucket: 'oil'),
          ],
        ),
      ],
    ),
  ];
  final in4Days = DateTime(2026, 11, 25);
  final nextMonth = DateTime(2026, 12, 18);
  return MembershipState(
    enabled: true,
    skipcashEnabled: true,
    // Packages bought by card renew by themselves.
    autoRenew: true,
    categories: const [
      MembershipCategory(code: 'wash', nameEn: 'Car wash', nameAr: 'غسيل السيارة'),
      MembershipCategory(code: 'maintenance', nameEn: 'Maintenance', nameAr: 'الصيانة'),
    ],
    plans: plans,
    mine: [
      CustomerMembership(
        id: 'sub1',
        status: 'active',
        interval: 'month',
        planCode: 'wash',
        planName: _ar ? 'غسيل أسبوعي' : 'Weekly Wash',
        category: 'wash',
        priceQar: 249,
        discountPercent: 10,
        included: plans[0].intervals[0].included,
        eligibleServiceTypes: const [],
        usage: const [],
        allowances: [
          MembershipAllowance(
            serviceTypes: fullWash,
            key: 'wash',
            quota: 3,
            per: 'week',
            used: 1,
            remaining: 2,
            resetsAt: in4Days,
          ),
          MembershipAllowance(
            serviceTypes: const ['Car Wash - Full Polish'],
            key: 'polish',
            quota: 1,
            per: 'month',
            used: 0,
            remaining: 1,
            resetsAt: null,
          ),
        ],
        endDate: nextMonth.toIso8601String(),
        vehicleName: 'Audi A6',
        vehiclePlate: '129874',
        autoRenew: true,
      ),
      CustomerMembership(
        id: 'sub2',
        status: 'active',
        interval: 'month',
        planCode: 'care',
        planName: _ar ? 'عناية' : 'Care',
        category: 'maintenance',
        priceQar: 149,
        discountPercent: 15,
        included: plans[2].intervals[0].included,
        eligibleServiceTypes: const ['Battery Change', 'Tyre Change'],
        usage: const [],
        allowances: const [
          MembershipAllowance(
            serviceTypes: ['Oil Change'],
            key: 'oil',
            quota: 1,
            per: 'period',
            used: 1,
            remaining: 0,
          ),
        ],
        endDate: nextMonth.toIso8601String(),
        vehicleName: 'Audi A6',
        vehiclePlate: '129874',
        cancelAtPeriodEnd: true,
      ),
    ],
  );
}

Future<void> _seedPackages(WidgetTester tester, Type screen) async {
  final context = tester.element(find.byType(screen).first);
  // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
  context.read<MembershipCubit>().emit(_packagesState());
  await tester.pump(const Duration(milliseconds: 300));
}

final List<ShotScreen> screens = [
  // A request waiting for the SOS inspection fee, and one whose time ran out.
  ShotScreen(
    'fee_due',
    (_) => FindingTechnicianScreen(
      args: FindingTechnicianArgs(
        jobId: 'job1',
        jobReference: 'CLK-26-0147',
        fee: InspectionFee(
          status: 'due',
          amount: 100,
          dueUntil: DateTime.now().add(const Duration(minutes: 9, seconds: 5)),
        ),
      ),
    ),
  ),
  ShotScreen(
    'fee_expired',
    (_) => const FindingTechnicianScreen(
      args: FindingTechnicianArgs(
        jobId: 'job1',
        jobReference: 'CLK-26-0147',
        fee: InspectionFee(status: 'expired', amount: 100),
      ),
    ),
  ),
  // Packages: browsing by kind, one kind chosen, and "my packages".
  ShotScreen(
    'packages_browse',
    (_) => const MembershipPlansScreen(),
    pushed: true,
    after: (tester) => _seedPackages(tester, MembershipPlansScreen),
  ),
  // The second card after one swipe (the swipe runs the other way in Arabic).
  ShotScreen(
    'packages_swiped',
    (_) => const MembershipPlansScreen(),
    pushed: true,
    after: (tester) async {
      await _seedPackages(tester, MembershipPlansScreen);
      await tester.drag(find.byType(PageView), Offset(_ar ? 300 : -300, 0));
      await tester.pump(const Duration(milliseconds: 600));
      await tester.pump(const Duration(milliseconds: 600));
    },
  ),
  ShotScreen(
    'packages_maintenance',
    (_) => const MembershipPlansScreen(),
    pushed: true,
    after: (tester) async {
      await _seedPackages(tester, MembershipPlansScreen);
      await tester.tap(find.text(_ar ? 'الصيانة' : 'Maintenance'));
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  // The card page the customer lands on after "Pay with SkipCash": our summary
  // at the top, SkipCash's own page below (not drawn here: it is theirs).
  ShotScreen(
    'skipcash_checkout',
    (_) => SkipcashCheckoutScreen(
      args: SkipcashCheckoutArgs(
        jobId: '',
        payUrl: 'https://sandbox.skipcash.app/pay',
        returnUrl: '',
        checkPaid: () async => false,
        summaryTitle: _ar ? 'الباقة: غسيل أسبوعي' : 'Package: Weekly Wash',
        summarySubtitle: _ar ? 'ستدفع بالبطاقة عبر SkipCash.' : 'You pay by card through SkipCash.',
        summaryAmount: _ar ? 'ر.ق ٢٤٩' : 'QAR 249',
      ),
    ),
    pushed: true,
  ),
  // The step before payment: what is charged, how often, how to stop it.
  ShotScreen(
    'packages_review',
    (_) => const MembershipReviewScreen(
      args: MembershipReviewArgs(
        planId: 'aaaaaaaaaaaaaaaaaaaaaaa1',
        interval: 'month',
      ),
    ),
    pushed: true,
    after: (tester) async {
      await _seedPackages(tester, MembershipReviewScreen);
      await _seedCars(tester, MembershipReviewScreen);
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  // Cancelling a package that renews: the dialog names the last day.
  ShotScreen(
    'packages_cancel',
    (_) => const MembershipHubScreen(),
    pushed: true,
    after: (tester) async {
      await _seedPackages(tester, MembershipHubScreen);
      await tester.tap(find.text(_ar ? 'إلغاء الباقة' : 'Cancel package').first);
      await tester.pump(const Duration(milliseconds: 400));
    },
  ),
  ShotScreen(
    'packages_mine',
    (_) => const MembershipHubScreen(),
    pushed: true,
    after: (tester) => _seedPackages(tester, MembershipHubScreen),
  ),
  ShotScreen(
    'services_packages',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(MainScreen));
      context.read<HomeCubit>().changeBottomNavIndex(2);
      await tester.pump(const Duration(milliseconds: 300));
      await _seedPackages(tester, MainScreen);
    },
  ),

  ShotScreen('welcome', (_) => WelcomeScreen()),
  // Sign in opens on the number: a code by text message is the first way in.
  ShotScreen(
    'login',
    (_) => BlocProvider(create: (_) => LoginCubit(), child: const LoginScreen()),
  ),
  // "Send code" tapped with nothing typed: the number shows its error line.
  ShotScreen(
    'login_errors',
    (_) => BlocProvider(create: (_) => LoginCubit(), child: const LoginScreen()),
    after: (tester) async {
      await tester.tap(find.byType(AppButton).first);
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  // The six boxes, after the code was sent.
  ShotScreen(
    'login_code',
    (_) => BlocProvider<LoginCubit>(
      create: (_) => _CodeSentLoginCubit(),
      child: const LoginScreen(),
    ),
    after: (tester) async {
      final cubit = BlocProvider.of<LoginCubit>(
        tester.element(find.byType(LoginScreen)),
      ) as _CodeSentLoginCubit;
      cubit.showBoxes();
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  // The fallback: number and password.
  ShotScreen(
    'login_password',
    (_) => BlocProvider(create: (_) => LoginCubit(), child: const LoginScreen()),
    after: (tester) async {
      tester
          .widget<InkWell>(find.byKey(const ValueKey('login-use-password')))
          .onTap!();
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  ShotScreen(
    'register',
    (_) => BlocProvider(create: (_) => RegisterCubit(), child: RegisterScreen()),
  ),
  ShotScreen(
    'forgot_password',
    (_) => BlocProvider(
      create: (_) => ForgetPasswordCubit(),
      child: ForgetPasswordScreen(),
    ),
  ),
  ShotScreen('home', (_) => const MainScreen()),
  // The free inspection our team offered, waiting on Home for an answer.
  ShotScreen(
    'home_free_inspection',
    (_) => const MainScreen(),
    after: (tester) async {
      // ignore: invalid_use_of_visible_for_testing_member
      SessionSync.instance.pushForTest({'free_inspection': _inspection()});
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  // The customer asked for another time and is waiting for the team.
  ShotScreen(
    'home_free_inspection_requested',
    (_) => const MainScreen(),
    after: (tester) async {
      // ignore: invalid_use_of_visible_for_testing_member
      SessionSync.instance.pushForTest({
        'free_inspection': _inspection(
          status: 'time_requested',
          requested: _inspectionTime(days: 4, hour: 17),
        ),
      });
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  // Confirming it: the time, a note from the team, the place and the car.
  ShotScreen(
    'sheet_free_inspection',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(HomeScreen));
      // ignore: unawaited_futures
      openFreeInspectionSheet(
        context,
        FreeInspectionOffer.fromJson(_inspection())!,
        initialPlace: _place(),
      );
      await tester.pump(const Duration(milliseconds: 500));
      await _seedCars(tester, HomeScreen);
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  ShotScreen('activity', (_) => const MainScreen(), after: _tab(1)),
  ShotScreen('services', (_) => const MainScreen(), after: _tab(2)),
  // The admin's list (App Settings): an added service first, without a
  // photo, one built-in renamed, one switched off.
  ShotScreen(
    'services_admin',
    (_) {
      // Before the tabs are built: the Services tab reads the list once.
      Map<String, Object?> row(String type, String en, String ar,
              {String group = 'maintenance',
              String descEn = '',
              String descAr = '',
              bool enabled = true,
              bool custom = false}) =>
          {
            'type': type,
            'enabled': enabled,
            'allow_now': true,
            'group': group,
            'name_en': en,
            'name_ar': ar,
            'desc_en': descEn,
            'desc_ar': descAr,
            'photo_url': null,
            'custom': custom,
          };
      PublicConfig.applyServiceBooking({
        'services': [
          row('Windscreen Repair', 'Windscreen Repair', 'إصلاح الزجاج الأمامي',
              group: 'other',
              descEn: 'Chips and cracks fixed where you are',
              descAr: 'إصلاح الشقوق في مكانك',
              custom: true),
          row('Oil Change', 'Oil Service', 'خدمة الزيت',
              descEn: 'Oil and filter, at your door',
              descAr: 'زيت وفلتر عند باب منزلك'),
          row('Battery Change', 'Battery Change', 'تغيير البطارية',
              enabled: false),
          row('Punctured Tyre Repair', 'Puncture Repair', 'بنشر',
              descEn: 'Fix a punctured tire on the spot',
              descAr: 'إصلاح الإطار المثقوب في مكانك'),
          row('Car Wash - Full', 'Car Wash - Full', 'غسيل السيارة - كامل',
              group: 'wash',
              descEn: 'Inside and out',
              descAr: 'من الداخل والخارج'),
        ],
      });
      return const MainScreen();
    },
    after: _tab(2),
  ),
  // A member: covered services say so on their tile.
  ShotScreen(
    'services_member',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(MainScreen));
      // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
      context.read<MembershipCubit>().emit(
            MembershipState(
              enabled: true,
              plans: defaultMembershipPlans,
              mine: [
                CustomerMembership(
                  id: 'sub1',
                  status: 'active',
                  interval: 'month',
                  planCode: 'plus',
                  planName: _ar ? 'بلس' : 'Plus',
                  priceQar: 39,
                  discountPercent: 15,
                  included: defaultMembershipPlans[1].intervals[0].included,
                  eligibleServiceTypes:
                      defaultMembershipPlans[1].eligibleServiceTypes,
                  usage: const [],
                ),
              ],
            ),
          );
      context.read<HomeCubit>().changeBottomNavIndex(2);
    },
  ),
  // One tap on a service opens its booking sheet.
  ShotScreen(
    'services_tap',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(MainScreen));
      context.read<HomeCubit>().changeBottomNavIndex(2);
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(find.text('services.oil_change'.tr()));
      await tester.pump(const Duration(milliseconds: 500));
      await _seedCars(tester, MainScreen);
    },
  ),
  // The list narrowed to one group with the chips at the top.
  ShotScreen(
    'services_filter',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(MainScreen));
      context.read<HomeCubit>().changeBottomNavIndex(2);
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(find.text('services.group_wash'.tr()));
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  // Further down the full list.
  ShotScreen(
    'services_scroll',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(MainScreen));
      context.read<HomeCubit>().changeBottomNavIndex(2);
      await tester.pump(const Duration(milliseconds: 300));
      await tester.drag(
        find.text('services.oil_change'.tr()),
        const Offset(0, -900),
      );
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  ShotScreen('settings', (_) => const MainScreen(), after: _tab(3)),
  ShotScreen('sos_waiting', (_) => const TimerSosScreen()),
  ShotScreen('in_call', (_) => InCallWithDispatcherScreen()),
  ShotScreen(
    'finding_technician',
    (_) => const FindingTechnicianScreen(
      args: FindingTechnicianArgs(jobId: 'job1', jobReference: 'CLK-26-0147'),
    ),
  ),
  ShotScreen(
    'tracking',
    (_) => TechnicianTrackingScreen(
      args: TrackingArgs(
        jobId: '6af6fea823056263b0d66d9d',
        techInfo: {
          'name': technicianName,
          'phone': _phone,
          'photo': technicianPhotoUrl,
          'rating': 4.8,
        },
        customerLat: 25.2854,
        customerLng: 51.531,
        initialPhase: 'en_route',
        techLat: 25.29,
        techLng: 51.52,
      ),
    ),
  ),
  // A technician has just been assigned: name, number and the map, before
  // they set off (so no arrival estimate is shown).
  ShotScreen(
    'tracking_assigned',
    (_) => TechnicianTrackingScreen(
      args: TrackingArgs(
        jobId: '6af6fea823056263b0d66d9d',
        techInfo: {
          'name': technicianName,
          'phone': _phone,
          'photo': technicianPhotoUrl,
          'rating': 4.8,
        },
        customerLat: 25.2854,
        customerLng: 51.531,
        initialPhase: 'assigned',
        techLat: 25.31,
        techLng: 51.49,
      ),
    ),
  ),
  ShotScreen(
    'job_in_progress',
    (_) => JobInProgressScreen(
      args: JobProgressArgs(
        userName: customerFirstName,
        bannerTitle: 'home.job_in_progress'.tr(),
        bannerBody: 'job_progress.banner_body'.tr(),
        jobId: '6af6fea823056263b0d66d9d',
        jobReference: 'CLK-26-0147',
        statusPillText: 'job_status.in_progress'.tr(),
        technicianName: technicianName,
        technicianPhone: _phone,
        technicianAvatarUrl: technicianPhotoUrl,
        vehicleName: 'Audi A6 2016',
        vehicleCode: '129874',
        price: 150,
        paymentStatus: 'unpaid',
        onCallDispatch: () {},
        onCallTechnician: () {},
      ),
    ),
  ),
  ShotScreen(
    'payment_hold',
    (_) => const PaymentHoldScreen(
      args: PaymentHoldArgs(
        jobId: '6af6fea823056263b0d66d9d',
        jobReference: 'CLK-26-0147',
        price: 150,
      ),
    ),
  ),
  ShotScreen(
    'service_waiting',
    (_) => ServiceWaitingScreen(
      args: ServiceWaitingArgs(
        requestId: 'sr1',
        serviceType: 'Battery Change',
        timing: 'scheduled',
        scheduledFor: DateTime(2026, 11, 15, 14, 30),
        address: _place().address,
      ),
    ),
  ),
  // The sheet a customer gets after "Change time" on that screen, with two
  // times already full.
  ShotScreen(
    'sheet_change_time',
    (_) => const MainScreen(),
    after: _sheet((context) {
      final day = DateTime.now().add(const Duration(days: 1));
      DateTime at(int hour, [int minute = 0]) =>
          DateTime(day.year, day.month, day.day, hour, minute);
      return showBookingTimeSheet(
        context,
        initial: at(10),
        fullSlots: {at(8), at(9, 30)},
      );
    }),
  ),
  // The booking sheet with everything filled in: a chosen place, a note
  // and two photos.
  ShotScreen(
    'sheet_booking_full',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(HomeScreen));
      // ignore: unawaited_futures
      openServiceRequestBottomSheet(
        context,
        serviceType: 'Tyre Change',
        serviceLabel: 'services.tire_change'.tr(),
        initialPlace: _place(pinned: true),
        initialPhotos: const [
          'assets/images/service_tyre.jpg',
          'assets/images/service_breakdown.jpg',
        ],
      );
      await tester.pump(const Duration(milliseconds: 500));
      await _seedCars(tester, HomeScreen);
      await tester.pump(const Duration(milliseconds: 200));
      await tester.enterText(
        find.byType(TextField).first,
        _ar ? 'فيلا 12' : 'Villa 12',
      );
      await tester.enterText(
        find.byType(TextField).last,
        _ar ? 'مقاس الإطار 265/65 R17' : 'Tire size 265/65 R17',
      );
      await tester.pump(const Duration(milliseconds: 200));
      final scrollable = find
          .descendant(
            of: find.byType(BottomSheet),
            matching: find.byType(Scrollable),
          )
          .first;
      final position = tester.state<ScrollableState>(scrollable).position;
      position.jumpTo(position.maxScrollExtent);
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  // A service that is only booked for a chosen time: no "Now", and two
  // times shown as full.
  ShotScreen(
    'sheet_booking_schedule_only',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(HomeScreen));
      final day = DateTime.now().add(const Duration(days: 1));
      DateTime at(int hour, [int minute = 0]) =>
          DateTime(day.year, day.month, day.day, hour, minute);
      // ignore: unawaited_futures
      openServiceRequestBottomSheet(
        context,
        serviceType: 'Car Tinting',
        serviceLabel: 'services.car_tinting'.tr(),
        initialPlace: _place(),
        fullSlots: {at(8), at(9, 30)},
      );
      await tester.pump(const Duration(milliseconds: 500));
      await _seedCars(tester, HomeScreen);
      await tester.pump(const Duration(milliseconds: 200));
      await tester.tap(find.text('services.tomorrow'.tr()));
      await tester.pump(const Duration(milliseconds: 400));
    },
  ),
  ShotScreen('activity_details', (_) => ActivityDetailsPage(job: _job('completed'))),
  // A past job whose inspection fee was paid by card: the fee and its receipt.
  ShotScreen(
    'activity_details_fee',
    (_) => ActivityDetailsPage(
      job: _job('completed', fee: {'status': 'paid', 'amount': 100, 'receipt': true}),
    ),
    pushed: true,
    after: (tester) async {
      await tester.ensureVisible(find.byKey(const Key('fee_receipt_button')));
      await tester.pump(const Duration(milliseconds: 400));
    },
  ),
  // Settings > Payment cards: cards kept on SkipCash's page, one expired.
  ShotScreen(
    'payment_cards',
    (_) => PaymentCardsScreen(
      load: () async => _sampleCards,
      remove: (_) async => _sampleCards,
    ),
    pushed: true,
  ),
  ShotScreen(
    'payment_cards_empty',
    (_) => PaymentCardsScreen(load: () async => const []),
    pushed: true,
  ),
  // Pressing Pay with a saved card on file: how would you like to pay?
  ShotScreen(
    'payment_choice',
    (_) => const Scaffold(backgroundColor: Color(0xFFF5F5F5)),
    after: (tester) async {
      final context = tester.element(find.byType(Scaffold));
      showPaymentChoiceSheet(
        context,
        _sampleCards.where((c) => !c.expired).toList(),
      );
      await tester.pump(const Duration(milliseconds: 600));
    },
  ),
  ShotScreen('my_cars', (_) => MyCarsScreen()),
  ShotScreen(
    'my_cars_list',
    (_) => MyCarsScreen(),
    after: (tester) => _seedCars(tester, MyCarsScreen),
  ),
  ShotScreen(
    'activity_list',
    (_) => BlocProvider<ActivityCubit>(
      create: (_) => _SeededActivityCubit(),
      child: const ActivityScreen(),
    ),
  ),
  ShotScreen(
    'sheet_vehicle',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(HomeScreen));
      // ignore: unawaited_futures
      openConfirmVehicleBottomSheet(context, null, isEmergency: true);
      await tester.pump(const Duration(milliseconds: 500));
      await _seedCars(tester, HomeScreen);
    },
  ),
  ShotScreen(
    'sheet_service_request',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(HomeScreen));
      // ignore: unawaited_futures
      openServiceRequestBottomSheet(
        context,
        serviceType: 'Battery Change',
        serviceLabel: 'services.battery_change'.tr(),
        initialPlace: _place(),
      );
      await tester.pump(const Duration(milliseconds: 500));
      await _seedCars(tester, HomeScreen);
    },
  ),
  ShotScreen(
    'sheet_cancel_sos',
    (_) => const TimerSosScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(TimerSosScreen));
      // ignore: unawaited_futures
      showCancelSOSSheet(context, isEmergency: true);
      await tester.pump(const Duration(milliseconds: 500));
    },
  ),
  ShotScreen(
    'sheet_rating',
    (_) => const Scaffold(body: SizedBox()),
    after: (tester) async {
      final context = tester.element(find.byType(Scaffold).first);
      // ignore: unawaited_futures
      showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (_) => RatingBottomSheet(
          technicianName: technicianName,
          technicianPhotoUrl: technicianPhotoUrl,
          jobId: 'job1',
          onSubmitted: () {},
          onSkipped: () {},
        ),
      );
      await tester.pump(const Duration(milliseconds: 500));
    },
  ),
  ShotScreen(
    'sheet_language',
    (_) => const Scaffold(body: SizedBox()),
    after: (tester) async {
      final context = tester.element(find.byType(Scaffold).first);
      // ignore: unawaited_futures
      showLanguageBottomSheet(context, selected: 'ar');
      await tester.pump(const Duration(milliseconds: 500));
    },
  ),
  ShotScreen(
    'sos_call_card',
    (_) => const TimerSosScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(TimerSosScreen));
      final cubit = context.read<SosCubit>();
      // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
      cubit.emit(SosStillConnecting(cubit.sosId ?? '', ''));
    },
  ),
  ShotScreen('notifications', (_) => NotificationsScreen()),
  ShotScreen(
    'notifications_list',
    (_) => const NotificationsScreen(),
    pushed: true,
    after: (tester) async {
      await tester.pump(const Duration(milliseconds: 300));
      final context = tester.element(find.byType(Scaffold).first);
      // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
      context.read<NotificationsCubit>().emit(
            NotificationsLoaded(notifications: _notifications(), unreadCount: 2),
          );
    },
  ),
  ShotScreen(
    'sheet_receipt',
    (_) => ActivityDetailsPage(job: _job('completed')),
    pushed: true,
    after: (tester) async {
      await tester.tap(find.text('activity_details.view_receipt'.tr()));
      await tester.pump(const Duration(milliseconds: 800));
      await tester.pump(const Duration(milliseconds: 800));
    },
  ),
  ShotScreen('terms', (_) => const TermsAndConditionsScreen()),
  ShotScreen('privacy_policy', (_) => const PrivacyPolicyScreen()),
  // Sign-up with a number that already has an account.
  ShotScreen(
    'register_exists',
    (_) => BlocProvider(create: (_) => RegisterCubit(), child: RegisterScreen()),
    after: (tester) async {
      final cubit =
          tester.element(find.byType(RegisterScreen)).read<RegisterCubit>();
      cubit.phoneController.text = '55512345';
      cubit.validateStepOne();
      // The harness has no network client; this one answers sign-up's code
      // request and fails everything else, as having none does.
      DioHelper.dio = Dio(BaseOptions(
        baseUrl: 'https://example.invalid',
        validateStatus: (s) => s != null && s < 600,
      ))
        ..httpClientAdapter = _AlreadyRegistered();
      await tester.runAsync(() => cubit.sendOtpToPhone());
      await tester.pump(const Duration(milliseconds: 300));
    },
  ),
  // The later steps of both flows: text runs further down the photo there.
  ShotScreen(
    'register_email',
    (_) => BlocProvider(create: (_) => RegisterCubit(), child: RegisterScreen()),
    after: (tester) async {
      tester.element(find.byType(RegisterScreen)).read<RegisterCubit>().changeStep(2);
    },
  ),
  ShotScreen(
    'register_details',
    (_) => BlocProvider(create: (_) => RegisterCubit(), child: RegisterScreen()),
    after: (tester) async {
      tester.element(find.byType(RegisterScreen)).read<RegisterCubit>().changeStep(3);
    },
  ),
  ShotScreen(
    'forgot_otp',
    (_) => BlocProvider(
      create: (_) => ForgetPasswordCubit(),
      child: ForgetPasswordScreen(),
    ),
    after: (tester) async {
      tester
          .element(find.byType(ForgetPasswordScreen))
          .read<ForgetPasswordCubit>()
          .changeOTPview();
    },
  ),
  ShotScreen(
    'forgot_new_password',
    (_) => BlocProvider(
      create: (_) => ForgetPasswordCubit(),
      child: ForgetPasswordScreen(),
    ),
    after: (tester) async {
      tester
          .element(find.byType(ForgetPasswordScreen))
          .read<ForgetPasswordCubit>()
          .changeStep(2);
    },
  ),
  ShotScreen(
    'register_otp',
    (_) => BlocProvider(create: (_) => RegisterCubit(), child: RegisterScreen()),
    after: (tester) async {
      final context = tester.element(find.byType(RegisterScreen));
      context.read<RegisterCubit>().changeOTPview();
    },
  ),
  ShotScreen(
    'settings_bottom',
    (_) => const MainScreen(),
    after: (tester) async {
      await _tab(3)(tester);
      await tester.pump(const Duration(milliseconds: 300));
      await tester.drag(find.byType(SingleChildScrollView).last, const Offset(0, -900));
    },
  ),
  ShotScreen(
    'sheet_logout',
    (_) => const Scaffold(body: SizedBox()),
    after: _sheet((context) async => showLogoutBottomSheet(context)),
  ),
  ShotScreen(
    'sheet_delete_account',
    (_) => const Scaffold(body: SizedBox()),
    after: _sheet((context) async => showDeleteAccountSheet(context, membershipWarning: true)),
  ),
  ShotScreen(
    'sheet_contact_support',
    (_) => const Scaffold(body: SizedBox()),
    after: _sheet(
      (context) async => showModalBottomSheet<bool>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (_) => const ContactSupportSheet(),
      ),
    ),
  ),
  ShotScreen(
    'sheet_service_schedule',
    (_) => const MainScreen(),
    after: (tester) async {
      final context = tester.element(find.byType(HomeScreen));
      // ignore: unawaited_futures
      openServiceRequestBottomSheet(
        context,
        serviceType: 'Battery Change',
        serviceLabel: 'services.battery_change'.tr(),
        initialPlace: _place(),
      );
      await tester.pump(const Duration(milliseconds: 500));
      await _seedCars(tester, HomeScreen);
      await tester.pump(const Duration(milliseconds: 200));
      await tester.tap(find.text('services.timing_schedule'.tr()));
      await tester.pump(const Duration(milliseconds: 400));
    },
  ),
  ShotScreen('membership_hub', (_) => const MembershipHubScreen()),
  ShotScreen('membership_plans', (_) => const MembershipPlansScreen()),
  ShotScreen('change_language', (_) => ChangeLanguageScreen()),
  ShotScreen('edit_profile', (_) => EditProfileScreen()),
  ShotScreen('change_password', (_) => ChangePasswordScreen()),
  ShotScreen('contact_us', (_) => ContactUsScreen()),
  ShotScreen('faqs', (_) => FaqScreen()),
  ShotScreen('my_requests', (_) => const MyRequestsScreen()),
  // ---- More than one country open (sample countries; today only Qatar is).
  ShotScreen(
    'market_switch_question',
    (_) {
      _sampleMarkets(current: 'QA');
      return const Scaffold(body: SizedBox());
    },
    after: _sheet((context) async => askToSwitchMarket(context, PublicConfig.markets[1])),
  ),
  // Settings shows which country the app is in; a tap looks at where the
  // phone is now (there is no list to choose from).
  ShotScreen(
    'market_settings',
    (_) {
      _sampleMarkets(current: 'EG');
      return const MainScreen();
    },
    after: (tester) async {
      await _tab(3)(tester);
      await tester.pump(const Duration(milliseconds: 300));
      await tester.drag(find.byType(SingleChildScrollView).last, const Offset(0, -520));
    },
  ),
  // The same package screens, with amounts in the country's own currency.
  ShotScreen(
    'market_packages_egypt',
    (_) {
      _sampleMarkets(current: 'EG');
      return const MembershipHubScreen();
    },
    pushed: true,
    after: (tester) => _seedPackages(tester, MembershipHubScreen),
  ),
];

/// A sign-in cubit that can be put straight onto the code boxes.
class _CodeSentLoginCubit extends LoginCubit {
  void showBoxes() {
    codePhone = '+97455123456';
    sentCode.sent(codePhone!);
    emit(LoginCodeSent(codePhone!, 1));
  }
}

/// Three sample countries, with the app in [current].
void _sampleMarkets({required String current}) {
  Map<String, dynamic> row(
    String code,
    String brand,
    String en,
    String ar,
    String currency,
    String calling,
    int length,
    String adapter,
  ) =>
      {
        'code': code,
        'brand_name': brand,
        'name': {'en': en, 'ar': ar},
        'currency': currency,
        'calling_code': calling,
        'national_length': {'min': length, 'max': length},
        'map_center': {'lat': 25.2854, 'lng': 51.531},
        'payment_adapter': adapter,
      };
  final all = [
    row('QA', 'Sanad RSA', 'Qatar', 'قطر', 'QAR', '+974', 8, 'skipcash'),
    row('EG', 'Sanad RSA', 'Egypt', 'مصر', 'EGP', '+20', 10, 'cash_only'),
    row('AE', 'Sanad RSA', 'United Arab Emirates', 'الإمارات', 'AED', '+971', 9, 'cash_only'),
  ];
  PublicConfig.applyMarkets({
    'market': all.firstWhere((m) => m['code'] == current),
    'markets': all,
  });
}
