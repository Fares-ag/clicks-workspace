import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:flutter_test/flutter_test.dart';

/// A request started on the customer's watch (or car, or another phone)
/// reaches this phone as server events. On Home nothing listened for them, so
/// the phone stayed on Home for the whole rescue (found on the owner's phone
/// and watch, 12 Dec 2026). The phone now asks for its session again, which
/// opens the live screen.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late SosCubit cubit;
  late List<String> asked;
  final original = SosCubit.openStartedElsewhere;

  setUp(() {
    asked = <String>[];
    SosCubit.openStartedElsewhere = asked.add;
    cubit = SosCubit(CustomerSocketService());
  });

  tearDown(() async {
    SosCubit.openStartedElsewhere = original;
    await cubit.close();
  });

  test('a request created elsewhere asks the phone to open it', () {
    cubit.socketService.onSosCreated!({'sos_id': 'sos-watch-1'});

    expect(cubit.state, isA<SosCreated>());
    expect(cubit.sosId, 'sos-watch-1');
    expect(asked, ['sosCreated']);
  });

  test('the same request announced twice asks only once', () {
    cubit.socketService.onSosCreated!({'sos_id': 'sos-watch-1'});
    cubit.socketService.onSosCreated!({'sos_id': 'sos-watch-1'});

    expect(asked, ['sosCreated']);
  });

  test('an announcement with no request id is ignored', () {
    cubit.socketService.onSosCreated!(<String, dynamic>{});

    expect(cubit.state, isA<SosInitial>());
    expect(asked, isEmpty);
  });

  test('a dispatcher answering, and a technician being assigned, ask too', () {
    cubit.socketService.onSosInCall!({'sos_id': 'sos-watch-1'});
    cubit.socketService.onTechnicianAssigned!({
      'sos_id': 'sos-watch-1',
      'job_id': 'job-1',
      'technician': {'name': 'Ahmed'},
    });

    expect(asked, ['sosInCall', 'technicianAssigned']);
  });
}
