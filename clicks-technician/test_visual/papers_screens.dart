// The job papers and salary advance screens, for screens_test.dart: a real
// walk through the app with drawn sample papers in front of the "camera".
//
// The pictures come from SHOT_PAPERS, a folder with card.jpg, cardcam.jpg,
// cardbad.jpg, invoice.jpg, bat.jpg, fuel.jpg, hand.jpg, slip.jpg, bulk.jpg.
// Without it the camera shows a plain page.
// ignore_for_file: invalid_use_of_visible_for_testing_member
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/home/ui/view/complete_job_sheet.dart';
import 'package:clicks_technician/features/job_papers/data/papers_store.dart';
import 'package:clicks_technician/features/job_papers/logic/paper_reader.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_center.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_events.dart';
import 'package:clicks_technician/features/job_papers/logic/receipt_text.dart';
import 'package:clicks_technician/features/job_papers/ui/paper_camera.dart';
import 'package:clicks_technician/features/salary_advance/ui/advance_form_screen.dart';
import 'package:clicks_technician/features/salary_advance/ui/signature_box.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../test/support/fake_papers.dart';
import 'fake_server.dart';
import 'screens.dart';

final String _folder = Platform.environment['SHOT_PAPERS'] ?? '';

/// What the next photo is of.
String _next = 'card';
final _look = ValueNotifier('cardcam');
set _seen(String name) => _look.value = name;
List<ReadLine> _reads = const [];

File _file(String name) => File('$_folder/$name.jpg');

Uint8List? _bytes(String name) =>
    _folder.isEmpty || !_file(name).existsSync()
        ? null
        : _file(name).readAsBytesSync();

/// Before every papers screen: a new phone and the standing sample jobs.
void _reset(Shot s) {
  PapersCenter.instance.stop();
  PapersEvents.debugReset();
  PapersStore.debugRoot = Directory('build/screens/_papers$pid')
    ..createSync(recursive: true);
  for (final f in PapersStore.debugRoot!.listSync()) {
    f.deleteSync(recursive: true);
  }
  _reads = const [];
  PaperCamera.debugPreview = (context, title) => ValueListenableBuilder(
        valueListenable: _look,
        builder: (_, name, __) {
          final bytes = _bytes(name);
          return bytes == null
              ? const ColoredBox(color: Color(0xFF55595F))
              : Image.memory(bytes,
                  fit: BoxFit.cover,
                  width: double.infinity,
                  height: double.infinity);
        },
      );
  PaperCamera.debugShoot = (_) async => _file(_next).path;
  PaperReader.debugRead = (_) async => _reads;

  final p = s.server.papers = FakePapers();
  p.picture = (id) => _bytes(id.split('-').first);
  p.add(paperJob(jobIdOf(26), '4826', 'Jump Start'));
  p.add(paperJob(jobIdOf(23), '4823', 'Fuel Delivery',
      daysAgo: 1, question: 'fuel'));
  p.add(
    paperJob(jobIdOf(22), '4822', 'Towing', daysAgo: 1, origin: 'office'),
    {
      'status': 'open',
      'papers': {
        'job_card': {'photo': 'card-1', 'missing': false, 'read_number': '4822'},
      },
    },
  );
  p.add(paperJob(jobIdOf(21), '4821', 'Battery',
      daysAgo: 2, origin: 'own', question: 'battery'));
  p.advance = advanceAnswer();
}

void _sentBackJob(FakePapers p) => p.add(
      paperJob(jobIdOf(18), '4818', 'Battery',
          daysAgo: 4, question: 'battery'),
      {
        'status': 'sent_back',
        'papers': {
          'job_card': {
            'photo': 'cardbad-1',
            'missing': false,
            'read_number': '',
            'sent_back': {'reason': 'not_clear', 'note': ''},
          },
          'invoice': {'photo': 'invoice-1', 'missing': false, 'read_number': '4818'},
        },
        'battery_from': 'van',
      },
    );

