// The version the app reports (request header, minimum-version check, error
// reports) is written by hand in AppConfig. It had fallen behind the store
// version in pubspec.yaml (1.2.0+17 against 1.2.0+18).
import 'dart:io';

import 'package:clicks_user/core/config/app_config.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('AppConfig.appVersion is the version in pubspec.yaml', () {
    final line = File('pubspec.yaml')
        .readAsLinesSync()
        .firstWhere((l) => l.startsWith('version:'));
    expect(AppConfig.appVersion, line.substring('version:'.length).trim());
  });
}
