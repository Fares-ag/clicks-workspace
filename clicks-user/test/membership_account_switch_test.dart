// Packages belong to the signed-in account. Found on a phone: after signing
// out and signing in as another customer, the Services tab still said
// "My packages" for the first customer.
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

/// Answers every request with an empty JSON object, but only once [gate]
/// is opened, so a test can act while a load is still on its way.
class _GatedServer implements HttpClientAdapter {
  final Completer<void> gate = Completer<void>();
  int requests = 0;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests++;
    await gate.future;
    return ResponseBody.fromString(
      jsonEncode(const <String, dynamic>{}),
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

/// A cubit that starts out holding the first customer's package.
class _FirstCustomersCubit extends MembershipCubit {
  _FirstCustomersCubit() {
    emit(MembershipState(
      enabled: true,
      mine: [
        CustomerMembership.fromJson(const {
          'id': 'sub-1',
          'status': 'active',
          'planCode': 'wash-weekly',
          'planName': 'Weekly Wash',
          'category': 'wash',
        }),
      ],
    ));
  }
}

void main() {
  test('reset forgets the previous customer\'s packages', () {
    final cubit = _FirstCustomersCubit();
    expect(cubit.state.activeList, hasLength(1));

    cubit.reset();

    expect(cubit.state.mine, isEmpty);
    expect(cubit.state.activeList, isEmpty);
    expect(cubit.state.enabled, isFalse);
  });

  test('a load already on its way cannot undo a reset', () async {
    final server = _GatedServer();
    DioHelper.dio = Dio(
      BaseOptions(
        baseUrl: 'https://example.invalid',
        validateStatus: (s) => s != null && s < 600,
      ),
    )..httpClientAdapter = server;

    final cubit = _FirstCustomersCubit();
    final loading = cubit.load();
    for (var i = 0; i < 50 && server.requests == 0; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
    expect(server.requests, 1, reason: 'the load is waiting on the server');

    // The customer signs out while that answer is still on its way.
    cubit.reset();
    server.gate.complete();
    await loading;

    expect(cubit.state.mine, isEmpty);
    expect(cubit.state.enabled, isFalse,
        reason: 'the late answer must not be applied to the next account');
    expect(cubit.state.loading, isFalse);
  });

  test('a later load still applies', () async {
    final server = _GatedServer()..gate.complete();
    DioHelper.dio = Dio(
      BaseOptions(
        baseUrl: 'https://example.invalid',
        validateStatus: (s) => s != null && s < 600,
      ),
    )..httpClientAdapter = server;

    final cubit = _FirstCustomersCubit()..reset();
    await cubit.load();

    // Signed out in this test, so nothing of the customer's is fetched;
    // the screen gets the sample packages and no "mine".
    expect(cubit.state.enabled, isTrue);
    expect(cubit.state.mine, isEmpty);
    expect(cubit.state.loading, isFalse);
  });
}