void _submittedJobs(FakePapers p) {
  Map<String, dynamic> papers(String number, [Map<String, dynamic> more = const {}]) => {
        'status': 'submitted',
        'papers': {
          'job_card': {'photo': 'card-1', 'missing': false, 'read_number': number},
          'invoice': {'photo': 'invoice-1', 'missing': false, 'read_number': number},
        },
        ...more,
      };
  p.add(
    paperJob(jobIdOf(20), '4820', 'Battery',
        daysAgo: 2, question: 'battery'),
    papers('4820', {
      'battery_from': 'bought',
      'receipts': [
        {
          'client_id': 'r1',
          'kind': 'battery',
          'photo': 'bat-1',
          'no_receipt': false,
          'total': 260,
          'total_source': 'read',
          'paid_with': 'customer_cash',
        },
      ],
    }),
  );
  p.add(paperJob(jobIdOf(19), '4819', 'Lock Out', daysAgo: 3),
      papers('4819', {'bought': 'no', 'can_change': false}));
  p.add(
      paperJob(jobIdOf(17), '4817', 'Flat Tire', daysAgo: 5),
      papers('4817', {
        'bought': 'no',
        'can_change': false,
        'status': 'accepted',
        'originals_received': true,
      }));
  p.add(paperJob(jobIdOf(16), '4816', 'Towing', daysAgo: 6), {
    'status': 'accepted',
    'handed_in_at_office': true,
    'can_change': false,
    'bought': 'no',
  });
  p.originals = 2;
  p.van = [
    {
      'id': 'v1',
      'client_id': 'vc1',
      'kind': 'batteries',
      'photo': 'bulk-1',
      'total': 3900,
      'currency': 'QAR',
      'paid_with': 'company',
      'status': 'waiting',
      'sent_at': DateTime.now().toUtc().toIso8601String(),
    },
  ];
}

ReadLine _line(String text, double x, double y, {double height = 20}) =>
    ReadLine(text,
        x1: x, y1: y, x2: x + text.length * 9, y2: y, height: height);

List<ReadLine> _number(String number) =>
    [_line('JOB CARD', 200, 60), _line('NO. $number', 520, 60, height: 34)];

List<ReadLine> _total(String total) => [
      _line('SAMPLE AUTO PARTS', 120, 40),
      _line('Receipt No: 10482', 60, 90),
      _line('Battery 70Ah', 60, 200),
      _line('TOTAL', 60, 320),
      _line(total, 420, 321),
    ];

/// Real files are read and photos shrunk: wait for [finder], up to 20 s.
Future<void> _until(Shot s, Finder finder) async {
  for (var i = 0; i < 200 && finder.evaluate().isEmpty; i++) {
    await s.tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 60)));
    await s.tester.pump(const Duration(milliseconds: 40));
  }
  if (finder.evaluate().isEmpty) throw StateError('never came: $finder');
  await s.settle(s.tester, rounds: 4);
}

Finder _t(String english) => find.text(t(english));

/// Takes the photo on screen; [words] is what the phone reads on it.
Future<void> _shoot(Shot s, String photo, Finder then,
    {List<ReadLine> reads = const []}) async {
  _next = photo;
  _reads = reads;
  await s.tester.tap(find.byKey(const ValueKey('paper-shutter')));
  await _until(s, then);
}

Future<void> _shell(Shot s) async {
  await s.openShell(s.home());
  await s.settle(s.tester);
}

/// Home, then the card: "Submit jobs".
Future<void> _list(Shot s) async {
  await _shell(s);
  await s.tap(find.byIcon(Icons.receipt_long_outlined).first);
  await _until(s, _t('Submit jobs'));
}

/// From the list into the job with [reference].
Future<void> _job(Shot s, String reference, {String seen = 'cardcam'}) async {
  _seen = seen;
  await _list(s);
  await s.tap(find.textContaining(localDigits(reference)).first);
  await _until(s, find.byKey(const ValueKey('paper-shutter')));
}

final _shutter = find.byKey(const ValueKey('paper-shutter'));

/// Both papers of [reference] photographed; waits for [then].
Future<void> _papers(Shot s, String reference, Finder then) async {
  await _job(s, reference);
  await _shoot(s, 'card', find.textContaining(localDigits(reference)),
      reads: _number(reference));
  _seen = 'invoice';
  await _until(s, _shutter);
  await _shoot(s, 'invoice', then, reads: _number(reference));
}

