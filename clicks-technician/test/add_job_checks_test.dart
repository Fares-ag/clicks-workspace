// Add job, 1.2.21: every box says what is wrong with it.
//
// The owner's video of 21 Dec 2026: name, phone 55000801, make Porsche
// (picked from the list), model "kayan" (typed, the list has Cayenne),
// location, issue and price all filled, and the app said "Fill required
// fields (phone = 8 digits)". The number was right; the typed model was read
// as no model at all.

import 'dart:convert';

import 'package:clicks_technician/core/config/tech_market.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/add_job_checks.dart';
import 'package:clicks_technician/features/home/ui/view/add_job_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

const _makes = {
  'makes': [
    {'_id': 'm1', 'makeName': 'Porsche'},
    {'_id': 'm2', 'makeName': 'Toyota'},
  ],
};
const _models = {
  'models': [
    {'_id': 'p1', 'modelName': 'Cayenne'},
    {'_id': 'p2', 'modelName': 'Macan'},
  ],
};

/// A server with the car list, refusing new jobs with its own reason, so
/// the test stays on the form and can read what was sent.
FakeApi _server() => FakeApi((request) {
      if (request.path.contains('/api/vehicles/makes')) return json(200, _makes);
      if (request.path.contains('/api/vehicles/models')) {
        return json(200, _models);
      }
      if (request.path.endsWith('/api/technicians/jobs')) {
        return json(400, {'error': 'Server reason for refusing'});
      }
      return json(200, {});
    });

Finder _box(String label) => find.widgetWithText(TextField, label);

Future<void> _type(WidgetTester tester, String label, String text) async {
  await tester.ensureVisible(_box(label));
  await tester.enterText(_box(label), text);
  await tester.pump();
}

Future<void> _pickMake(WidgetTester tester, String make) async {
  await _type(tester, 'Make *', make.substring(0, 3));
  await tester.tap(find.text(make).last);
  await settle(tester);
}

Future<void> _create(WidgetTester tester) async {
  await tester.tap(find.text('Create job'));
  await settle(tester);
  await tester.pump(const Duration(milliseconds: 400));
}

Map<String, dynamic> _sent(FakeApi api) {
  final posts = api.to('/api/technicians/jobs');
  expect(posts, hasLength(1));
  final data = posts.single.data;
  return Map<String, dynamic>.from(data is String ? jsonDecode(data) : data);
}

