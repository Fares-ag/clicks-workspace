// Writes the Google Maps technician markers to test_visual/out/ to look at.
//
//   flutter test test_visual/van_marker_test.dart

import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:qtree_hq/core/theme.dart';
import 'package:qtree_hq/widgets/geo.dart';

void main() {
  testWidgets('van markers', (tester) async {
    await tester.runAsync(() async {
      Directory('test_visual/out').createSync(recursive: true);
      File('test_visual/out/marker-van-free.png').writeAsBytesSync(await vanMarkerPng(Hq.good, 2.8125));
      File('test_visual/out/marker-van-busy.png').writeAsBytesSync(await vanMarkerPng(Hq.info, 2.8125));
    });
  });
}