Future<void> _keys(Shot s, String digits) async {
  for (final d in digits.split('')) {
    await s.tester.tap(find.text(localDigits(d)).last);
    await s.tester.pump(const Duration(milliseconds: 120));
  }
  await s.settle(s.tester, rounds: 3);
}

/// The battery job up to the receipt camera.
Future<void> _toReceipt(Shot s) async {
  await _papers(s, '4821', _t('Where did the battery come from?'));
  _seen = 'bat';
  await s.tapText('I bought it, I have a receipt');
  await _until(s, _shutter);
}

Future<void> _advance(Shot s, Map<String, dynamic> answer) async {
  _reset(s);
  s.server.papers!.advance = answer;
  await _shell(s);
  await s.tapText('Earnings');
  await s.tester.scrollUntilVisible(_t('Salary advance'), 200,
      scrollable: find
          .descendant(
              of: find.byType(ListView), matching: find.byType(Scrollable))
          .first);
  await s.settle(s.tester);
}

Future<void> _advancePage(Shot s, Map<String, dynamic> answer) async {
  await _advance(s, answer);
  await s.tapText('Salary advance');
}

/// A signature drawn with a finger.
Future<void> _sign(Shot s) async {
  final box = s.tester.getRect(find.byType(SignatureBox));
  final from = Offset(box.left + box.width * .2, box.center.dy + 14);
  final pen = await s.tester.startGesture(from);
  for (var i = 1; i <= 60; i++) {
    final x = i / 60;
    await pen.moveTo(from +
        Offset(box.width * .6 * x,
            -26 * (i % 12 < 6 ? (i % 6) / 6 : 1 - (i % 6) / 6) * (1.2 - x)));
  }
  await pen.up();
  await s.settle(s.tester);
}

Future<void> _completed(Shot s, {num total = 320}) async {
  _reset(s);
  s.server.papers!.add(paperJob(jobIdOf(1), '4826', 'Flat Tire', total: total));
  final job = sampleJob(
      status: 'in_progress', payment: 'paid', signed: true, reference: '4826');
  await s.openJob(s.home(job: job, queue: [job]));
  await s.tapButton('Complete Job');
  await _until(s, find.byType(BeginTasksScreen));
  await s.tapButton('Complete Job');
  try {
    await _until(s, _t('Job completed successfully'));
  } catch (_) {
    debugPrint('WHY: ${s.cubit!.lastActionError}');
    rethrow;
  }
}

ShotScreen _screen(String id, Future<void> Function(Shot s) run) =>
    ShotScreen(id, (s) async {
      _reset(s);
      await run(s);
    });

