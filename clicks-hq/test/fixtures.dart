// Sample server answers, shaped as docs/plans/qtree-hq-api-shapes.md says.
// Used to open every screen in tests without a server.

Map<String, Object?> money(num amount, [String currency = 'QAR', num? usd]) => {
  'amount': amount,
  'currency': currency,
  'usd': usd ?? (currency == 'QAR' ? amount / 3.64 : null),
};

const _qa = {'code': 'QA', 'name': 'Qatar', 'currency': 'QAR', 'timezone': 'Asia/Qatar', 'active': true};
const _eg = {'code': 'EG', 'name': 'Egypt', 'currency': 'EGP', 'timezone': 'Africa/Cairo', 'active': false};

const _shape = {
  'type': 'Polygon',
  'coordinates': [
    [
      [51.45, 25.22],
      [51.60, 25.22],
      [51.60, 25.38],
      [51.45, 25.38],
      [51.45, 25.22],
    ],
  ],
};

List<List<int>> _week(int base) => [
  for (var d = 0; d < 7; d++) [for (var h = 0; h < 24; h++) (h * d + base) % 9],
];

final opsTotals = {
  'jobs': 800,
  'completed': 632,
  'cancelled': 90,
  'assigned': 760,
  'arrived': 700,
  'paid': 600,
  'cancel_rate': 11.3,
  'completion_rate': 79.0,
  'revenue': money(221000),
  'average_job': money(349.68),
  'minutes_to_assign': 4.2,
  'minutes_to_arrive': 23.8,
  'minutes_on_site': 31.5,
  'rating': 4.71,
  'rated': 210,
  'technicians_with_jobs': 55,
};

final customerCounts = {
  'total': 15000,
  'new': 200,
  'active': 520,
  'served_ever': 9000,
  'repeat_customers': 2100,
  'repeat_rate': 23.3,
  'new_who_booked': 80,
  'signup_to_first_job': 40.0,
};

final person = {
  'id': 'p1',
  'kind': 'admin',
  'name': 'Mona Saleh',
  'role': 'Country GM',
  'email': 'mona@example.qa',
  'active': true,
  'added': '2026-01-01T08:00:00Z',
  'last_sign_in': '2026-12-04T09:00:00Z',
  'seed_account': false,
  'new_password_asked': false,
  'two_step': true,
};

