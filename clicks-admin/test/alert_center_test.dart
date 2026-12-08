import 'package:flutter_test/flutter_test.dart';

import 'package:clicks_admin/core/session/alert_center.dart';
import 'package:clicks_admin/core/socket/admin_socket_service.dart';

AdminSocketEvent _e(AdminNotificationType t, String id) =>
    AdminSocketEvent(type: t, data: const {}, id: id);

void main() {
  test('an SOS goes before bookings and jobs, after earlier SOS', () {
    var q = <AdminSocketEvent>[];
    q = AlertCenter.enqueue(q, _e(AdminNotificationType.serviceRequest, 'b1'));
    q = AlertCenter.enqueue(q, _e(AdminNotificationType.sos, 's1'));
    q = AlertCenter.enqueue(q, _e(AdminNotificationType.jobHandBack, 'j1'));
    q = AlertCenter.enqueue(q, _e(AdminNotificationType.sosEscalated, 's2'));
    expect(q.map((e) => e.id).toList(), ['s1', 's2', 'b1', 'j1']);
  });

  test(
    'the same record is shown once (an escalation replaces the first alert)',
    () {
      var q = <AdminSocketEvent>[];
      q = AlertCenter.enqueue(q, _e(AdminNotificationType.sos, 's1'));
      q = AlertCenter.enqueue(q, _e(AdminNotificationType.sosEscalated, 's1'));
      expect(q.length, 1);
      expect(q.single.type, AdminNotificationType.sosEscalated);
    },
  );

  test('hold requests and hand-backs open the job', () {
    expect(
      AdminSocketService.notificationId(AdminNotificationType.holdRequest, {
        'job_id': 'j9',
      }),
      'j9',
    );
    expect(
      AdminSocketService.notificationId(AdminNotificationType.jobHandBack, {
        'job_id': 'j8',
      }),
      'j8',
    );
  });
}
