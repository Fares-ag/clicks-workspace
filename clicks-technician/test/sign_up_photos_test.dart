import 'package:clicks_technician/core/helper/account_errors.dart';
import 'package:clicks_technician/features/auth/register/logic/services/document_photo.dart';
import 'package:clicks_technician/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

Response<dynamic> answer(int status, [dynamic data]) {
  return Response(
    requestOptions: RequestOptions(path: '/x'),
    statusCode: status,
    data: data,
  );
}

/// Sign-up failed whenever a document photo was over the server's 5 MB
/// limit, which a phone camera photo usually is, and the message blamed
/// "network / Azure uploads".
void main() {
  group('sending the sign-up application', () {
    test('a photo the server will not take is named as the cause', () {
      expect(RegisterCubit.submitProblem(answer(413, '<html>too large</html>')), contains('too large'));
      expect(RegisterCubit.submitProblem(answer(400, {'error': 'File too large'})), contains('too large'));
      expect(
        RegisterCubit.submitProblem(answer(400, {'error': 'Unsupported file type: image/bmp'})),
        contains('not supported'),
      );
    });

    test('other refusals keep the server\'s reason', () {
      expect(
        RegisterCubit.submitProblem(answer(409, {'error': 'Phone number or email already registered'})),
        'Phone number or email already registered',
      );
      expect(
        RegisterCubit.submitProblem(answer(500, {'error': 'Registration failed', 'details': 'BSONObj size'})),
        AccountErrors.serverProblem,
      );
    });
  });

  group('a document photo before it is sent', () {
    test('a normal phone photo, scaled down, is accepted', () {
      expect(DocumentPhoto.problem(name: 'scaled_IMG_0012.jpg', bytes: 380 * 1024), isNull);
      expect(DocumentPhoto.problem(name: 'licence.PNG', bytes: 900 * 1024), isNull);
      expect(DocumentPhoto.problem(name: 'permit.heic', bytes: DocumentPhoto.maxBytes), isNull);
    });

    test('a photo over the limit is refused, and the message says why', () {
      final problem = DocumentPhoto.problem(name: 'IMG_0012.jpg', bytes: 6 * 1024 * 1024);
      expect(problem, contains('too large'));
    });

    test('a file the server would refuse by type is refused here', () {
      expect(DocumentPhoto.problem(name: 'scan.bmp', bytes: 1000), contains('not supported'));
      expect(DocumentPhoto.problem(name: 'noextension', bytes: 1000), contains('not supported'));
    });

    test('five photos at the limit still fit in one database record', () {
      // Stored as base64 text (4 characters for every 3 bytes) in a record
      // that can hold 16 MB.
      final stored = 5 * (DocumentPhoto.maxBytes * 4 / 3);
      expect(stored, lessThan(16 * 1024 * 1024));
      // And each is under the server's 5 MB per-file limit.
      expect(DocumentPhoto.maxBytes, lessThan(5 * 1024 * 1024));
    });
  });
}
