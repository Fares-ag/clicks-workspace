import 'package:clicks_admin/features/onboarding/onboarding_logic.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('listQuery', () {
    test('status, due and inspection tabs use their own keys', () {
      expect(listQuery(page: 1, limit: 20), {'page': 1, 'limit': 20});
      expect(listQuery(page: 1, limit: 20, tab: 'due')['due'], '1');
      expect(
        listQuery(page: 1, limit: 20, tab: 'invited')['status'],
        'invited',
      );
      final q = listQuery(
        page: 2,
        limit: 20,
        tab: 'inspection:proposed',
        mine: true,
        search: 'ali',
      );
      expect(q['inspection'], 'proposed');
      expect(q.containsKey('status'), isFalse);
      expect(q['mine'], '1');
      expect(q['search'], 'ali');
    });
  });

  test('splitName keeps everything after the first word as the last name', () {
    expect(splitName('  Ali   Hassan Saleh ').first, 'Ali');
    expect(splitName('Ali Hassan Saleh').last, 'Hassan Saleh');
    expect(splitName('Ali').last, '');
    expect(splitName('').first, '');
  });

  test('a started car says what is missing', () {
    final car = CarDraft();
    expect(car.isStarted, isFalse);
    car.year = '2021';
    expect(car.isStarted, isTrue);
    expect(car.problem(1), 'Car 1: choose the make and the model');
    car
      ..makeId = 'm'
      ..modelId = 'x';
    expect(car.problem(2), 'Car 2: enter the plate number');
    car.plate = ' 123456 ';
    expect(car.problem(1), '');
    expect(car.toPayload()['plate_number'], '123456');
    expect(car.toPayload()['year'], 2021);
  });

  test('isDue is true for today and the past', () {
    final now = DateTime(2026, 12, 5, 9);
    expect(isDue(DateTime(2026, 12, 5, 22), now: now), isTrue);
    expect(isDue(DateTime(2026, 12, 1), now: now), isTrue);
    expect(isDue(DateTime(2026, 12, 6, 0, 1), now: now), isFalse);
    expect(isDue(null, now: now), isFalse);
  });

  test('money as the website shows it', () {
    expect(formatMoney(1234), 'QAR 1,234');
    expect(formatMoney(1234.5), 'QAR 1,234.50');
    expect(formatMoney(null), 'QAR 0');
  });

  test('invite messages in both languages', () {
    final en = inviteMessage(firstName: 'Ali', phone: '+97455512345');
    expect(en, contains('Hello Ali, this is Sanad RSA.'));
    expect(en, contains('enter your number 5551 2345'));
    expect(en, endsWith(customerAppLink));
    final ar = inviteMessage(
      firstName: 'علي',
      phone: '+97455512345',
      language: 'ar',
    );
    expect(ar, contains('٥٥٥١ ٢٣٤٥'));
  });

  test('a message after sign-in mentions a booked inspection', () {
    final when = DateTime(2026, 11, 28, 12, 40);
    final msg = customerMessage(
      firstName: 'Ali',
      inspection: {
        'status': 'confirmed',
        'booking': {'scheduled_for': when, 'address': 'West Bay'},
      },
    );
    expect(msg, contains('Saturday 28 November at 12:40 PM in West Bay'));
    expect(
      customerMessage(firstName: 'Ali'),
      'Hello Ali, this is Sanad RSA.\n',
    );
    final ar = visitTime(when, 'ar');
    expect(ar, 'السبت، ٢٨ نوفمبر الساعة ١٢:٤٠ م');
  });

  test('the note for a message drops the greeting', () {
    expect(
      messageNote(whatsapp: true, message: 'Hello Ali\nSee you soon.'),
      'Opened WhatsApp to the customer: “See you soon.”',
    );
    expect(
      messageNote(whatsapp: false, message: 'Hello Ali\n'),
      'Copied a message to the customer.',
    );
  });

  test('summary line', () {
    expect(
      summaryLine({
        'scope': 'mine',
        'added': 4,
        'added_week': 2,
        'signed_in': 1,
        'signed_in_rate': 25,
      }),
      'Added by you: 4 (2 in the last 7 days) · signed in to the app: 1 (25%). '
      'Choose a card to list those customers.',
    );
  });
}
