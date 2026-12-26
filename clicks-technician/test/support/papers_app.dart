import 'dart:io';
import 'dart:typed_data';

import 'package:clicks_technician/features/job_papers/data/papers_store.dart';
import 'package:clicks_technician/features/job_papers/logic/paper_reader.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_center.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_events.dart';
import 'package:clicks_technician/features/job_papers/logic/receipt_text.dart';
import 'package:clicks_technician/features/job_papers/ui/paper_camera.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;

import 'fake_api.dart';
import 'fake_papers.dart';

/// A small real picture.
Uint8List photoBytes() =>
    img.encodeJpg(img.Image(width: 60, height: 80)..clear(img.ColorRgb8(240, 240, 240)));

class _SlowApi extends FakeApi {
  _SlowApi(this.phone, super.answer);

  final PapersPhone phone;

  @override
  Future<ResponseBody> fetch(RequestOptions options,
      Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    await phone.slow;
    return super.fetch(options, requestStream, cancelFuture);
  }
}

/// The phone and the server of a job papers test.
class PapersPhone {
  late FakePapers server;
  late Directory disk;

  /// Calls made now are answered after this, when it is set.
  Future<void>? slow;

  /// What the phone reads on the next photo.
  List<ReadLine> reads = const [];

  Future<void> start({String technician = 'tech-1'}) async {
    server = FakePapers();
    disk = Directory.systemTemp.createTempSync('papers_test');
    PapersStore.debugRoot = disk;
    PapersCenter.instance.stop();
    PapersEvents.debugReset();
    final photo = File('${disk.path}/camera.jpg')
      ..writeAsBytesSync(photoBytes());
    PaperCamera.debugPreview = (_, __) => const SizedBox.expand();
    PaperCamera.debugShoot = (_) async => photo.path;
    PaperReader.debugRead = (_) async => reads;
    await signIn(technician);
  }

  Future<void> signIn(String technician) => startFakeApi(
        _SlowApi(this, (r) => server.fetch(r) ?? json(404, {'error': 'Not found'})),
        prefs: {'technician_id': technician},
        token: 'token',
      );

  void end() {
    PapersCenter.instance.stop();
    PaperCamera.debugPreview = null;
    PaperCamera.debugShoot = null;
    PaperReader.debugRead = null;
    PapersStore.debugRoot = null;
    try {
      disk.deleteSync(recursive: true);
    } catch (_) {}
  }

  /// The app was closed and opened again.
  Future<void> restart() async {
    PapersCenter.instance.stop();
    await PapersCenter.instance.start();
  }

  /// The calls of one kind: `calls('PUT')`.
  Iterable<(String, Object?)> calls(String start) =>
      server.calls.where((c) => c.$1.startsWith(start));

  Map<String, dynamic> papersOf(String id) =>
      (server.jobs[id]!['papers'] as Map).cast<String, dynamic>();
}

List<ReadLine> numberOnPaper(String number) => [
      ReadLine('NO. $number', x1: 300, y1: 40, x2: 420, y2: 40, height: 30),
    ];

List<ReadLine> totalOnReceipt(String total) => [
      const ReadLine('TOTAL', x1: 40, y1: 200, x2: 110, y2: 200),
      ReadLine(total, x1: 300, y1: 200, x2: 380, y2: 200),
    ];

/// Files are read and photos made smaller for real: waits for [finder].
Future<void> until(WidgetTester tester, Finder finder) async {
  for (var i = 0; i < 150 && finder.evaluate().isEmpty; i++) {
    await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 20)));
    await tester.pump(const Duration(milliseconds: 60));
  }
  expect(finder, findsWidgets);
  await tester.pump(const Duration(milliseconds: 400));
}

/// Lets what is waiting on the phone go to the server, with the test's own
/// clock. Never await `flush()` in `runAsync`: a run that began in the test's
/// clock would then never finish.
Future<void> sendWaiting(WidgetTester tester) async {
  PapersCenter.instance.flush();
  for (var i = 0; i < 25; i++) {
    await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 15)));
    await tester.pump(const Duration(milliseconds: 60));
  }
}
