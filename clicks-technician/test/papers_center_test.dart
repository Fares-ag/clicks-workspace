import 'dart:async';

import 'package:clicks_technician/features/job_papers/data/paper_models.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_center.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_papers.dart';
import 'support/papers_app.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final phone = PapersPhone();
  final center = PapersCenter.instance;

  setUp(() async {
    await phone.start();
    phone.server
      ..add(paperJob('j1', '4821', 'Battery', question: 'battery', daysAgo: 2))
      ..add(paperJob('j2', '4823', 'Fuel Delivery', question: 'fuel'));
  });
  tearDown(phone.end);

  /// Photographs both papers of [id] and answers "from my van".
  Future<void> fill(String id, {String from = 'van'}) async {
    expect((await center.open(id)).$1, OpenResult.ready);
    for (final key in [PaperKey.jobCard, PaperKey.invoice]) {
      final photo =
          await center.addPhoto(photoBytes(), kind: key.wire, jobId: id);
      center.update(
          id, center.draft(id)!.papers.withPaper(key, Paper(photo: photo)));
    }
    center.update(id, center.draft(id)!.papers.copyWith(batteryFrom: from));
  }

  test('submitting sends the photos, then the job, and names the next job',
      () async {
    await center.start();
    expect(center.summary.toSubmit, 2);
    await fill('j1');
    final outcome = await center.submit('j1');
    expect(outcome.sent, isTrue);
    expect(outcome.next?.id, 'j2');
    expect(outcome.left, 1);
    expect(phone.papersOf('j1')['status'], 'submitted');
    expect(phone.server.photos, hasLength(2));
    expect(phone.calls('POST /api/technicians/papers/photos'), hasLength(2));
    await pumpEventQueue();
    expect(center.summary.toSubmit, 1);
    expect(center.hasWaiting, isFalse);
  });

  test('without internet it is kept, and goes by itself later', () async {
    await center.start();
    await fill('j1');
    await center.flush();
    phone.server.offline = true;
    final outcome = await center.submit('j1');
    expect(outcome.sent, isFalse);
    expect(outcome.problem, isEmpty);
    expect(center.summary.toSubmit, 1, reason: 'the technician did this one');
    expect(center.waitingEntries.single.job.reference, '4821');
    expect(phone.papersOf('j1')['status'], isNot('submitted'));

    phone.server.offline = false;
    await center.refresh();
    await center.flush();
    expect(phone.papersOf('j1')['status'], 'submitted');
    expect(center.waitingEntries, isEmpty);
  });

  test('a phone that is switched off half way loses nothing', () async {
    await center.start();
    phone.server.offline = true;
    // Never seen online before: the list was read when there was internet.
    phone.server.offline = false;
    await center.tab(PapersTab.toSubmit);
    phone.server.offline = true;
    await fill('j1');
    await center.submit('j1');
    center.stop();
    expect(center.draft('j1'), isNull);

    await center.start();
    expect(center.waitingEntries.single.job.id, 'j1');
    expect(center.summary.toSubmit, 1);
    phone.server.offline = false;
    await center.flush();
    expect(phone.papersOf('j1')['status'], 'submitted');
    expect(phone.server.photos, hasLength(2));
  });

  test('a job started without internet opens again where it was', () async {
    await center.start();
    await center.tab(PapersTab.toSubmit);
    phone.server.offline = true;
    await center.open('j1');
    final photo =
        await center.addPhoto(photoBytes(), kind: 'job_card', jobId: 'j1');
    center.update('j1',
        center.draft('j1')!.papers.withPaper(PaperKey.jobCard, Paper(photo: photo)));
    await phone.restart();
    expect((await center.open('j1')).$1, OpenResult.ready);
    final draft = center.draft('j1')!;
    expect(draft.papers.papers[PaperKey.jobCard]!.photo, photo);
    expect(draft.papers.nextPaper(draft.job), PaperKey.invoice);
    expect(center.localPhoto(photo), isNotNull);
  });

  test('another technician on the same phone sees and sends nothing of it',
      () async {
    await center.start();
    await fill('j1');
    await center.flush();
    phone.server.offline = true;
    await center.submit('j1');
    center.stop();
    await phone.signIn('tech-2');
    phone.server.offline = false;
    phone.server.calls.clear();
    await center.start();
    await center.flush();
    expect(center.waitingEntries, isEmpty);
    expect(phone.calls('PUT'), isEmpty);

    center.stop();
    await phone.signIn('tech-1');
    await center.start();
    await center.flush();
    expect(phone.papersOf('j1')['status'], 'submitted');
  });

  test('signing out in the middle of a send does not hold up the next one',
      () async {
    await center.start();
    await fill('j1');
    await center.flush();
    final slow = Completer<void>();
    phone.slow = slow.future;
    final old = center.submit('j1');
    center.stop();
    phone.slow = null;

    await phone.signIn('tech-2');
    await center.start();
    await fill('j2');
    final sent = await center.submit('j2').timeout(const Duration(seconds: 5));
    expect(sent.sent, isTrue);

    // The old answer comes at last: it changes nothing here.
    slow.complete();
    await old;
    expect(center.draft('j1'), isNull);
    expect(center.hasWaiting, isFalse);
  });

  test('a photo the server lost is sent once more', () async {
    await center.start();
    await fill('j1');
    await center.flush();
    phone.server.photos.clear();
    final outcome = await center.submit('j1');
    expect(outcome.sent, isTrue);
    expect(phone.server.photos, hasLength(2));
  });

  test('a photo the server cannot use is asked for again', () async {
    await center.start();
    phone.server.refuse['POST /api/technicians/papers/photos'] =
        (400, {'code': 'NOT_A_PHOTO'});
    await fill('j1');
    await center.flush();
    final outcome = await center.submit('j1');
    expect(outcome.sent, isFalse);
    final draft = center.draft('j1')!;
    expect(draft.papers.nextPaper(draft.job), isNotNull);
  });

  test('a number that is on another job asks for the card again', () async {
    await center.start();
    await fill('j1');
    await center.flush();
    center.update('j1', center.draft('j1')!.papers, correctedJobId: '4823');
    phone.server.refuse['PUT'] = (409, {'code': 'JOB_ID_TAKEN'});
    final outcome = await center.submit('j1');
    expect(outcome.sent, isFalse);
    expect(outcome.problem, contains('already on another'));
    final draft = center.draft('j1')!;
    expect(draft.papers.nextPaper(draft.job), PaperKey.jobCard);
    expect(draft.correctedJobId, isEmpty);
  });

  test('a job finance has checked is not sent again and again', () async {
    await center.start();
    await fill('j1');
    await center.flush();
    phone.server.refuse['PUT'] = (409, {'code': 'CHECKED'});
    final outcome = await center.submit('j1');
    expect(outcome.problem, 'Finance has already checked this one.');
    expect(center.draft('j1'), isNull);
    expect(center.hasWaiting, isFalse);
  });

  test('what is on the phone wins over the server until it is sent', () async {
    await center.start();
    await fill('j1');
    await center.flush();
    phone.server.offline = true;
    center.update(
        'j1', center.draft('j1')!.papers.copyWith(batteryFrom: 'bought'));
    await center.flush();
    phone.server.offline = false;
    await center.open('j1');
    expect(center.draft('j1')!.papers.batteryFrom, 'bought');
  });

  test('a van receipt waits for internet too', () async {
    await center.start();
    final photo = await center.addPhoto(photoBytes(), kind: 'van_receipt');
    phone.server.offline = true;
    final receipt = VanReceipt(
        clientId: PapersCenter.newId(),
        kind: VanKind.batteries,
        photo: photo,
        total: 3900,
        paidWith: PaidWith.company);
    expect(await center.addVanReceipt(receipt), isFalse);
    await phone.restart();
    expect(center.waitingVanReceipts.single.total, 3900);
    phone.server.offline = false;
    await center.flush();
    expect(center.waitingVanReceipts, isEmpty);
    expect(phone.server.van.single['kind'], 'batteries');
    expect(phone.server.van.single['paid_with'], 'company');
  });

  test('photos are taken off the phone once they are sent', () async {
    await center.start();
    await fill('j1');
    await center.submit('j1');
    await phone.restart();
    expect(
        phone.disk
            .listSync(recursive: true)
            .where((f) => f.path.contains('job_papers') && f.path.endsWith('.jpg')),
        isEmpty);
  });

  test('where it is switched off, or the server is older, nothing shows',
      () async {
    phone.server.enabled = false;
    await center.start();
    expect(center.enabled, isFalse);
    expect(await center.afterCompletion('j1'), isNull);
    phone.server.enabled = true;
    await center.refresh();
    expect(center.enabled, isTrue);
    phone.server.refuse['GET /api/technicians/papers/summary'] =
        (404, {'error': 'Not found'});
    await center.refresh();
    expect(center.enabled, isFalse);
  });

  test('only a job with nothing charged counts as free', () async {
    PapersOfJob job(num total, String method) => PapersOfJob.tryParse({
          'enabled': true,
          'needed': false,
          'job': paperJob('x', '1', 'Towing', total: total, paymentMethod: method),
          'papers': const {},
        })!;
    expect(job(0, 'cash').free, isTrue);
    expect(job(0, 'package').free, isFalse);
    expect(job(0, 'insurance').free, isFalse);
    expect(job(100, 'cash').free, isFalse);
  });
}
