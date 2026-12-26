import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/features/job_papers/data/paper_models.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_center.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_events.dart';
import 'package:clicks_technician/features/job_papers/ui/papers_cards.dart';
import 'package:clicks_technician/features/job_papers/ui/skipped_number_screen.dart';
import 'package:clicks_technician/features/job_papers/ui/submit_job_screen.dart';
import 'package:clicks_technician/features/job_papers/ui/submit_jobs_tab.dart';
import 'package:clicks_technician/features/job_papers/ui/van_receipt_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_papers.dart';
import 'support/papers_app.dart';
import 'support/test_app.dart';

final _shutter = find.byKey(const ValueKey('paper-shutter'));

void main() {
  final phone = PapersPhone();
  setUpAll(loadAppFont);

  setUp(() async {
    await phone.start();
    phone.server
      ..add(paperJob('j1', '4821', 'Battery', question: 'battery', daysAgo: 2))
      ..add(paperJob('j2', '4823', 'Fuel Delivery', question: 'fuel'))
      ..picture = (id) => id.startsWith('sent-') ? photoBytes() : null;
  });
  tearDown(phone.end);

  Future<void> begin(WidgetTester tester, Widget screen) async {
    mockPhonePlugins();
    await tester.runAsync(PapersCenter.instance.start);
    await open(tester, screen);
  }

  Future<void> tapText(WidgetTester tester, String text) async {
    await tester.tap(find.text(text).first);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
  }

  Future<void> shoot(WidgetTester tester, Finder then,
      {String number = '', String total = ''}) async {
    phone.reads = number.isNotEmpty
        ? numberOnPaper(number)
        : total.isNotEmpty
            ? totalOnReceipt(total)
            : const [];
    await tester.tap(_shutter);
    await until(tester, then);
  }

  Future<void> bothPapers(WidgetTester tester, String job, Finder then) async {
    await until(tester, find.text('1 of 2: Job card'));
    await shoot(tester, find.text('2 of 2: Invoice'), number: job);
    expect(find.text('Job card $job saved'), findsOneWidget);
    await shoot(tester, then, number: job);
  }

  Future<void> done(WidgetTester tester) async {
    await closeMessages(tester);
    await tester.pumpWidget(const SizedBox());
    PapersCenter.instance.stop();
    await tester.pump(const Duration(seconds: 1));
  }

  testWidgets('two photos, one tap, submit, next job', (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j1'));
    await bothPapers(
        tester, '4821', find.text('Where did the battery come from?'));
    await tapText(tester, 'From my van');
    expect(find.text('All good. Submit it?'), findsOneWidget);
    expect(find.text('Number 4821 matches'), findsNWidgets(2));
    expect(find.text('Battery from my van'), findsOneWidget);
    await tapText(tester, 'Submit');
    await until(tester, find.text('Job 4821 submitted'));
    final saved = phone.papersOf('j1');
    expect(saved['status'], 'submitted');
    expect(saved['battery_from'], 'van');
    expect((saved['papers'] as Map)['job_card']['read_number'], '4821');

    await tapText(tester, 'Next job: 4823, Fuel Delivery');
    await until(tester, find.text('1 of 2: Job card'));
    await done(tester);
  });

  testWidgets('a printed receipt: the total is read, and one tap says yes',
      (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j1'));
    await bothPapers(
        tester, '4821', find.text('Where did the battery come from?'));
    await tapText(tester, 'I bought it, I have a receipt');
    await shoot(tester, find.text('Is this the total?'), total: '260.00');
    expect(find.text('QAR 260'), findsOneWidget);
    await tapText(tester, 'Yes');
    await tapText(tester, 'Cash from customers');
    await until(tester, find.text('All good. Submit it?'));
    expect(find.text('QAR 260 · Cash from customers'), findsOneWidget);
    await tapText(tester, 'Submit');
    await until(tester, find.text('Job 4821 submitted'));
    final receipt = (phone.papersOf('j1')['receipts'] as List).single as Map;
    expect(receipt['kind'], 'battery');
    expect(receipt['total'], 260);
    expect(receipt['total_source'], 'read');
    expect(receipt['paid_with'], 'customer_cash');
    expect(receipt['photo'], isNotEmpty);
    await done(tester);
  });

  testWidgets('a handwritten receipt: the total is typed', (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j2'));
    await bothPapers(
        tester, '4823', find.text('Did you buy the fuel for this job?'));
    await tapText(tester, 'Yes, I have a receipt');
    await shoot(tester, find.text('Type the total'));
    expect(find.text('The app can’t read this one.'), findsOneWidget);
    for (final key in ['4', '5', '.', '5']) {
      await tester.tap(find.text(key).last);
      await tester.pump();
    }
    await tapText(tester, 'Save');
    await tapText(tester, 'My own money');
    await until(tester, find.text('All good. Submit it?'));
    await tapText(tester, 'Submit');
    await until(tester, find.text('Job 4823 submitted'));
    final receipt = (phone.papersOf('j2')['receipts'] as List).single as Map;
    expect(receipt['kind'], 'fuel');
    expect(receipt['total'], 45.5);
    expect(receipt['total_source'], 'typed');
    expect(receipt['paid_with'], 'own');
    await done(tester);
  });

  testWidgets('bought, but no receipt: only the cost is asked', (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j1'));
    await bothPapers(
        tester, '4821', find.text('Where did the battery come from?'));
    await tapText(tester, 'I bought it, but I have no receipt');
    expect(find.text('What did it cost?'), findsOneWidget);
    await tester.tap(find.text('9').last);
    await tester.pump();
    await tester.tap(find.text('0').last);
    await tester.pump();
    await tapText(tester, 'Save');
    await tapText(tester, 'Money from finance');
    await until(tester, find.text('All good. Submit it?'));
    expect(find.text('No receipt'), findsOneWidget);
    await done(tester);
  });

  testWidgets('another number on the card: right card, typed wrong',
      (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j1'));
    await until(tester, find.text('1 of 2: Job card'));
    await shoot(tester, find.text('Is this the right job card?'),
        number: '4812');
    expect(find.text('4812'), findsOneWidget);
    expect(find.text('4821'), findsOneWidget);
    await tapText(tester, 'Right card, I typed it wrong');
    await until(tester, find.text('Job card 4812 saved'));
    await sendWaiting(tester);
    expect(phone.server.jobs['j1']!['job']['reference'], '4812');
    await done(tester);
  });

  testWidgets('the phone read it wrong: the paper says the same number',
      (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j1'));
    await until(tester, find.text('1 of 2: Job card'));
    await shoot(tester, find.text('Is this the right job card?'),
        number: '4812');
    await tapText(tester, 'The paper says 4821');
    await until(tester, find.text('Job card 4821 saved'));
    expect(phone.server.jobs['j1']!['job']['reference'], '4821');
    await done(tester);
  });

  testWidgets('a lost paper is said once and the rest goes on', (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j1'));
    await until(tester, find.text('1 of 2: Job card'));
    await tapText(tester, 'I don’t have this paper');
    await tapText(tester, 'Yes, I lost it');
    await until(tester, find.text('2 of 2: Invoice'));
    await shoot(tester, find.text('Where did the battery come from?'),
        number: '4821');
    await tapText(tester, 'From my van');
    expect(find.text('You don’t have this one'), findsOneWidget);
    await done(tester);
  });

  testWidgets('a card job asks for the slip; a Fawran job may be skipped',
      (tester) async {
    phone.server
      ..add(paperJob('j3', '4830', 'Towing', slip: true))
      ..add(paperJob('j4', '4831', 'Towing', fawran: true));
    await begin(tester, const SubmitJobScreen(jobId: 'j3'));
    await until(tester, find.text('1 of 3: Job card'));
    await shoot(tester, find.text('2 of 3: Invoice'), number: '4830');
    await shoot(tester, find.text('3 of 3: Card slip'), number: '4830');
    await shoot(tester, find.text('Did you buy anything for this job?'));
    await done(tester);

    await tester.runAsync(PapersCenter.instance.start);
    await open(tester, const SubmitJobScreen(jobId: 'j4'));
    await bothPapers(tester, '4831', find.text('Paid by Fawran'));
    await tapText(tester, 'Skip');
    expect(find.text('Did you buy anything for this job?'), findsOneWidget);
    await done(tester);
  });

  testWidgets('left half way, it goes on from the same place', (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j1'));
    await until(tester, find.text('1 of 2: Job card'));
    await shoot(tester, find.text('2 of 2: Invoice'), number: '4821');
    await systemBack(tester);
    expect(find.text(underneath), findsOneWidget);
    AppContext.navigatorKey.currentState!.push(SubmitJobScreen.route('j1'));
    await until(tester, find.text('2 of 2: Invoice'));
    await done(tester);
  });

  testWidgets('without internet the job is saved, and says so', (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j1'));
    await bothPapers(
        tester, '4821', find.text('Where did the battery come from?'));
    await tapText(tester, 'From my van');
    await sendWaiting(tester);
    phone.server.offline = true;
    await tapText(tester, 'Submit');
    await until(tester, find.text('Job 4821 is saved'));
    expect(find.textContaining('No internet now'), findsOneWidget);
    await done(tester);
  });

  testWidgets('sent back by finance: the reason, and the photo again',
      (tester) async {
    phone.server.add(
      paperJob('j5', '4818', 'Battery', question: 'battery'),
      {
        'status': 'sent_back',
        'battery_from': 'van',
        'papers': {
          'job_card': {
            'photo': 'sent-1',
            'missing': false,
            'read_number': '',
            'sent_back': {'reason': 'not_clear', 'note': 'The date is cut'},
          },
          'invoice': {'photo': 'sent-2', 'missing': false, 'read_number': '4818'},
        },
      },
    );
    await begin(tester, const SubmitJobScreen(jobId: 'j5'));
    await until(tester, find.text('Please take this photo again'));
    expect(find.text('Finance can’t read it.'), findsOneWidget);
    expect(find.text('"The date is cut"'), findsOneWidget);
    await tapText(tester, 'Take it again');
    await shoot(tester, find.text('All good. Submit it?'), number: '4818');
    await tapText(tester, 'Submit');
    await until(tester, find.text('Job 4818 submitted'));
    final card = (phone.papersOf('j5')['papers'] as Map)['job_card'] as Map;
    expect(card['photo'], isNot('sent-1'));
    expect(card.containsKey('sent_back'), isFalse);
    await done(tester);
  });

  testWidgets('submitted: another answer can still be given', (tester) async {
    await begin(tester, const SubmitJobScreen(jobId: 'j1'));
    await bothPapers(
        tester, '4821', find.text('Where did the battery come from?'));
    await tapText(tester, 'From my van');
    await tapText(tester, 'Submit');
    await until(tester, find.text('Job 4821 submitted'));
    await tapText(tester, 'Later, 1 left');
    await tester.pump(const Duration(seconds: 1));
    AppContext.navigatorKey.currentState!.push(SubmitJobScreen.route('j1'));
    await until(tester, find.text('Change something?'));
    await tester.tap(find.text('Change').last);
    await tester.pump(const Duration(milliseconds: 400));
    await tapText(tester, 'I bought it, I have a receipt');
    await shoot(tester, find.text('Is this the total?'), total: '300.00');
    await tapText(tester, 'Yes');
    await tapText(tester, 'Cash from customers');
    await until(tester, find.text('Change something?'));
    await sendWaiting(tester);
    final saved = phone.papersOf('j1');
    expect(saved['status'], 'submitted');
    expect(saved['battery_from'], 'bought');
    expect(saved['receipts'], hasLength(1));
    await done(tester);
  });

  testWidgets('a job finance has checked cannot be opened', (tester) async {
    phone.server.add(paperJob('j6', '4810', 'Towing'),
        {'status': 'accepted', 'can_change': false, 'bought': 'no'});
    await begin(tester, const SubmitJobScreen(jobId: 'j6'));
    await until(tester, find.text('Finance has already checked this one.'));
    await done(tester);
  });

  testWidgets('batteries in bulk: a photo and three taps', (tester) async {
    await begin(tester, const VanReceiptScreen());
    await until(tester, _shutter);
    await shoot(tester, find.text('What did you buy?'), total: '4,100.00');
    await tapText(tester, 'Batteries');
    expect(find.text('QAR 4,100'), findsOneWidget);
    await tapText(tester, 'Yes');
    await tapText(tester, 'Money from finance');
    await until(tester, find.text('Van receipt sent'));
    expect(phone.server.van.single['kind'], 'batteries');
    expect(phone.server.van.single['total'], 4100);
    await done(tester);
  });

  testWidgets('a skipped job card number: one tap answers it', (tester) async {
    phone.server.questions = [4824];
    await begin(tester, const SkippedNumberScreen(number: 4824));
    await tapText(tester, 'I wrote it wrong');
    await until(tester, find.text(underneath));
    expect(phone.calls('POST').single.$1, endsWith('/questions/4824'));
    expect(phone.calls('POST').single.$2, {'answer': 'spoiled'});
    expect(phone.server.questions, isEmpty);
    await done(tester);
  });

  testWidgets('the list: submit, finish, sent back, submitted', (tester) async {
    phone.server
      ..add(paperJob('j7', '4825', 'Towing', origin: 'office'), {
        'status': 'open',
        'papers': {
          'job_card': {'photo': 'sent-9', 'missing': false, 'read_number': '4825'},
        },
      })
      ..add(paperJob('j8', '4800', 'Towing'), {
        'status': 'submitted',
        'bought': 'no',
      })
      ..questions = [4824]
      ..van = [
        {
          'id': 'v1', 'client_id': 'c1', 'kind': 'petrol', 'photo': 'sent-3', //
          'total': 90, 'currency': 'QAR', 'paid_with': 'own',
          'status': 'sent_back',
          'sent_back': {'reason': 'cut_off', 'note': ''},
        },
      ];
    await begin(tester, const SubmitJobsTab());
    await until(tester, find.text('Job 4821, Battery'));
    expect(find.text('What happened to job card 4824?'), findsOneWidget);
    expect(find.text('To submit 3'), findsOneWidget);
    expect(find.text('Sent back 1'), findsOneWidget);
    expect(find.text('Finish'), findsOneWidget);
    expect(find.text('Today · Office job'), findsOneWidget);
    await tapText(tester, 'Sent back 1');
    await until(tester, find.text('Van receipt, QAR 90'));
    await tapText(tester, 'Submitted');
    await until(tester, find.text('Job 4800, Towing'));
    expect(find.text('Original papers still with you'), findsOneWidget);
    await done(tester);
  });

  testWidgets('Home and Activity show it only where it is switched on',
      (tester) async {
    await begin(
      tester,
      const Scaffold(
          body: Column(children: [PapersHomeCard(), PapersActivityRow()])),
    );
    expect(find.text('2 jobs to submit'), findsNWidgets(2));
    PapersTab? opened;
    PapersEvents.openList = (tab) => opened = tab;
    addTearDown(() => PapersEvents.openList = null);
    await tester.tap(find.text('2 jobs to submit').first);
    expect(opened, PapersTab.toSubmit);

    phone.server.enabled = false;
    await tester.runAsync(PapersCenter.instance.refresh);
    await tester.pump();
    expect(find.text('2 jobs to submit'), findsNothing);
    expect(find.text('Submit jobs'), findsNothing);
    await done(tester);
  });

  testWidgets('news from finance is told once, and opens the right page',
      (tester) async {
    await begin(tester, const Scaffold(body: SizedBox.expand()));
    Map<String, String>? opened;
    PapersEvents.openScreen = (_, data) => opened = data;
    addTearDown(() => PapersEvents.openScreen = null);
    const news = {'job_id': 'j1', 'status': 'sent_back'};
    PapersEvents.receiveAs(PapersEvents.papersType, news);
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('Finance needs a photo again.'), findsOneWidget);
    await tester.tap(find.text('Open'));
    expect(opened, {...news, 'type': 'job_papers'});
    await closeMessages(tester);
    // The push of the same news.
    PapersEvents.receive({...news, 'type': 'job_papers'});
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('Finance needs a photo again.'), findsNothing);
    // One that waits for the app to open.
    PapersEvents.openLater({'type': 'salary_advance', 'status': 'approved'});
    opened = null;
    PapersEvents.openPending();
    expect(opened?['type'], 'salary_advance');
    await done(tester);
  });
}
