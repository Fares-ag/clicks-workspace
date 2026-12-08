import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/components/dispatch_ui.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';

/// "05 Dec 2026, 03:51:19 pm", the website's When column.
String formatLogWhen(dynamic raw) {
  final d = QatarDate.parse(raw);
  if (d == null) return '—';
  return DateFormat('dd MMM y, hh:mm:ss a').format(d);
}

/// Badge tone: failures and blocks always read as problems, whatever the
/// event's own severity (website SeverityBadge).
String logTone(String? severity, String? outcome) {
  if (outcome == 'failure') return 'alert';
  if (outcome == 'blocked') return 'warn';
  return (severity == null || severity.isEmpty) ? 'info' : severity;
}

({Color fg, Color bg, Color line}) toneColors(String tone) {
  switch (tone) {
    case 'alert':
      return (
        fg: const Color(0xFFB42318),
        bg: const Color(0xFFFEF3F2),
        line: const Color(0xFFFECDCA),
      );
    case 'warn':
      return (
        fg: const Color(0xFFB54708),
        bg: const Color(0xFFFFFAEB),
        line: const Color(0xFFFEDF89),
      );
    default:
      return (
        fg: const Color(0xFF175CD3),
        bg: const Color(0xFFEFF8FF),
        line: const Color(0xFFB2DDFF),
      );
  }
}

/// The Details line: Job ID, GPS, IP and app version.
String logMetaSummary(Map<String, dynamic> row) {
  final parts = <String>[];
  final ref = (row['job_reference'] ?? '').toString();
  if (ref.isNotEmpty) parts.add('Job ID $ref');
  final c = row['coordinates'];
  if (c is Map && c['latitude'] is num && c['longitude'] is num) {
    parts.add(
      '${(c['latitude'] as num).toStringAsFixed(5)}, '
      '${(c['longitude'] as num).toStringAsFixed(5)}',
    );
  }
  final ip = (row['ip'] ?? '').toString();
  if (ip.isNotEmpty) parts.add(ip);
  final v = (row['app_version'] ?? '').toString();
  if (v.isNotEmpty) parts.add('v$v');
  return parts.join(' · ');
}

/// The Device column: platform, or the start of the user agent.
String logDevice(Map<String, dynamic> row) {
  final platform = (row['platform'] ?? '').toString();
  if (platform.isNotEmpty) return platform;
  final ua = (row['user_agent'] ?? '').toString();
  if (ua.isNotEmpty) return ua.length > 28 ? ua.substring(0, 28) : ua;
  return '—';
}

class TechnicianLogCard extends StatefulWidget {
  const TechnicianLogCard({super.key, required this.row});
  final Map<String, dynamic> row;

  @override
  State<TechnicianLogCard> createState() => _TechnicianLogCardState();
}

class _TechnicianLogCardState extends State<TechnicianLogCard> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final row = widget.row;
    final tech = row['technician'] is Map ? row['technician'] as Map : const {};
    final name = (tech['name'] ?? '').toString();
    final phone = (tech['phone'] ?? '').toString();
    final identifier = (row['identifier'] ?? '').toString();
    final colors = toneColors(
      logTone(row['severity']?.toString(), row['outcome']?.toString()),
    );
    final meta = logMetaSummary(row);
    final metadata = row['metadata'];
    final hasJson = metadata is Map && metadata.isNotEmpty;
    final status = row['status_code'];
    final coords = row['coordinates'];

    return DispatchCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name.isEmpty ? 'Unknown account' : name,
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      phone.isNotEmpty
                          ? phone
                          : (identifier.isNotEmpty ? identifier : '—'),
                      style: AdminTypography.caption,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Flexible(
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: colors.bg,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: colors.line),
                  ),
                  child: Text(
                    (row['event_label'] ?? row['event'] ?? '').toString(),
                    textAlign: TextAlign.center,
                    style: AdminTypography.caption.copyWith(
                      color: colors.fg,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          if ((row['message'] ?? '').toString().isNotEmpty)
            Text(row['message'].toString(), style: AdminTypography.body),
          InfoLine(Icons.schedule, formatLogWhen(row['at'])),
          if (meta.isNotEmpty)
            InkWell(
              onTap:
                  coords is Map &&
                          coords['latitude'] is num &&
                          coords['longitude'] is num
                      ? () => openMaps(
                        context,
                        lat: (coords['latitude'] as num).toDouble(),
                        lng: (coords['longitude'] as num).toDouble(),
                      )
                      : null,
              child: InfoLine(Icons.info_outline, meta),
            ),
          InfoLine(
            Icons.phone_android,
            [
              logDevice(row),
              if (status != null && '$status'.isNotEmpty) 'HTTP $status',
            ].join(' · '),
          ),
          if (hasJson) ...[
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: () => setState(() => _open = !_open),
                style: TextButton.styleFrom(
                  padding: EdgeInsets.zero,
                  minimumSize: const Size(0, 36),
                ),
                child: Text(_open ? 'Hide details' : 'Details'),
              ),
            ),
            if (_open)
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.selection,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: SelectableText(
                  const JsonEncoder.withIndent('  ').convert(metadata),
                  style: const TextStyle(fontFamily: 'monospace', fontSize: 12),
                ),
              ),
          ],
        ],
      ),
    );
  }
}
