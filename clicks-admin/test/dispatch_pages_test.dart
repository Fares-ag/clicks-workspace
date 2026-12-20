import 'package:clicks_admin/core/auth/staff_countries.dart';
import 'package:clicks_admin/core/helper/cache_helper.dart';
import 'package:clicks_admin/features/jobs/dispatch_list.dart' show formatQar;
import 'package:clicks_admin/features/jobs/job_list_query.dart';
import 'package:clicks_admin/features/leads/lead_list_query.dart';
import 'package:clicks_admin/features/live_map/live_map_utils.dart';
import 'package:clicks_admin/features/service_requests/booking_rules.dart';
import 'package:clicks_admin/features/sos/sos_rules.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Jobs list query (website buildJobListQueryParams)', () {
    test('search is always sent; empty filters are left out', () {
      expect(jobListQuery(), {'search': ''});
      expect(jobListQuery(search: '  5551 '), {'search': '5551'});
    });

    test('a tapped card wins over the Filter menu status', () {
      const f = JobFilters(status: 'pending', technician: 'Ali Khan');
      expect(jobListQuery(filters: f), {
        'search': '',
        'status': 'pending',
        'technician': 'Ali Khan',
      });
      expect(jobListQuery(filters: f, kpi: 'en_route'), {
        'search': '',
        'kpi': 'en_route',
        'technician': 'Ali Khan',
      });
    });

    test('every filter goes by its website name', () {
      const f = JobFilters(
        dateFrom: '2026-12-01',
        dateTo: '2026-12-05',
        timeFrom: '08:00',
        timeTo: '17:30',
        paymentStatus: 'unpaid',
        jobType: 'Towing',
        source: 'src1',
        jobOrigin: 'business',
      );
      expect(jobListQuery(filters: f), {
        'search': '',
        'dateFrom': '2026-12-01',
        'dateTo': '2026-12-05',
        'timeFrom': '08:00',
        'timeTo': '17:30',
        'paymentStatus': 'unpaid',
        'jobType': 'Towing',
        'source': 'src1',
        'jobOrigin': 'business',
      });
      expect(f.activeCount, 8);
      expect(f.hasDates, isTrue);
    });

    test('stats share the filters but never status or card', () {
      const f = JobFilters(status: 'completed', jobType: 'Towing');
      expect(jobStatsQuery(search: 'x', filters: f), {
        'search': 'x',
        'jobType': 'Towing',
      });
    });

    test('copyWith and equality', () {
      const a = JobFilters(status: 'pending');
      expect(a.copyWith(status: ''), JobFilters.empty);
      expect(
        a.copyWith(source: 's'),
        const JobFilters(status: 'pending', source: 's'),
      );
    });
  });

  group('Job card helpers', () {
    test('when follows the tapped card, else the scheduled time', () {
      final job = {
        'dateTime': '2026-12-01T08:00:00Z',
        'completed_at': '2026-12-03T10:00:00Z',
        'garage': {'sent_at': '2026-12-01T09:00:00Z'},
      };
      final plain = jobWhen(job, null);
      expect(plain.at, '2026-12-01T08:00:00Z');
      expect(plain.label, isNull);
      final done = jobWhen(job, 'completedToday');
      expect(done.at, '2026-12-03T10:00:00Z');
      expect(done.label, 'Completed');
      expect(done.showScheduled, isTrue);
      final garage = jobWhen(job, 'at_garage');
      expect(garage.at, '2026-12-01T09:00:00Z');
      expect(garage.showScheduled, isFalse);
      // A missing time falls back to the scheduled one.
      expect(jobWhen(job, 'cancelledToday').at, '2026-12-01T08:00:00Z');
    });

    test('job id: typed reference, else # and the last 6', () {
      expect(jobDisplayId({'job_reference': 'J-77'}), 'J-77');
      expect(jobDisplayId({'_id': '65a1b2c3d4e5f6a7b8c9d0e1'}), '#c9d0e1');
      expect(jobDisplayId({}), 'N/A');
    });

    test('hold reason is cut at 60 characters', () {
      expect(holdReasonLine(''), '');
      expect(holdReasonLine('Waiting for part'), 'On hold: Waiting for part');
      final long = 'a' * 70;
      expect(holdReasonLine(long), 'On hold: ${'a' * 60}…');
    });

    test('inspection fee tag only when dispatch waits or must act', () {
      expect(inspectionFeeTag({}), isNull);
      expect(
        inspectionFeeTag({
          'inspection_fee': {'status': 'due'},
        })?.label,
        'Awaiting inspection fee',
      );
      expect(
        inspectionFeeTag({
          'inspection_fee': {'status': 'expired'},
        })?.alert,
        isTrue,
      );
      expect(
        inspectionFeeTag({
          'job_status': 'pending',
          'inspection_fee': {'status': 'paid'},
        })?.label,
        'Fee paid: assign a technician',
      );
      expect(
        inspectionFeeTag({
          'job_status': 'pending',
          'assignedTechnician': {'_id': 't'},
          'inspection_fee': {'status': 'paid'},
        }),
        isNull,
      );
    });

    test('stats are read safely; revenue only when the server sent it', () {
      const s = JobStats({
        'scopedByDate': true,
        'jobs': {'createdToday': 4, 'cancelled': '2'},
        'earnings': {'today': 1234.5},
      });
      expect(s.scopedByDate, isTrue);
      expect(s.createdOrScheduled, 4);
      expect(s.cancelledToday, 2);
      expect(s.hasRevenue, isTrue);
      expect(s.revenueToday, 1234.5);
      expect(const JobStats({}).hasRevenue, isFalse);
      expect(const JobStats({}).count('open'), 0);
    });

    test('money reads QAR 1,234 or QAR 1,234.50', () {
      expect(formatQar(1234), 'QAR 1,234');
      expect(formatQar(1234.5), 'QAR 1,234.50');
      expect(formatQar(null), '—');
    });

    test('money is in the currency of the chosen country', () {
      CacheHelper.debugUserProfile = {
        'role': 'Admin',
        StaffCountries.profileKey: [
          {'code': 'QA', 'currency': 'QAR', 'role': 'Admin', 'home': true},
          {'code': 'EG', 'currency': 'EGP', 'role': 'Job Dispatcher'},
        ],
      };
      addTearDown(() {
        CacheHelper.debugUserProfile = null;
        CacheHelper.debugChosenCountry = null;
      });
      CacheHelper.debugChosenCountry = 'EG';
      expect(formatQar(1234), 'EGP 1,234');
      CacheHelper.debugChosenCountry = 'QA';
      expect(formatQar(1234.5), 'QAR 1,234.50');
      // No choice yet among several: QAR, as before.
      CacheHelper.debugChosenCountry = null;
      expect(formatQar(10), 'QAR 10');
    });
  });

  group('Leads list query (website buildLeadListQueryParams)', () {
    test('search only when typed; a card replaces the status', () {
      expect(leadListQuery(), isEmpty);
      const f = LeadFilters(status: 'open', timing: 'scheduled');
      expect(leadListQuery(search: ' Ali ', filters: f), {
        'search': 'Ali',
        'status': 'open',
        'timing': 'scheduled',
      });
      expect(leadListQuery(filters: f, kpi: 'lostToday'), {
        'timing': 'scheduled',
        'kpi': 'lostToday',
      });
      expect(leadStatsQuery(filters: f), {'timing': 'scheduled'});
      expect(f.activeCount, 2);
    });

    test('when follows the tapped card; lost falls back to updatedAt', () {
      final lead = {'createdAt': 'c', 'converted_at': 'v', 'updatedAt': 'u'};
      expect(leadWhen(lead, null).at, 'c');
      expect(leadWhen(lead, 'convertedToday').label, 'Converted');
      expect(leadWhen(lead, 'convertedToday').at, 'v');
      expect(leadWhen(lead, 'lostToday').at, 'u');
      expect(leadWhen(lead, 'open').at, 'c');
    });

    test('lead ref and status words', () {
      expect(shortRef('65a1b2c3d4e5f6a7b8c9d0e1'), '#B8C9D0E1');
      expect(shortRef(null), '#');
      expect(shortRef('abc'), '#ABC');
      expect(leadStatusLabel('qualified'), 'Qualified');
      expect(isOpenLeadStatus('contacted'), isTrue);
      expect(isOpenLeadStatus('lost'), isFalse);
      expect(
        const LeadStats({
          'leads': {'open': 3},
        }).count('open'),
        3,
      );
    });
  });

  group('Service requests (ServiceRequestsInbox)', () {
    final now = DateTime.utc(2026, 12, 5, 12, 0);

    test('query: search always, status and timing when set', () {
      expect(bookingListQuery(), {'search': ''});
      expect(bookingListQuery(status: 'pending', timing: 'scheduled'), {
        'search': '',
        'status': 'pending',
        'timing': 'scheduled',
      });
    });

    test('waiting is counted live, only for pending with no job', () {
      final row = {'status': 'pending', 'createdAt': '2026-12-05T10:55:00Z'};
      expect(bookingWaitingMinutes(row, now), 65);
      expect(bookingWaitingLabel(65), '1 h 5 min');
      expect(bookingWaitingLabel(60), '1 h');
      expect(bookingWaitingLabel(12), '12 min');
      expect(bookingWaitingMinutes({...row, 'job_id': 'j1'}, now), isNull);
      expect(
        bookingWaitingMinutes({'status': 'assigned', 'createdAt': 'x'}, now),
        isNull,
      );
      expect(bookingIsLate(row, 65, 30), isTrue);
      expect(bookingIsLate(row, 10, 30), isFalse);
      expect(bookingIsLate({'unanswered': true}, 1, 0), isTrue);
    });

    test('ref, place, vehicle and offers', () {
      expect(
        bookingRef({'service_request_id': '65a1b2c3d4e5f6a7b8c9d0e1'}),
        '#B8C9D0E1',
      );
      expect(bookingRef({'kind': 'free_inspection_offer'}), 'Not booked yet');
      expect(
        bookingPlace({
          'location': {'address': '', 'source': 'pin'},
        }),
        'Pin on the map',
      );
      expect(
        bookingPlace({
          'location': {'address': '', 'source': 'gps'},
        }),
        'The phone’s location',
      );
      expect(
        bookingVehicle({
          'vehicle': {
            'year': 2020,
            'color': 'Unknown',
            'make': 'Toyota',
            'model': 'Camry',
            'plate': '123',
          },
        }),
        '2020 Toyota Camry 123',
      );
      expect(bookingPhotosLabel(1), '1 photo');
      expect(bookingPhotosLabel(3), '3 photos');
      expect(
        bookingStatusStyle('time_requested').$1,
        'Customer asked for another time',
      );
      expect(bookingStatusStyle('weird').$1, 'Pending');
      expect(bookingCanOpenLead({'status': 'assigned'}), isFalse);
      expect(
        bookingCanOpenLead({'status': 'assigned', 'lead_id': 'l'}),
        isTrue,
      );
    });
  });

  group('SOS inbox (SOSInbox.jsx)', () {
    final now = DateTime.utc(2026, 12, 5, 12, 0);

    test('the live queue is read oldest first', () {
      expect(sosListQuery(), {'search': ''});
      expect(sosListQuery(status: 'pending'), {
        'search': '',
        'status': 'pending',
        'sort': 'oldest',
      });
      expect(sosListQuery(status: 'cancelled', search: 'a'), {
        'search': 'a',
        'status': 'cancelled',
      });
    });

    test('age: m:ss, warn at 2 min, urgent at 5 min', () {
      final row = {'createdAt': '2026-12-05T11:55:53Z'};
      expect(sosAgeSeconds(row, now), 247);
      expect(formatSosAge(247), '4:07');
      expect(sosAgeLevel(119), 0);
      expect(sosAgeLevel(120), 1);
      expect(sosAgeLevel(300), 2);
      expect(sosAgeSeconds({'age_seconds': 9}, now), 9);
    });

    test('open means pending or in call with no job', () {
      expect(isSosRowOpen({'status': 'pending'}), isTrue);
      expect(isSosRowOpen({'status': 'in_call', 'job_id': 'j'}), isFalse);
      expect(isSosRowOpen({'status': 'expired'}), isFalse);
    });

    test('status words follow the job once there is one', () {
      expect(sosStatusStyle('in_call').$1, 'In Call');
      expect(sosStatusStyle('scheduled').$1, 'Booked for later');
      expect(sosStatusStyle('en_route').$1, 'En route');
      expect(sosStatusStyle('pending').$1, 'Pending');
      expect(
        sosDisplayStatus({'status': 'accepted', 'job_status': 'arrived'}),
        'arrived',
      );
    });

    test('reason, holder, id and refusals', () {
      expect(
        sosReason({'status': 'cancelled', 'cancel_reason': 'privacy'}),
        'Changed my mind',
      );
      expect(sosReason({'status': 'cancelled'}), '—');
      expect(
        sosReason({'status': 'not_a_job', 'outcome_reason': 'Prank'}),
        'Prank',
      );
      expect(sosReason({'status': 'pending'}), '');
      final held = {
        'status': 'in_call',
        'claimed_by': {'id': 'me', 'name': 'Sara'},
      };
      expect(sosHolderLabel(held, 'me'), 'With you');
      expect(sosHolderLabel(held, 'other'), 'With Sara');
      expect(sosHolderLabel({'status': 'pending'}, 'me'), '');
      expect(sosShortId({'sos_id': '65a1b2c3d4e5f6a7b8c9d0e1'}), '#B8C9D0E1');
      expect(
        sosErrorMessage({
          'code': 'SOS_ALREADY_CLAIMED',
          'claimed_by': {'name': 'Omar'},
        }),
        'Omar is already working on this SOS.',
      );
      expect(
        sosErrorMessage({'code': 'SOS_QUEUE_EMPTY'}),
        'No unclaimed pending SOS.',
      );
      expect(sosErrorMessage({'error': 'Nope'}), 'Nope');
      expect(sosErrorMessage(null, 'Failed'), 'Failed');
    });
  });

  group('Live map (liveMapUtils.js)', () {
    final now = DateTime.now().toUtc();
    String ago(int s) => now.subtract(Duration(seconds: s)).toIso8601String();

    test('disconnected count covers working technicians only', () {
      final techs = [
        {'currentStatus': 'Online', 'lastHeartbeatAt': ago(5)},
        {'currentStatus': 'On Job', 'lastHeartbeatAt': ago(120)},
        {'currentStatus': 'Offline', 'lastHeartbeatAt': ago(120)},
      ];
      expect(countVisibleStaleTechnicians(techs), 1);
    });

    test('presence words and vehicle line', () {
      expect(
        presenceSuffix({'lastHeartbeatAt': ago(5), 'lastLocationAt': ago(5)}),
        'Live',
      );
      expect(
        presenceSuffix({'lastHeartbeatAt': ago(5), 'lastLocationAt': ago(300)}),
        'Connected',
      );
      expect(presenceSuffix({'lastHeartbeatAt': ago(300)}), 'Disconnected');
      expect(techVehicleLine({}), 'No vehicle assigned');
      expect(
        techVehicleLine({
          'vehicle': {'make': 'Isuzu', 'model': 'NPR', 'plateNumber': '4455'},
        }),
        'Isuzu NPR - 4455',
      );
    });

    test('vehicles listed once each, with their technician', () {
      final list = vehiclesOf([
        {
          '_id': 't1',
          'firstName': 'Ali',
          'lastName': 'K',
          'vehicle': {
            '_id': 'v1',
            'make': 'A',
            'model': 'B',
            'plateNumber': '1',
          },
        },
        {
          '_id': 't2',
          'vehicle': {'_id': 'v1'},
        },
        {'_id': 't3'},
      ]);
      expect(list.length, 1);
      expect(list.first.techName, 'Ali K');
      expect(list.first.techId, 't1');
    });

    test('socket-only technicians are kept 45 s; offline echoes 30 s', () {
      final t = {
        '_id': 'x',
        'currentStatus': 'Online',
        '_socketPresenceAt': ago(30),
      };
      expect(isSocketOnlyPreserved(t, {}), isTrue);
      expect(
        isSocketOnlyPreserved({...t, '_socketPresenceAt': ago(50)}, {}),
        isFalse,
      );
      expect(
        isOfflineEcho(DateTime.now().subtract(const Duration(seconds: 10))),
        isTrue,
      );
      expect(
        isOfflineEcho(DateTime.now().subtract(const Duration(seconds: 40))),
        isFalse,
      );
      expect(isOfflineEcho(null), isFalse);
    });
  });
}