final List<ShotScreen> papersScreens = [
  _screen('p01-home', _shell),
  ShotScreen('p02-completed', _completed),
  _screen('p03-list', _list),
  _screen('p04-job-card', (s) => _job(s, '4821')),
  _screen('p05-invoice', (s) async {
    await _job(s, '4821');
    await _shoot(s, 'card', find.textContaining(localDigits('4821')),
        reads: _number('4821'));
    _seen = 'invoice';
    await s.settle(s.tester, rounds: 12);
  }),
  _screen('p06-battery', (s) =>
      _papers(s, '4821', _t('Where did the battery come from?'))),
  _screen('p07-ready', (s) async {
    await _papers(s, '4821', _t('Where did the battery come from?'));
    await s.tapText('From my van');
    await _until(s, _t('All good. Submit it?'));
  }),
  _screen('p08-done', (s) async {
    await _papers(s, '4821', _t('Where did the battery come from?'));
    await s.tapText('From my van');
    await _until(s, _t('All good. Submit it?'));
    await s.tapText('Submit');
    await _until(s, find.byIcon(Icons.check_rounded));
    await s.settle(s.tester, rounds: 12);
  }),
  _screen('p08b-no-internet', (s) async {
    await _papers(s, '4821', _t('Where did the battery come from?'));
    await s.tapText('From my van');
    await _until(s, _t('All good. Submit it?'));
    s.server.papers!.offline = true;
    await s.tapText('Submit');
    await s.settle(s.tester, rounds: 16);
  }),
  _screen('p09-receipt', _toReceipt),
  _screen('p10-total', (s) async {
    await _toReceipt(s);
    await _shoot(s, 'bat', _t('Is this the total?'), reads: _total('260.00'));
  }),
  _screen('p11-type-total', (s) async {
    await _toReceipt(s);
    await _shoot(s, 'hand', _t('Type the total'));
    await _keys(s, '260');
  }),
  _screen('p12-what', (s) async {
    await _papers(s, '4826', _t('Did you buy anything for this job?'));
    _seen = 'hand';
    await s.tapText('Yes, I have a receipt');
    await _until(s, _shutter);
    await _shoot(s, 'hand', _t('What did you buy?'));
  }),
  _screen('p13-no-receipt', (s) async {
    await _papers(s, '4821', _t('Where did the battery come from?'));
    await s.tapText('I bought it, but I have no receipt');
    await _keys(s, '180');
  }),
  _screen('p14-whose-money', (s) async {
    await _toReceipt(s);
    await _shoot(s, 'bat', _t('Is this the total?'), reads: _total('260.00'));
    await s.tapText('Yes');
  }),
  _screen('p15-ready-receipt', (s) async {
    await _toReceipt(s);
    await _shoot(s, 'bat', _t('Is this the total?'), reads: _total('260.00'));
    await s.tapText('Yes');
    await s.tap(find.byIcon(Icons.payments_outlined).last);
    await _until(s, _t('All good. Submit it?'));
  }),
  _screen('p16-other', (s) =>
      _papers(s, '4826', _t('Did you buy anything for this job?'))),
  _screen('p17-slip', (s) async {
    s.server.papers!.add(paperJob(jobIdOf(26), '4826', 'Jump Start',
        paymentMethod: 'pos_card', slip: true));
    await _job(s, '4826');
    await _shoot(s, 'card', _shutter, reads: _number('4826'));
    await s.settle(s.tester, rounds: 12);
    _seen = 'invoice';
    await _shoot(s, 'invoice', _shutter, reads: _number('4826'));
    _seen = 'slip';
    await s.settle(s.tester, rounds: 12);
  }),
  _screen('p18-fuel', (s) =>
      _papers(s, '4823', _t('Did you buy the fuel for this job?'))),
  _screen('p19-fawran', (s) async {
    s.server.papers!.add(paperJob(jobIdOf(26), '4826', 'Jump Start',
        paymentMethod: 'fawran', fawran: true));
    await _papers(s, '4826', _t('Paid by Fawran'));
  }),
  _screen('p21-wrong-number', (s) async {
    await _job(s, '4821');
    await _shoot(s, 'card', _t('Is this the right job card?'),
        reads: _number('4812'));
  }),
  _screen('p22-lost', (s) async {
    await _job(s, '4821');
    await s.tapText('I don’t have this paper');
  }),
  ShotScreen('p23-free', (s) => _completed(s, total: 0)),
  _screen('p24-sent-back', (s) async {
    _sentBackJob(s.server.papers!);
    await _list(s);
    await s.tap(find.textContaining(localDigits('4818')).first);
    await _until(s, _t('Take it again'));
    await s.settle(s.tester, rounds: 10);
  }),
  _screen('p24b-sent-back-list', (s) async {
    _sentBackJob(s.server.papers!);
    await _list(s);
  }),
  _screen('p24c-home-sent-back', (s) async {
    _sentBackJob(s.server.papers!);
    await _shell(s);
  }),
  _screen('p25-submitted', (s) async {
    _submittedJobs(s.server.papers!);
    await _list(s);
    await s.tapText('Submitted');
  }),
  _screen('p26-change', (s) async {
    _submittedJobs(s.server.papers!);
    await _list(s);
    await s.tapText('Submitted');
    await s.tap(find.textContaining(localDigits('4820')).first);
    await _until(s, _t('Change something?'));
    await s.settle(s.tester, rounds: 10);
  }),
  _screen('p27-van', (s) async {
    _seen = 'bulk';
    await _list(s);
    await s.tapText('Van receipt');
    await _until(s, _shutter);
  }),
  _screen('p27b-van-what', (s) async {
    _seen = 'bulk';
    await _list(s);
    await s.tapText('Van receipt');
    await _until(s, _shutter);
    await _shoot(s, 'bulk', _t('What did you buy?'), reads: _total('3,900.00'));
  }),
  _screen('p28-van-sent', (s) async {
    _seen = 'bulk';
    await _list(s);
    await s.tapText('Van receipt');
    await _until(s, _shutter);
    await _shoot(s, 'bulk', _t('What did you buy?'), reads: _total('3,900.00'));
    await s.tapText('Batteries');
    await s.tapText('Yes');
    await s.tap(find.byIcon(Icons.account_balance_wallet_outlined).last);
    await _until(s, _t('Van receipt sent'));
  }),
  _screen('p28b-question', (s) async {
    s.server.papers!.questions = [4824];
    await _list(s);
    await s.tap(find.byIcon(Icons.help_outline_rounded).first);
  }),
  _screen('p28c-activity', (s) async {
    _sentBackJob(s.server.papers!);
    await _shell(s);
    await s.tapText('Activity');
  }),

  // ── Salary advance ─────────────────────────────────────────────────────
  ShotScreen('p29-earnings', (s) => _advance(s, advanceAnswer())),
  ShotScreen('p30-how-much', (s) async {
    await _advance(s, advanceAnswer());
    await s.tapText('Ask for an advance');
    await _keys(s, '500');
  }),
  ShotScreen('p31-sign', (s) async {
    await _advance(s, advanceAnswer());
    await s.tapText('Ask for an advance');
    await _keys(s, '500');
    await s.tapText('Next');
    await _sign(s);
  }),
  ShotScreen('p31b-terms', (s) async {
    await _advance(s, advanceAnswer());
    await s.tapText('Ask for an advance');
    await _keys(s, '500');
    await s.tapText('Next');
    await s.tapText('Read the full form');
  }),
  ShotScreen('p32-waiting', (s) => _advancePage(s,
      advanceAnswer(canAsk: false, why: 'waiting', current: anAdvance('requested')))),
  ShotScreen('p33-approved', (s) => _advancePage(s,
      advanceAnswer(canAsk: false, why: 'open', current: anAdvance('approved')))),
  ShotScreen('p34-sent', (s) => _advancePage(
      s,
      advanceAnswer(
          canAsk: false,
          why: 'open',
          current: anAdvance('approved', sent: true)))),
  ShotScreen('p35-less', (s) => _advancePage(
      s,
      advanceAnswer(
          canAsk: false,
          why: 'open',
          current: anAdvance('approved',
              amount: 1500,
              approved: 1000,
              note: 'This is the most we can do this month.')))),
  ShotScreen('p36-refused', (s) => _advancePage(
      s,
      advanceAnswer(
          current: anAdvance('refused',
              amount: 1500,
              note: 'You took one in October. Please ask again next month.')))),
  ShotScreen('p37-not-yet', (s) => _advancePage(
      s,
      advanceAnswer(canAsk: false, why: 'not_yet', more: {
        'from': '2027-02-14',
        'started': '2026-11-14',
        'three_months_on': '2027-02-14',
      }))),
  ShotScreen('p38-paying-back', (s) => _advancePage(
      s,
      advanceAnswer(
          canAsk: false,
          why: 'open',
          current: anAdvance('approved', paidBack: 340, sent: true)))),
  ShotScreen('p43-form', (s) async {
    final signature = _drawnSignature;
    await _advance(
        s,
        advanceAnswer(
            canAsk: false, why: 'open', current: anAdvance('approved')));
    s.server.papers!.form = signedForm(signature: signature);
    await s.push(const AdvanceFormScreen(advanceId: 'a1'));
    await s.settle(s.tester, rounds: 10);
  }),
];

/// A small PNG stands in for the signature on the finished form.
String get _drawnSignature {
  final png = File('assets/images/letterhead_tape.png');
  return 'data:image/png;base64,${base64Encode(png.readAsBytesSync())}';
}