final Map<String, Object?> fixtures = {
  '/super/insights/overview': {
    'period': {'from': '2026-11-06', 'to': '2026-12-05', 'days': 30},
    'total': {
      'countries': 2,
      'jobs': 812,
      'completed': 640,
      'cancelled': 91,
      'cancel_rate': 11.2,
      'revenue_usd': 61234.5,
      'revenue_usd_complete': true,
      'technicians_with_jobs': 57,
      'new_customers': 210,
      'customers': 15890,
      'changes': {'jobs': 8.4, 'revenue_usd': -2.1, 'completed': 5.0},
      'daily': [
        for (var i = 0; i < 30; i++)
          {'day': '2026-11-${(i % 28 + 1).toString().padLeft(2, '0')}', 'jobs': 20 + i, 'revenue_usd': 1500 + i * 30, 'new_customers': 7},
      ],
    },
    'countries': [
      {
        ..._qa,
        ...opsTotals,
        'customers': customerCounts,
        'series': [],
        'changes': {'jobs': 8.1, 'revenue': -1.9, 'completed': 4.7, 'cancel_rate': -0.8},
      },
      {..._eg, 'jobs': 0, 'revenue': money(0, 'EGP'), 'changes': {}},
    ],
  },
  '/super/insights/alerts': {
    'at': '2026-12-05T09:14:02Z',
    'counts': {'urgent': 1, 'warning': 1, 'note': 1, 'total': 3},
    'alerts': [
      {
        'severity': 'urgent',
        'kind': 'sos_waiting',
        'country': 'QA',
        'country_name': 'Qatar',
        'title': 'An SOS has waited 16 minutes',
        'detail': 'Nobody has taken it.',
        'open': '/sos',
      },
      {
        'severity': 'warning',
        'kind': 'unpaid',
        'country': 'QA',
        'country_name': 'Qatar',
        'title': '12 jobs unpaid',
        'detail': 'QAR 4,200 in all.',
        'open': '/jobs',
      },
      {
        'severity': 'note',
        'kind': 'no_usd_rate',
        'country': 'EG',
        'country_name': 'Egypt',
        'title': 'No dollar rate',
        'detail': 'Set it on the website.',
        'open': null,
      },
    ],
  },
  '/super/insights/digest': {
    'day': '2026-12-04',
    'subject': 'Yesterday at Sanad RSA',
    'text': 'Yesterday at Sanad RSA\n\nQatar: 41 jobs, QAR 31,240.\n\nEgypt: not open yet.',
    'alerts': {'urgent': 1, 'warning': 1, 'note': 1, 'total': 3},
    'total': {'jobs': 41, 'completed': 38, 'revenue_usd': 8582},
  },
  '/super/insights/map/live': {
    'at': '2026-12-05T09:14:02Z',
    'total': {'online': 12, 'on_job': 7, 'sos_waiting': 1, 'jobs_under_way': 9},
    'countries': [
      {
        ..._qa,
        'center': {'lat': 25.2854, 'lng': 51.531},
        'zones': [
          {'id': 'doha', 'name': 'Doha', 'shape': _shape},
        ],
        'counts': {'online': 10, 'on_job': 6, 'without_position': 1, 'sos_waiting': 1, 'jobs_under_way': 8},
        'technicians': [
          {'id': 't1', 'name': 'Ali K', 'status': 'Online', 'lat': 25.30, 'lng': 51.50, 'stale': false},
          {'id': 't2', 'name': 'Samir H', 'status': 'On Job', 'lat': 25.28, 'lng': 51.52, 'stale': true},
        ],
        'sos': [
          {'id': 's1', 'status': 'pending', 'lat': 25.31, 'lng': 51.49, 'waiting_minutes': 4},
        ],
        'jobs': [
          {'id': 'j1', 'status': 'en_route', 'service': 'Towing', 'lat': 25.29, 'lng': 51.55},
        ],
      },
      {
        ..._eg,
        'center': {'lat': 30.04, 'lng': 31.23},
        'zones': [],
        'counts': {},
        'technicians': [],
        'sos': [],
        'jobs': [],
      },
    ],
  },
  '/super/insights/map/heat': {
    'period': {'from': '2026-11-06', 'to': '2026-12-05', 'days': 30},
    'layer': 'demand',
    'countries': [
      {
        ..._qa,
        'center': {'lat': 25.28, 'lng': 51.53},
        'layer': 'demand',
        'grid': 0.01,
        'jobs': 790,
        'points': [
          {'lat': 25.29, 'lng': 51.52, 'jobs': 41, 'weight': 41},
          {'lat': 25.35, 'lng': 51.48, 'jobs': 12, 'weight': 12},
        ],
        'busiest': [
          {'lat': 25.29, 'lng': 51.52, 'jobs': 41},
        ],
        'slowest': [],
        'zones': [
          {'id': 'doha', 'name': 'Doha', 'shape': _shape},
        ],
        'refused_pins': [
          {'lat': 25.9, 'lng': 51.1, 'kind': 'sos'},
        ],
        'idle_technicians': [
          {'lat': 25.3, 'lng': 51.5},
        ],
      },
    ],
  },
  '/super/insights/financials': {
    'month': '2026-12',
    'total': {
      'complete': false,
      'missing_rate': ['EG'],
      'jobs': 640,
      'revenue_usd': 60714.29,
      'cost_usd': 30000.0,
      'gross_profit_usd': 30714.29,
      'margin': 50.6,
      'running_costs_usd': 8000.0,
      'profit_usd': 22714.29,
      'previous_revenue_usd': 58000.0,
      'revenue_change': 4.7,
      'refunded_usd': 120.0,
      'unpaid_usd': 900.0,
      'cash_with_technicians_usd': 2100.0,
      'cash_in_boxes_usd': 5400.0,
      'forecast_revenue_usd': 61000.0,
      'target_revenue_usd': 70000.0,
      'revenue_per_job_usd': 94.87,
      'share_of_revenue': [
        {'code': 'QA', 'name': 'Qatar', 'usd': 60714.29, 'share': 100.0},
      ],
    },
    'budget': {
      'revenue': {'target': 70000, 'actual': 60714.29, 'reached': 86.7, 'forecast': 62000.5, 'forecast_reached': 88.6},
      'profit': null,
      'jobs': {'target': 800, 'actual': 640, 'reached': 80.0, 'forecast': 700, 'forecast_reached': 87.5},
      'running': true,
      'complete': false,
    },
    'countries': [
      {
        ..._qa,
        'month': '2026-12',
        'usd_rate': 3.64,
        'usd_rate_source': 'peg',
        'jobs': 640,
        'truncated': false,
        'revenue': money(221000),
        'cost': money(109200),
        'gross_profit': money(111800),
        'margin': 50.6,
        'refunded': money(437),
        'waived': money(0),
        'running_costs': money(29120),
        'field_costs': money(9120),
        'overheads': money(20000),
        'profit': money(82680),
        'year_ago': {'month': '2025-12', 'jobs': 300, 'revenue': money(109000), 'revenue_change': 102.3, 'jobs_change': 113.3},
        'head_office_fee': null,
        'tax': null,
        'previous': {'month': '2026-11', 'jobs': 600, 'revenue': money(211000), 'gross_profit': money(105000)},
        'changes': {'revenue': 4.7, 'gross_profit': 3.0, 'jobs': 6.7},
        'per_job': {'revenue': money(345), 'cost': money(170), 'gross_profit': money(175)},
        'per_technician': {'technicians': 55, 'revenue': money(4018), 'gross_profit': money(2032), 'jobs': 11.6},
        'per_online_hour': {'hours': 3200.5, 'revenue': money(69), 'gross_profit': money(35)},
        'payment_methods': [
          {'method': 'cash', 'jobs': 300, 'share': 46.9, 'revenue': money(103000)},
          {'method': 'card', 'jobs': 250, 'share': 39.1, 'revenue': money(87000)},
          {'method': 'fawran', 'jobs': 90, 'share': 14.0, 'revenue': money(31000)},
        ],
        'audit': {'audited': 500, 'not_audited': 140, 'share': 78.1},
        'settlements': {'closed': 40, 'cash_to_collect': money(90000), 'received': money(89000), 'short': money(1000), 'over': money(0)},
        'cash': {
          'with_technicians': money(7644),
          'technicians_holding': 9,
          'overdue_technicians': 2,
          'overdue': money(2100),
          'in_cash_box': money(19656),
          'received': money(89000),
          'deposited': money(70000),
        },
        'unpaid': {
          'jobs': 12,
          'amount': money(3276),
          'buckets': [
            {'key': 'week', 'label': 'Up to 7 days', 'jobs': 5, 'amount': money(1500)},
            {'key': 'month', 'label': '8 to 30 days', 'jobs': 4, 'amount': money(1000)},
            {'key': 'older', 'label': 'Over 30 days', 'jobs': 3, 'amount': money(776)},
          ],
        },
        'target': {
          'monthly_revenue': money(254800),
          'monthly_jobs': 700,
          'revenue_reached': 86.7,
          'jobs_reached': 91.4,
          'running': true,
          'days_elapsed': 5,
          'days_in_month': 31,
          'forecast_revenue': money(1370000),
          'forecast_jobs': 3968,
          'forecast_reached': 537.7,
        },
      },
      {
        ..._eg,
        'month': '2026-12',
        'usd_rate': null,
        'jobs': 0,
        'revenue': money(0, 'EGP'),
        'profit': money(0, 'EGP'),
        'changes': {},
        'unpaid': {'jobs': 0, 'amount': money(0, 'EGP'), 'buckets': []},
        'target': {},
        'cash': {},
      },
    ],
  },
  '/super/insights/financials/trend': {
    'months': ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
    'total': [
      for (final m in ['07', '08', '09', '10', '11', '12'])
        {'month': '2026-$m', 'jobs': 500, 'revenue_usd': 50000 + int.parse(m) * 1000, 'gross_profit_usd': 25000},
    ],
    'countries': [],
  },
  '/super/insights/cash-chase': {
    'at': '2026-12-05T09:14:02Z',
    'countries': [
      {
        ..._qa,
        'with_technicians': money(7644),
        'technicians_holding': 2,
        'technicians': [
          {'id': 't1', 'name': 'Ali K', 'active': true, 'cash': money(5200), 'last_settled': null, 'days_since': null, 'overdue': true},
          {
            'id': 't3',
            'name': 'Omar F',
            'active': true,
            'cash': money(2444),
            'last_settled': '2026-12-01T10:00:00Z',
            'days_since': 4,
            'overdue': false,
          },
        ],
        'unpaid_jobs': [
          {
            'id': 'j9',
            'reference': 'JOB-1234',
            'customer': 'Ahmed',
            'service': 'Towing',
            'technician': 'Ali K',
            'amount': money(450),
            'finished': '2026-10-01T10:00:00Z',
            'days': 65,
          },
        ],
      },
    ],
  },
  '/super/insights/operations': {
    'period': {'from': '2026-11-06', 'to': '2026-12-05', 'days': 30},
    'countries': [
      {
        ..._qa,
        'totals': opsTotals,
        'series': [],
        'funnel': {
          'stages': [
            {'key': 'jobs', 'label': 'Jobs made', 'value': 800, 'share': 100.0},
            {'key': 'assigned', 'label': 'Technician assigned', 'value': 760, 'share': 95.0},
            {'key': 'arrived', 'label': 'Technician arrived', 'value': 700, 'share': 87.5},
            {'key': 'completed', 'label': 'Completed', 'value': 632, 'share': 79.0},
            {'key': 'paid', 'label': 'Paid', 'value': 600, 'share': 75.0},
          ],
          'app_requests': {
            'sos': {'count': 300, 'became_jobs': 270, 'share': 90.0},
            'bookings': {'count': 120, 'became_jobs': 100, 'share': 83.3},
          },
        },
        'busy_hours': {
          'matrix': _week(1),
          'busiest': {'weekday': 4, 'hour': 19, 'jobs': 30},
        },
        'services': [
          {'service': 'Towing', 'jobs': 300, 'share': 37.5, 'completed': 250, 'revenue': money(98000)},
        ],
        'cancellations': {
          'total': 90,
          'by': [
            {'key': 'customer', 'jobs': 50, 'share': 55.6},
            {'key': 'technician', 'jobs': 20, 'share': 22.2},
            {'key': 'admin', 'jobs': 15, 'share': 16.7},
            {'key': 'unknown', 'jobs': 5, 'share': 5.6},
          ],
          'reasons': [
            {'reason': 'Customer not reachable', 'jobs': 20, 'share': 22.2},
          ],
        },
        'quality': {
          'rating': 4.71,
          'rated': 210,
          'stars': [],
          'low_ratings': 8,
          'complaints': 12,
          'complaints_per_100_jobs': 1.5,
          'refunds': 3,
          'refunded': money(437),
          'refund_rate': 0.5,
        },
        'technicians': {
          'roster': 70,
          'active': 55,
          'jobs_per_technician': 11.5,
          'hours_online': 3200.5,
          'hours_on_jobs': 900.2,
          'utilisation': 28.1,
          'top': [
            {
              'id': 't1',
              'name': 'Ali K',
              'jobs': 40,
              'completed': 38,
              'cancelled': 1,
              'revenue': money(13000),
              'rating': 4.9,
              'hours_online': 120.5,
              'jobs_per_online_hour': 0.32,
            },
          ],
          'bottom': [],
        },
        'launch': {'first_job': '2024-03-02', 'weeks': []},
      },
    ],
  },
  '/super/insights/league': {
    'technicians': 61,
    'total': {'completed': 640, 'revenue_usd': 60714.29, 'complete': true},
    'rows': [
      {
        'rank': 1,
        'id': 't1',
        'name': 'Ali K',
        'active': true,
        'country': 'QA',
        'country_name': 'Qatar',
        'given': 40,
        'completed': 38,
        'cancelled': 1,
        'completion_rate': 95.0,
        'revenue': money(13000),
        'rating': 4.9,
        'rated': 20,
        'minutes_to_arrive': 21.4,
      },
    ],
  },
  '/super/insights/dispatchers': {
    'countries': [
      {
        ..._qa,
        'sos_taken': 280,
        'minutes_to_take': 1.8,
        'people': [
          {'id': 'd1', 'name': 'Mona', 'role': 'Job Dispatcher', 'taken': 150, 'minutes_to_take': 1.5, 'slowest_minutes': 22.0},
        ],
      },
    ],
  },
  '/super/insights/shift-cover': {
    'cap_hours': 6,
    'countries': [
      {
        ..._qa,
        'jobs': _week(2),
        'minutes': [
          for (final r in _week(3)) [for (final v in r) v == 0 ? null : v * 1.5],
        ],
        'technicians': _week(4),
        'overall_minutes': 4.1,
        'timed_jobs': 700,
        'slowest': [
          {'weekday': 5, 'hour': 3, 'jobs': 6, 'minutes': 18.2, 'technicians': 1},
        ],
        'arrive_minutes': _week(5),
        'overall_arrive_minutes': 23.8,
        'arrived_jobs': 690,
        'slowest_arrivals': [],
      },
    ],
  },
  '/super/insights/customers': {
    'total': {'customers': 15890, 'new': 210, 'active': 540, 'packages_active': 300, 'packages_revenue_usd': 4100.0, 'leads': 90},
    'countries': [
      {
        ..._qa,
        'customers': customerCounts,
        'packages': {
          'active': 290,
          'holders': 280,
          'attach_rate': 1.9,
          'sold': 40,
          'revenue': money(14900),
          'ended': 12,
          'services_used': 85,
          'plans': [],
        },
        'leads': {
          'total': 90,
          'per_day': 3.0,
          'converted': 30,
          'lost': 20,
          'open': 40,
          'conversion': 33.3,
          'sources': [
            {'source': 'Instagram', 'leads': 40, 'converted': 15, 'conversion': 37.5},
          ],
        },
        'new_per_day': [
          for (var i = 1; i <= 30; i++) {'day': '2026-11-${i.toString().padLeft(2, '0')}', 'new_customers': i % 9},
        ],
      },
    ],
    'in_more_than_one_country': {'customers': 4, 'pairs': []},
  },
  '/super/insights/win-back': {
    'countries': [
      {
        ..._qa,
        'quiet_days': 60,
        'people': 140,
        'spent': money(98000),
        'list': [
          {'phone': '+97455000000', 'name': 'Ahmed', 'jobs': 5, 'spent': money(2100), 'last': '2026-08-01T10:00:00Z', 'days': 126},
        ],
      },
    ],
  },
  '/super/insights/business': {
    'countries': [
      {
        ..._qa,
        'accounts': [
          {
            'id': 'b1',
            'name': 'Fleet Co',
            'active': true,
            'jobs': 30,
            'revenue': money(9000),
            'owes': money(1200),
            'unpaid_jobs': 4,
            'oldest_unpaid_days': 40,
          },
        ],
        'owed': money(1200),
        'revenue': money(9000),
      },
    ],
    'total': {'owed_usd': 1200.0, 'revenue_usd': 8000.0},
  },
  '/super/insights/launch': {
    'at': '2026-12-05T09:14:02Z',
    'countries': [
      {
        ..._qa,
        'done': 9,
        'total': 9,
        'next': null,
        'steps': [
          {'key': 'zone', 'label': 'A zone is published', 'done': true, 'detail': '1 zone published', 'where': 'super:/zones'},
        ],
      },
      {
        ..._eg,
        'done': 6,
        'total': 9,
        'next': 'A finance user keeps its books',
        'steps': [
          {'key': 'finance', 'label': 'A finance user keeps its books', 'done': false, 'detail': 'Nobody yet', 'where': 'super:/people'},
          {'key': 'target', 'label': 'A monthly target', 'done': false, 'detail': 'Not set', 'where': 'super:/countries', 'optional': true},
        ],
      },
    ],
  },
  '/super/comparison': {
    'countries': [
      {
        'code': 'QA',
        'name': 'Qatar',
        'status': 'live',
        'techs_online': {'value': 10},
        'techs_roster': {'value': 70},
        'jobs': {'value': 25},
        'median_minutes_to_assign_sos': {'value': 3.0},
        'sos_waiting': {'value': 1},
      },
      {'code': 'EG', 'name': 'Egypt', 'status': 'launching'},
    ],
  },
  '/super/insights/health': {
    'at': '2026-12-05T09:14:02Z',
    'server': {'mail_ready': true, 'messages_failed': 0, 'messages_waiting_long': 0, 'release': '07f082dabc', 'started_at': '2026-12-05T06:00:00Z'},
    'countries': [
      {
        ..._qa,
        'sign_in_codes': {'calling_code': '+974', 'phones': 120, 'sends': 140, 'asked_again': 3, 'asked_again_share': 2.5},
        'card_payments': {'adapter': 'skipcash', 'attempts': 50, 'paid': 40, 'failed': 5, 'abandoned': 5, 'paid_share': 80.0},
        'technician_app': [
          {'version': '1.2.8', 'technicians': 30},
        ],
        'last_job_at': '2026-12-05T08:59:00Z',
        'hours_since_last_job': 0,
        'open': true,
        'messages_stuck': 0,
      },
    ],
  },
  '/super/insights/sensitive': {
    'days': 7,
    'counts': {'all': 2, 'money': 1, 'jobs': 1, 'access': 0, 'settings': 0},
    'truncated': false,
    'rows': [
      {
        'id': 'a1',
        'at': '2026-12-04T10:00:00Z',
        'country': 'QA',
        'country_name': 'Qatar',
        'group': 'money',
        'action': 'refund.approve',
        'who': 'Mona S',
        'role': 'Admin',
        'about': 'Refund',
        'note': [
          {'key': 'amount', 'to': 150},
          {'key': 'status', 'from': 'requested', 'to': 'succeeded'},
        ],
      },
      {
        'id': 'a2',
        'at': '2026-12-04T11:00:00Z',
        'country': 'QA',
        'country_name': 'Qatar',
        'group': 'jobs',
        'action': 'job.cancel',
        'who': 'Mona S',
        'role': 'Admin',
        'about': 'Job',
        'note': [],
      },
    ],
  },
  '/super/search': {
    'q': 'ali',
    'too_short': false,
    'customers': [
      {'id': 'c1', 'name': 'Ali Hassan', 'phone': '+97455123456', 'country': 'QA', 'joined': '2025-02-01T10:00:00Z'},
    ],
    'countries': [
      {
        ..._qa,
        'jobs': [
          {
            'id': 'j1',
            'reference': 'JOB-1234',
            'customer': 'Ali Hassan',
            'phone': '+97455123456',
            'service': 'Towing',
            'status': 'completed',
            'made': '2026-11-30T10:00:00Z',
          },
        ],
        'technicians': [
          {'id': 't1', 'name': 'Ali K', 'phone': '+97455999999', 'active': true, 'status': 'Online'},
        ],
      },
    ],
    'found': 3,
  },
  '/super/access': {
    'at': '2026-12-05T09:14:02Z',
    'recorded_since': '2026-11-26',
    'head_office': [
      {...person, 'id': 'me', 'name': 'Tarek S', 'role': 'Super Admin'},
      {...person, 'id': 'p2', 'name': 'Rania A', 'role': 'Super Admin'},
    ],
    'countries': [
      {
        ..._qa,
        'people': [
          person,
          {...person, 'id': 'p3', 'name': 'Setup', 'seed_account': true},
        ],
        'active': 2,
      },
    ],
    'counts': {'people': 4, 'active': 4, 'seed_accounts': 1},
  },
  '/super/staff': {
    'countries': [
      {
        'code': 'QA',
        'name': 'Qatar',
        'country_gms': [
          {'id': 'p1', 'name': 'Mona Saleh'},
        ],
        'admins': [],
        'finance_users': [],
        'dispatchers': 12,
        'technicians': 70,
      },
    ],
  },
  '/super/people/p2/devices': {
    'devices': [
      {
        'id': 'd1',
        'admin_id': 'p2',
        'platform': 'android',
        'model': 'Galaxy A16',
        'app_version': '1.0.0',
        'token_end': 'abc123',
        'prefs': {},
        'last_seen_at': '2026-12-05T08:00:00Z',
      },
    ],
  },
  '/super/tasks': {
    'tasks': [
      {
        'id': 'k1',
        'title': 'Chase Qatar\'s unpaid jobs',
        'note': '',
        'country': 'QA',
        'kind': 'unpaid',
        'owner': 'Mona S',
        'due': '2026-12-01',
        'done': false,
        'by': 'Tarek S',
        'at': '2026-11-28T10:00:00Z',
        'late': true,
      },
    ],
    'counts': {'open': 1, 'late': 1},
  },
  '/super/announcements': {
    'announcements': [
      {
        'id': 'n1',
        'title': 'New price list from Sunday',
        'body': 'Towing goes up by QAR 20.',
        'tone': 'important',
        'countries': ['QA'],
        'active': true,
        'ends_at': '2026-12-12T00:00:00Z',
        'by': 'Tarek S',
        'at': '2026-12-05T08:00:00Z',
      },
      {
        'id': 'n2',
        'title': 'Old one',
        'body': '',
        'tone': 'info',
        'countries': [],
        'active': false,
        'ends_at': null,
        'by': 'Tarek S',
        'at': '2026-11-05T08:00:00Z',
      },
    ],
  },
  '/super/countries/QA/stale-jobs': {'country': 'QA', 'name': 'Qatar', 'days': 30, 'to_close': 14, 'paid_left': 2},
  '/super/countries/QA/zones': {
    'zones': [
      {
        'id': 'doha',
        'name': 'Doha',
        'draft': _shape,
        'published': _shape,
        'publishedAt': '2026-11-26T10:00:00Z',
        'hasUnpublishedChanges': false,
        'versions': [
          {'version': 1},
        ],
      },
      {'id': 'lusail', 'name': 'Lusail', 'draft': _shape, 'published': null, 'publishedAt': null, 'hasUnpublishedChanges': true, 'versions': []},
    ],
  },
  '/dashboard/summary': {
    'generatedAt': '2026-12-05T09:14:02Z',
    'currency': 'QAR',
    'jobs': {
      'ongoing': 9,
      'completedToday': 20,
      'completedYesterday': 31,
      'pendingList': [
        {'_id': 'j5', 'clientName': 'Ahmed', 'issue': 'Flat tyre', 'jobType': 'Tyre Change', 'dateTime': '2026-12-05T10:00:00Z', 'price': 150},
      ],
    },
    'technicians': {'active': 70, 'online': 10, 'onJob': 6, 'offline': 54},
    'sos': {
      'pending': 1,
      'inCall': 0,
      'open': 1,
      'waitingList': [
        {'_id': 's1', 'status': 'pending', 'createdAt': '2026-12-05T09:10:00Z'},
      ],
    },
    'earnings': {'today': 7020, 'yesterday': 9800, 'currency': 'QAR'},
    'trends': {'completedJobsPct': -35.5, 'earningsPct': -28.4},
  },
  '/super/settings': {
    'budget': {'monthlyRevenueUsd': 70000, 'monthlyProfitUsd': null, 'monthlyJobs': 800},
    'digest': {
      'enabled': true,
      'to': ['ceo@example.qa'],
      'hour': 7,
      'last_sent_at': '2026-12-05T04:00:12Z',
      'last_error': '',
      'mail_ready': true,
    },
  },
  '/super/devices': {'devices': []},
};
