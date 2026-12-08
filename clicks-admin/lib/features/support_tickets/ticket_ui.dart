import 'package:flutter/material.dart';

import '../../core/components/status_pill.dart';

/// Endpoints of the Support Tickets pages (website: store/supportTicketApi.js).
class TicketsApi {
  TicketsApi._();

  /// ?page&limit&search&status&source. Answers { tickets, total, page, limit }.
  static const tickets = '/contact-us';
  static String ticket(String id) => '/contact-us/$id';

  /// { status?, assigned_to? } (an admin id, or null for nobody).
  /// Answers { ticket }.
  static String update(String id) => '/contact-us/$id';

  /// { message, status? }: sent to the customer (app, or email for a
  /// website visitor). Answers { ticket, delivery, warning? }.
  static String replies(String id) => '/contact-us/$id/replies';

  /// { message }: staff only, never shown to the customer.
  static String notes(String id) => '/contact-us/$id/notes';

  /// The staff of this country who can be given a ticket. { assignees }.
  static const assignees = '/contact-us/assignees';
}

/// The server's statuses, with the website's labels.
const ticketStatuses = [
  ('pending', 'Pending'),
  ('in_progress', 'In Progress'),
  ('resolved', 'Resolved'),
  ('closed', 'Closed'),
];

/// Where a ticket came from: the customer app saves "app", the website
/// forms "website".
const ticketSources = [('app', 'Customer App'), ('website', 'Website')];

String ticketStatusLabel(String? status) {
  for (final s in ticketStatuses) {
    if (s.$1 == status) return s.$2;
  }
  return (status ?? '').isEmpty ? 'Unknown' : status!;
}

String ticketSourceLabel(String? source) {
  if (source == null || source.isEmpty || source == 'app') {
    return 'Customer App';
  }
  return 'Website';
}

Widget ticketStatusPill(String? status) {
  final s = status ?? '';
  // Resolved shows green, Closed grey, as on the website.
  final look = switch (s) {
    'resolved' => 'completed',
    'closed' => 'expired',
    _ => s,
  };
  return StatusPill(label: ticketStatusLabel(s), status: look);
}

String ticketText(Map<String, dynamic>? m, String key) {
  final v = m?[key];
  if (v == null) return '';
  final s = v.toString().trim();
  return s == 'null' ? '' : s;
}

String ticketId(Map<String, dynamic> t) =>
    ticketText(t, '_id').isNotEmpty
        ? ticketText(t, '_id')
        : ticketText(t, 'id');

/// "CU-000042", or the end of the id for rows from before ticket numbers.
String ticketRef(Map<String, dynamic> t) {
  final n = ticketText(t, 'ticket_number');
  if (n.isNotEmpty) return n;
  final id = ticketId(t);
  return '#${(id.length > 8 ? id.substring(id.length - 8) : id).toUpperCase()}';
}

String ticketTopic(Map<String, dynamic> t) {
  final label = ticketText(t, 'category_label');
  return label.isNotEmpty ? label : ticketText(t, 'issue');
}

/// The person behind a ticket: an app customer, or a website visitor.
class TicketSubmitter {
  TicketSubmitter(Map<String, dynamic> t)
    : _c =
          t['customer'] is Map
              ? Map<String, dynamic>.from(t['customer'] as Map)
              : null,
      hasAppAccount = t['has_app_account'] == true,
      _t = t;

  final Map<String, dynamic>? _c;
  final Map<String, dynamic> _t;
  final bool hasAppAccount;

  String _pick(String customerKey, String guestKey) {
    final v = ticketText(_c, customerKey);
    return v.isNotEmpty ? v : ticketText(_t, guestKey);
  }

  String get customerId => ticketText(_c, 'id');
  String get name => _pick('name', 'guest_name');
  String get phone => _pick('phone_number', 'guest_phone');
  String get email => _pick('email', 'guest_email');
  String get clientId => ticketText(_c, 'client_id');
}

/// Oldest first, as a conversation reads.
List<Map<String, dynamic>> sortedByCreated(dynamic raw) {
  final list =
      raw is List
          ? raw
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList()
          : <Map<String, dynamic>>[];
  DateTime at(Map<String, dynamic> m) =>
      DateTime.tryParse(ticketText(m, 'created_at')) ?? DateTime(0);
  list.sort((a, b) => at(a).compareTo(at(b)));
  return list;
}
