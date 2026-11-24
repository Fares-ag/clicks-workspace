// Rules for the Arabic text, found on a phone in Arabic: the brand was
// written "Sanad" in Latin letters, and the services a package does not
// cover were listed by their English names.
import 'dart:convert';
import 'dart:io';

import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:clicks_user/core/helper/service_labels.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _load(String language) =>
    jsonDecode(File('assets/translations/$language.json').readAsStringSync())
        as Map<String, dynamic>;

Iterable<String> _texts(Object? node) sync* {
  if (node is String) yield node;
  if (node is Map) {
    for (final value in node.values) {
      yield* _texts(value);
    }
  }
}

void main() {
  test('the brand is written سند in Arabic text', () {
    final latin = _texts(_load('ar')).where((t) => t.contains('Sanad'));
    expect(latin, isEmpty);
  });

  test('every service a package can exclude has a name in both languages', () {
    for (final language in ['en', 'ar']) {
      final services = _load(language)['services'] as Map<String, dynamic>;
      for (final type in ['SOS', 'Towing', 'Jump Start', 'Breakdown Vehicle']) {
        final key = serviceTypeKey(type).split('.').last;
        expect(services[key], isA<String>(),
            reason: '$language has no name for "$type" (services.$key)');
        expect((services[key] as String).trim(), isNotEmpty);
      }
    }
  });

  test('a timed-out request is never shown as raw exception text', () {
    final timeout = DioException.receiveTimeout(
      timeout: const Duration(seconds: 30),
      requestOptions: RequestOptions(path: '/api/membership/checkout'),
    );
    final shown = bookingThrownMessage(timeout);
    expect(shown, isNot(contains('DioException')));
    expect(shown, isNot(contains('receiveTimeout')));
  });
}
