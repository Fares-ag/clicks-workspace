// Saved cards: what the app reads from the server, the "how would you like
// to pay" sheet, and the Payment cards screen.
//
// Without the translation files loaded a text shows its key, so the tests
// look for keys.
import 'dart:io';

import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/features/home/skipcash_api.dart';
import 'package:clicks_user/features/payment_cards/payment_cards_screen.dart';
import 'package:clicks_user/features/payment_cards/saved_cards.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

const _visa = SavedCard(id: 'c1', brand: 'visa', last4: '1111', expiry: '03/2031');
const _master = SavedCard(id: 'c2', brand: 'mastercard', last4: '4444', expiry: '11/2028');
const _old = SavedCard(
  id: 'c3',
  brand: 'visa',
  last4: '0002',
  expiry: '01/2024',
  expired: true,
);

Future<void> _pump(WidgetTester tester, Widget home) async {
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => MaterialApp(home: home),
    ),
  );
  await tester.pump();
}

void main() {
  tearDown(() => PublicConfig.savedCards = false);

  test('a card as the server sends it', () {
    final card = SavedCard.fromJson(const {
      'id': 'abc',
      'brand': 'mastercard',
      'last4': '4444',
      'expiry': '11/2028',
      'expired': false,
      'added_at': '2026-11-20T10:00:00.000Z',
    })!;
    expect(card.id, 'abc');
    expect(card.brand, 'mastercard');
    expect(card.last4, '4444');
    expect(card.expiry, '11/2028');
    expect(card.expired, isFalse);
    expect(card.brandName, 'cards.brand_mastercard');
    expect(card.expiryLine, 'cards.expires');
  });

  test('a card SkipCash could not describe still has a name', () {
    final card = SavedCard.fromJson(const {'id': 'abc'})!;
    expect(card.brandName, 'cards.brand_card');
    expect(card.label, 'cards.brand_card');
    expect(card.expiryLine, isNull);
    expect(SavedCard.fromJson(const {'brand': 'visa'}), isNull);
    expect(SavedCard.fromJson('nonsense'), isNull);
  });

  test('an expired card says so', () {
    expect(_old.expiryLine, 'cards.expired');
  });

  test('the choice carries the card to pay with, or none for the page', () {
    expect(const PaymentChoice.page().cardId, isNull);
    expect(const PaymentChoice.page().checkoutNote, isNull);
    expect(const PaymentChoice.saved(_visa).cardId, 'c1');
    expect(const PaymentChoice.saved(_visa).checkoutNote, contains('cards.bank_code_note'));
  });

  test('a refused saved card is told apart from other payment errors', () {
    for (final code in [
      'SAVED_CARD_NOT_FOUND',
      'SAVED_CARD_EXPIRED',
      'SAVED_CARD_REJECTED',
      'SAVED_CARD_UNAVAILABLE',
      'CHECKOUT_IN_PROGRESS',
    ]) {
      expect(SkipcashException(code, 'x').savedCardProblem, isTrue, reason: code);
    }
    expect(const SkipcashException('SKIPCASH_DISABLED', 'x').savedCardProblem, isFalse);
    expect(const SkipcashException(null, 'x').savedCardProblem, isFalse);
  });

  testWidgets('with saved cards off nothing is asked: the ordinary page',
      (tester) async {
    PublicConfig.savedCards = false;
    PaymentChoice? choice;
    await _pump(
      tester,
      Builder(
        builder: (context) => TextButton(
          onPressed: () async => choice = await choosePayment(context),
          child: const Text('pay'),
        ),
      ),
    );
    await tester.tap(find.text('pay'));
    await tester.pump();
    expect(choice, isNotNull);
    expect(choice!.cardId, isNull);
    expect(find.byType(PaymentChoiceSheet), findsNothing);
  });

  testWidgets('the sheet offers each card and the ordinary page', (tester) async {
    PaymentChoice? choice;
    var answered = false;
    await _pump(
      tester,
      Builder(
        builder: (context) => TextButton(
          onPressed: () async {
            choice = await showPaymentChoiceSheet(context, const [_visa, _master]);
            answered = true;
          },
          child: const Text('pay'),
        ),
      ),
    );

    await tester.tap(find.text('pay'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('saved_card_c1')), findsOneWidget);
    expect(find.byKey(const Key('saved_card_c2')), findsOneWidget);
    expect(find.byKey(const Key('pay_another_way')), findsOneWidget);

    await tester.tap(find.byKey(const Key('saved_card_c2')));
    await tester.pumpAndSettle();
    expect(answered, isTrue);
    expect(choice?.cardId, 'c2');

    await tester.tap(find.text('pay'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('pay_another_way')));
    await tester.pumpAndSettle();
    expect(choice, isNotNull);
    expect(choice!.cardId, isNull);
  });

  testWidgets('closing the sheet pays nothing', (tester) async {
    PaymentChoice? choice = const PaymentChoice.page();
    await _pump(
      tester,
      Builder(
        builder: (context) => TextButton(
          onPressed: () async =>
              choice = await showPaymentChoiceSheet(context, const [_visa]),
          child: const Text('pay'),
        ),
      ),
    );
    await tester.tap(find.text('pay'));
    await tester.pumpAndSettle();
    // Tap the dimmed area above the sheet.
    await tester.tapAt(const Offset(195, 40));
    await tester.pumpAndSettle();
    expect(choice, isNull);
  });

  testWidgets('Payment cards lists the cards and removes one after asking',
      (tester) async {
    final removed = <String>[];
    await _pump(
      tester,
      PaymentCardsScreen(
        load: () async => const [_visa, _old],
        remove: (id) async {
          removed.add(id);
          return const [_old];
        },
      ),
    );
    await tester.pump();
    expect(find.byKey(const Key('card_row_c1')), findsOneWidget);
    expect(find.byKey(const Key('card_row_c3')), findsOneWidget);

    await tester.tap(find.byKey(const Key('remove_card_c1')));
    await tester.pumpAndSettle();
    // Asked first; nothing removed yet.
    expect(removed, isEmpty);
    await tester.tap(find.byKey(const Key('confirm_remove_card')));
    await tester.pumpAndSettle();
    expect(removed, ['c1']);
    expect(find.byKey(const Key('card_row_c1')), findsNothing);
    expect(find.byKey(const Key('card_row_c3')), findsOneWidget);
  });

  testWidgets('saying no keeps the card', (tester) async {
    var calls = 0;
    await _pump(
      tester,
      PaymentCardsScreen(
        load: () async => const [_visa],
        remove: (id) async {
          calls += 1;
          return const [];
        },
      ),
    );
    await tester.pump();
    await tester.tap(find.byKey(const Key('remove_card_c1')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('common.cancel'));
    await tester.pumpAndSettle();
    expect(calls, 0);
    expect(find.byKey(const Key('card_row_c1')), findsOneWidget);
  });

  testWidgets('a removal that fails leaves the card where it was', (tester) async {
    await _pump(
      tester,
      PaymentCardsScreen(
        load: () async => const [_visa],
        remove: (id) async => null,
      ),
    );
    await tester.pump();
    await tester.tap(find.byKey(const Key('remove_card_c1')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('confirm_remove_card')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('card_row_c1')), findsOneWidget);
  });

  testWidgets('no cards: says how a card gets saved', (tester) async {
    await _pump(tester, PaymentCardsScreen(load: () async => const []));
    await tester.pump();
    expect(find.text('cards.none_title'), findsOneWidget);
    expect(find.text('cards.none_body'), findsOneWidget);
  });

  testWidgets('a list that cannot be read offers to try again', (tester) async {
    var attempts = 0;
    await _pump(
      tester,
      PaymentCardsScreen(
        load: () async {
          attempts += 1;
          if (attempts == 1) throw Exception('offline');
          return const [_visa];
        },
      ),
    );
    await tester.pump();
    expect(find.text('cards.load_failed'), findsOneWidget);
    await tester.tap(find.text('settings.try_again'));
    await tester.pump();
    await tester.pump();
    expect(find.byKey(const Key('card_row_c1')), findsOneWidget);
  });

  test('every card text exists in English and Arabic', () {
    for (final lang in ['en', 'ar']) {
      final source = File('assets/translations/$lang.json').readAsStringSync();
      for (final key in [
        'title',
        'none_title',
        'none_body',
        'ending',
        'expires',
        'expired',
        'brand_visa',
        'brand_mastercard',
        'brand_amex',
        'brand_card',
        'remove',
        'remove_title',
        'remove_body',
        'removed',
        'remove_failed',
        'load_failed',
        'choose_title',
        'choose_other',
        'choose_other_hint',
        'bank_code_note',
        'footer',
      ]) {
        expect(source.contains('"$key": '), isTrue, reason: '$lang cards.$key');
      }
      for (final code in [
        'SAVED_CARD_NOT_FOUND',
        'SAVED_CARD_EXPIRED',
        'SAVED_CARD_REJECTED',
        'SAVED_CARD_UNAVAILABLE',
        'CHECKOUT_IN_PROGRESS',
      ]) {
        expect(source.contains('"$code": '), isTrue, reason: '$lang errors.$code');
      }
      expect(source.contains('"checkout_open_browser": '), isTrue, reason: lang);
    }
  });

  test('the Android app may ask the phone for its payment apps (Google Pay)', () {
    final manifest =
        File('android/app/src/main/AndroidManifest.xml').readAsStringSync();
    for (final action in [
      'org.chromium.intent.action.PAY',
      'org.chromium.intent.action.IS_READY_TO_PAY',
      'org.chromium.intent.action.UPDATE_PAYMENT_DETAILS',
    ]) {
      expect(manifest.contains(action), isTrue, reason: action);
    }
  });

  test('the payment page injects no script (Apple Pay would switch off)', () {
    // Apple Pay on a web page works inside an app only while the app adds no
    // script to the page. These are the calls that would add one.
    final source =
        File('lib/features/home/skipcash_checkout_screen.dart').readAsStringSync();
    for (final call in [
      'addJavaScriptChannel',
      'runJavaScript',
      'setOnConsoleMessage',
      'enableZoom',
    ]) {
      expect(source.contains(call), isFalse, reason: call);
    }
  });
}
