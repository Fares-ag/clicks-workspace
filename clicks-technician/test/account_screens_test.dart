import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/features/settings/ui/view/language_screen.dart';
import 'package:clicks_technician/features/settings/ui/view/profile_edit_screen.dart';
import 'package:clicks_technician/features/splash/splash_screen.dart';
import 'package:clicks_technician/features/welcome/ui/cubit/welcome_cubit.dart';
import 'package:clicks_technician/features/welcome/ui/welcome_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

void main() {
  setUpAll(loadAppFont);

  group('Edit Profile', () {
    late FakeApi api;

    setUp(() async {
      api = FakeApi((_) => json(200, {'message': 'Profile updated successfully'}));
      await startFakeApi(api, token: 'tech-token');
    });

    Future<void> openProfile(WidgetTester tester) async {
      await open(
        tester,
        const ProfileEditScreen(
          profile: {
            'firstName': 'Ali',
            'lastName': 'Al-Thani',
            'email': 'ali@example.com',
            'phone': '+97455123456',
          },
        ),
      );
    }

    EditableText box(WidgetTester tester, int index) =>
        tester.widget<EditableText>(find.byType(EditableText).at(index));

    testWidgets('the phone number is shown but cannot be changed', (tester) async {
      await openProfile(tester);

      expect(box(tester, 3).controller.text, '+97455123456');
      expect(box(tester, 3).readOnly, isTrue);
      expect(find.text('To change your phone number, contact the office.'), findsOneWidget);
      // The other three are still editable.
      for (var i = 0; i < 3; i += 1) {
        expect(box(tester, i).readOnly, isFalse);
      }
    });

    testWidgets('saving sends the name and email, and no phone number', (tester) async {
      await openProfile(tester);
      await tester.enterText(find.byType(TextFormField).at(1), 'Al-Kuwari');

      await tester.tap(find.text('Save'));
      await settle(tester);
      await routeChange(tester);

      final sent = api.to(EndPoints.profile).single;
      expect(sent.method, 'PUT');
      expect(sent.data, {
        'firstName': 'Ali',
        'lastName': 'Al-Kuwari',
        'email': 'ali@example.com',
      });
      await closeMessages(tester);
    });
  });

  testWidgets('the Language screen offers English and Arabic, each in itself',
      (tester) async {
    await open(tester, const LanguageScreen());

    expect(find.text('English'), findsOneWidget);
    expect(find.text('العربية'), findsOneWidget);
    // Hindi was once listed and did nothing; a language is listed only when
    // the screens are written in it.
    expect(find.text('Hindi'), findsNothing);
    expect(find.text('The app is in English only for now.'), findsNothing);
    // The one the app is in is ticked.
    expect(find.byIcon(Icons.check_circle), findsOneWidget);
  });

  testWidgets('the start screen moves on at once, with no fixed wait', (tester) async {
    // A phone with nobody signed in.
    await startFakeApi(FakeApi((_) => json(200, {})));
    usePhoneScreen(tester);
    await tester.pumpWidget(
      testApp(
        home: const SplashScreen(),
        routes: {
          Routes.welcome: (_) => const Scaffold(body: Text('welcome screen')),
        },
      ),
    );
    // A frame for the start screen, a frame for the next screen to appear.
    // No time passes between them: it used to sit for 400 ms first.
    await tester.pump();
    await tester.pump();
    expect(find.text('welcome screen'), findsOneWidget);
    await routeChange(tester);
  });

  testWidgets('no "Got Location successfully" message on the way to sign-in', (tester) async {
    usePhoneScreen(tester);
    final cubit = WelcomeCubit();
    await tester.pumpWidget(
      testApp(
        home: BlocProvider.value(value: cubit, child: const WelcomeScreen()),
        routes: {
          Routes.login: (_) => const Scaffold(body: Text('sign-in screen')),
        },
      ),
    );

    cubit.skipLocation();
    await routeChange(tester);

    expect(find.text('sign-in screen'), findsOneWidget);
    expect(find.byType(SnackBar), findsNothing);
    expect(find.textContaining('Location'), findsNothing);
  });
}