void main() {
  setUpAll(loadAppFont);
  setUp(mockPhonePlugins);
  tearDown(TechMarket.reset);

  group('the checks, box by box', () {
    List<AddJobField> fields(List<AddJobProblem> p) => p.map((e) => e.field).toList();
    final ok = (
      name: 'Hassan',
      phone: '55000801',
      make: 'Porsche',
      model: 'kayan',
      location: 'Lusail',
      issue: 'Change old tyre',
      price: '850',
    );

    test("the video's job has nothing wrong", () {
      expect(
        addJobProblems(
          name: ok.name,
          phone: ok.phone,
          make: ok.make,
          model: ok.model,
          location: ok.location,
          issue: ok.issue,
          price: ok.price,
        ),
        isEmpty,
      );
    });

    test('an empty form names every box, in screen order', () {
      final p = addJobProblems(
          name: '', phone: '', make: '', model: '', location: '', issue: '', price: '');
      expect(fields(p), AddJobField.values);
      expect(addJobSummary(p),
          'Check: customer name, phone number, car make, car model, location, issue, price');
    });

    test('only the model missing: the message is about the model, not the phone', () {
      final p = addJobProblems(
        name: ok.name,
        phone: ok.phone,
        make: ok.make,
        model: '',
        location: ok.location,
        issue: ok.issue,
        price: ok.price,
      );
      expect(fields(p), [AddJobField.model]);
      expect(addJobSummary(p), 'Choose or type the car model');
      expect(addJobSummary(p), isNot(contains('phone')));
    });

    test('a short or foreign number says what a Qatar number looks like', () {
      for (final phone in ['7400080', '0101234567', 'abc']) {
        final p = addJobProblems(
          name: ok.name,
          phone: phone,
          make: ok.make,
          model: ok.model,
          location: ok.location,
          issue: ok.issue,
          price: ok.price,
        );
        expect(fields(p), [AddJobField.phone], reason: phone);
        expect(p.single.message, contains('8-digit'), reason: phone);
      }
      // 974 in front is still fine.
      expect(
        addJobProblems(
          name: ok.name,
          phone: '+974 5500 0801',
          make: ok.make,
          model: ok.model,
          location: ok.location,
          issue: ok.issue,
          price: ok.price,
        ),
        isEmpty,
      );
    });

    test('Egypt asks for an Egyptian mobile', () {
      TechMarket.code = 'EG';
      final p = addJobProblems(
        name: ok.name,
        phone: '55000801',
        make: ok.make,
        model: ok.model,
        location: ok.location,
        issue: ok.issue,
        price: ok.price,
      );
      expect(p.single.message, contains('Egyptian mobile'));
    });

    test('a price that is not a number is named as the price', () {
      final p = addJobProblems(
        name: ok.name,
        phone: ok.phone,
        make: ok.make,
        model: ok.model,
        location: ok.location,
        issue: ok.issue,
        price: '850 QR',
      );
      expect(fields(p), [AddJobField.price]);
      expect(p.single.message, contains('digits'));
    });
  });

  group('the Add job screen', () {
    testWidgets("the video's job goes through with the model as typed",
        (tester) async {
      final api = _server();
      await startFakeApi(api, token: 't');
      await open(tester, AddJobScreen(cubit: HomeCubit.detached()));
      await settle(tester);

      await _type(tester, 'Customer name *', 'housien');
      await _type(tester, 'Phone *', '55000801');
      await _pickMake(tester, 'Porsche');
      await _type(tester, 'Model *', 'kayan');
      await _type(tester, 'Location *', '9GV8+VX Lusail, Qatar (25.394690, 51.517410)');
      await _type(tester, 'Issue *', 'tchang old tier');
      await _type(tester, 'Price *', '850');
      await _create(tester);

      final body = _sent(api);
      expect(body['clientMobileNumber'], '55000801');
      expect(body['countryCode'], '+974');
      expect(body['vehicleMake'], 'Porsche');
      expect(body['vehicleModel'], 'kayan');
      // The server's own reason is shown as it gave it.
      expect(find.text('Server reason for refusing'), findsOneWidget);
      expect(find.textContaining('8 digits'), findsNothing);
      await closeMessages(tester);
    });

    testWidgets('a model from the list in other capitals is written the list way',
        (tester) async {
      final api = _server();
      await startFakeApi(api, token: 't');
      await open(tester, AddJobScreen(cubit: HomeCubit.detached()));
      await settle(tester);

      await _type(tester, 'Customer name *', 'A');
      await _type(tester, 'Phone *', '55123456');
      await _pickMake(tester, 'Porsche');
      await _type(tester, 'Model *', 'cayenne');
      await _type(tester, 'Location *', 'Lusail');
      await _type(tester, 'Issue *', 'Flat');
      await _type(tester, 'Price *', '100');
      await _create(tester);

      expect(_sent(api)['vehicleModel'], 'Cayenne');
      await closeMessages(tester);
    });

    testWidgets('a make typed and not picked opens the model box and is kept',
        (tester) async {
      final api = _server();
      await startFakeApi(api, token: 't');
      await open(tester, AddJobScreen(cubit: HomeCubit.detached()));
      await settle(tester);

      await _type(tester, 'Customer name *', 'A');
      await _type(tester, 'Phone *', '55123456');
      await _type(tester, 'Make *', 'Jetour');
      await _type(tester, 'Model *', 'X70');
      await _type(tester, 'Location *', 'Lusail');
      await _type(tester, 'Issue *', 'Flat');
      await _type(tester, 'Price *', '100');
      await _create(tester);

      final body = _sent(api);
      expect([body['vehicleMake'], body['vehicleModel']], ['Jetour', 'X70']);
      await closeMessages(tester);
    });

    testWidgets('an empty form: every box says what it needs, nothing is sent',
        (tester) async {
      final api = _server();
      await startFakeApi(api, token: 't');
      await open(tester, AddJobScreen(cubit: HomeCubit.detached()));
      await settle(tester);

      await _create(tester);

      expect(api.to('/api/technicians/jobs'), isEmpty);
      for (final note in [
        "Add the customer's name",
        "Enter the customer's number",
        'Choose or type the car make',
        'Choose or type the car model',
        'Add the location or press Use current location',
        'Describe the problem',
        'Enter the price',
      ]) {
        expect(find.text(note), findsOneWidget, reason: note);
      }
      expect(
        find.text(
            'Check: customer name, phone number, car make, car model, location, issue, price'),
        findsOneWidget,
      );
      await closeMessages(tester);
    });

    testWidgets('only the model missing: its box is marked, the phone is not',
        (tester) async {
      final api = _server();
      await startFakeApi(api, token: 't');
      await open(tester, AddJobScreen(cubit: HomeCubit.detached()));
      await settle(tester);

      await _type(tester, 'Customer name *', 'housien');
      await _type(tester, 'Phone *', '55000801');
      await _pickMake(tester, 'Porsche');
      await _type(tester, 'Location *', 'Lusail');
      await _type(tester, 'Issue *', 'Flat');
      await _type(tester, 'Price *', '850');
      await _create(tester);

      expect(api.to('/api/technicians/jobs'), isEmpty);
      // Once under the box and once in the message at the foot.
      expect(find.text('Choose or type the car model'), findsNWidgets(2));
      expect(find.textContaining('number'), findsNothing);

      // Writing a model takes the note away.
      await _type(tester, 'Model *', 'Cayenne');
      await tester.pump();
      // The message at the foot stays five seconds; the note goes at once.
      expect(find.text('Choose or type the car model'), findsOneWidget);
      AppSnackBars.clear();
      await tester.pump(const Duration(seconds: 6));
      await tester.pump(const Duration(seconds: 1));
      expect(find.text('Choose or type the car model'), findsNothing);
    });

    testWidgets('the first box to fix is scrolled into view', (tester) async {
      final api = _server();
      await startFakeApi(api, token: 't');
      await open(tester, AddJobScreen(cubit: HomeCubit.detached()));
      await settle(tester);

      // Everything below is filled; the name at the top is left empty and
      // the form is scrolled to the bottom.
      await _type(tester, 'Phone *', '55000801');
      await _pickMake(tester, 'Porsche');
      await _type(tester, 'Model *', 'Cayenne');
      await _type(tester, 'Location *', 'Lusail');
      await _type(tester, 'Issue *', 'Flat');
      await _type(tester, 'Price *', '850');
      await tester.ensureVisible(find.text('Job type'));
      await tester.pump();
      await _create(tester);
      await tester.pump(const Duration(milliseconds: 400));

      final name = tester.getRect(_box('Customer name *'));
      expect(name.top, greaterThanOrEqualTo(0));
      expect(name.bottom, lessThan(812));
      expect(find.text("Add the customer's name"), findsNWidgets(2));
      await closeMessages(tester);
    });
  });
}
