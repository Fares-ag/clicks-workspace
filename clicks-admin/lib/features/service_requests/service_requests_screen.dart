import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/filter_chip_bar.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/session/alert_center.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../jobs/dispatch_list.dart';
import 'booking_rules.dart';

/// Bookings made in the customer app — mirrors ServiceRequestsInbox.jsx.
/// A booking is worked through its lead: open it, or make one from the
/// booking. Free inspections offered in Customer Onboarding show as
/// "Waiting for customer" until the customer confirms.
class ServiceRequestsScreen extends StatefulWidget {
  const ServiceRequestsScreen({super.key, this.initialHighlight});

  /// A booking popup or a bell row can open the page on one booking
  /// (the website's `?highlight=`).
  final String? initialHighlight;

  @override
  State<ServiceRequestsScreen> createState() => _ServiceRequestsScreenState();
}

class _ServiceRequestsScreenState extends State<ServiceRequestsScreen> {
  late String _search = widget.initialHighlight?.trim() ?? '';
  String _status = '';
  String _timing = '';
  DateTime _now = DateTime.now();
  Timer? _tick;

  late final DispatchListController _list = DispatchListController(
    endpoint: EndPoints.serviceRequests,
    limit: 15,
    query: _query(),
  );

  Map<String, String> _query() =>
      bookingListQuery(search: _search, status: _status, timing: _timing);

  @override
  void initState() {
    super.initState();
    _list.refresh();
    // "Waiting 12 min" keeps counting while the page is open.
    _tick = Timer.periodic(
      const Duration(seconds: 30),
      (_) => mounted ? setState(() => _now = DateTime.now()) : null,
    );
  }

  @override
  void dispose() {
    _tick?.cancel();
    _list.dispose();
    super.dispose();
  }

  void _apply() => _list.setQuery(_query());

  num? get _unansweredAfter {
    final v = _list.raw['unanswered_minutes'];
    return v is num ? v : num.tryParse('${v ?? ''}');
  }

  @override
  Widget build(BuildContext context) {
    final highlight = widget.initialHighlight?.trim() ?? '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DispatchToolbar(
          search: AdminSearchField(
            hint: 'Search name, phone, service…',
            initialValue: _search,
            onChanged: (v) {
              _search = v.trim();
              _apply();
            },
          ),
          actions: [
            _TimingButton(
              value: _timing,
              onChanged: (v) {
                setState(() => _timing = v);
                _apply();
              },
            ),
          ],
          below: FilterChipBar(
            options: [
              for (final o in bookingStatusOptions)
                FilterChipOption(label: o.$2, value: o.$1),
            ],
            selected: _status,
            onSelected: (v) {
              setState(() => _status = v);
              _apply();
            },
          ),
        ),
        Expanded(
          child: DispatchListView(
            controller: _list,
            topics: const {AdminTopic.serviceRequests},
            pollEvery: const Duration(seconds: 30),
            emptyMessage: 'No service requests',
            bottomPadding: 24,
            cardBuilder:
                (context, item) => BookingCard(
                  item: item,
                  now: _now,
                  unansweredAfter: _unansweredAfter,
                  highlight:
                      highlight.isNotEmpty &&
                      '${item['service_request_id'] ?? item['_id']}' ==
                          highlight,
                  reload: _list.refresh,
                ),
          ),
        ),
      ],
    );
  }
}

/// "All timing" / "Now" / "Scheduled", as the website's second menu.
class _TimingButton extends StatelessWidget {
  const _TimingButton({required this.value, required this.onChanged});
  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final label = bookingTimingOptions.firstWhere((o) => o.$1 == value).$2;
    final active = value.isNotEmpty;
    return PopupMenuButton<String>(
      tooltip: 'Timing',
      initialValue: value,
      onSelected: onChanged,
      itemBuilder:
          (_) => [
            for (final o in bookingTimingOptions)
              PopupMenuItem(value: o.$1, child: Text(o.$2)),
          ],
      child: Container(
        height: 40,
        padding: const EdgeInsets.symmetric(horizontal: 10),
        decoration: BoxDecoration(
          color: active ? AppColors.primaryTint : Colors.white,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(
            color: active ? AppColors.primary : AppColors.inputBorder,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.schedule,
              size: 16,
              color: active ? AppColors.primary : AppColors.textMuted,
            ),
            const SizedBox(width: 4),
            Text(
              label,
              style: AdminTypography.caption.copyWith(
                fontWeight: FontWeight.w600,
                color: active ? AppColors.primary : AppColors.textMuted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Opens a booking's lead, or a new lead form filled from the booking.
Future<void> openBookingLead(
  BuildContext context,
  Map<String, dynamic> row,
) async {
  final nav = Navigator.of(context);
  final leadId = (row['lead_id'] ?? '').toString();
  if (leadId.isNotEmpty) {
    nav.pushNamed(Routes.leadDetailPath(leadId));
    return;
  }
  // The row can be a little old: ask for the booking's lead first, so a
  // booking whose lead was just made never opens a blank lead form.
  final id = (row['service_request_id'] ?? row['_id'] ?? '').toString();
  final res = await DioHelper.getData(url: EndPoints.leadByServiceRequest(id));
  if (!context.mounted) return;
  if (DioHelper.isOk(res) && res.data is Map) {
    final lead = (res.data as Map)['lead'];
    final found =
        lead is Map ? (lead['lead_id'] ?? lead['_id'])?.toString() : null;
    if (found != null && found.isNotEmpty) {
      nav.pushNamed(Routes.leadDetailPath(found));
      return;
    }
  }
  if ((row['status'] ?? '').toString() == 'pending') {
    AlertCenter.instance.resolve(id);
    nav.pushNamed(Routes.leadNew, arguments: row);
  } else {
    showToast(context, 'This booking is no longer open', error: true);
  }
}

/// One booking (or free-inspection offer) with the website's columns:
/// Request ID, service, when (and how long it has waited), customer,
/// vehicle, where and notes, status, and the actions.
class BookingCard extends StatefulWidget {
  const BookingCard({
    super.key,
    required this.item,
    required this.reload,
    required this.now,
    this.unansweredAfter,
    this.highlight = false,
  });
  final Map<String, dynamic> item;
  final Future<void> Function() reload;
  final DateTime now;
  final num? unansweredAfter;
  final bool highlight;

  @override
  State<BookingCard> createState() => _BookingCardState();
}

class _BookingCardState extends State<BookingCard> {
  bool _busy = false;

  Map<String, dynamic> get row => widget.item;
  bool get _isOffer => isBookingOffer(row);

  Future<void> _open() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      if (_isOffer && (row['lead_id'] ?? '').toString().isEmpty) {
        final offerId = (row['free_inspection_id'] ?? '').toString();
        if (offerId.isEmpty) return;
        final res = await DioHelper.postData(
          url: EndPoints.offerOpenLead(offerId),
          data: {},
        );
        if (!mounted) return;
        final lead = res.data is Map ? (res.data as Map)['lead'] : null;
        final id =
            lead is Map ? (lead['lead_id'] ?? lead['_id'])?.toString() : null;
        if (DioHelper.isOk(res) && id != null) {
          Navigator.of(context).pushNamed(Routes.leadDetailPath(id));
        } else {
          showToast(
            context,
            DioHelper.errorMessage(res) ??
                'Could not open a lead for this offer',
            error: true,
          );
        }
        return;
      }
      await openBookingLead(context, row);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _decline() async {
    final customer = row['customer'] is Map ? row['customer'] as Map : const {};
    final name = (customer['name'] ?? '').toString().trim();
    final reason = await showDialog<String>(
      context: context,
      builder:
          (_) => _DeclineDialog(
            message:
                '${name.isEmpty || name == 'Unknown' ? 'The customer' : name} booked '
                '${row['service_type'] ?? 'a service'}. The booking is closed '
                'and they get a notification saying it could not be taken.',
          ),
    );
    if (reason == null || !mounted) return;
    final id = (row['service_request_id'] ?? row['_id']).toString();
    final res = await DioHelper.postData(
      url: EndPoints.serviceRequestDecline(id),
      data: {'reason': reason},
    );
    if (!mounted) return;
    if (reportResult(
      context,
      res,
      success: 'Booking declined. The customer was told.',
    )) {
      AlertCenter.instance.resolve(id);
      // Close the same booking popup on other dispatchers' screens.
      AdminSocketService.instance.emitAdminHandled(
        kind: 'service_request',
        id: id,
      );
      widget.reload();
    }
  }

  Future<void> _showPhotos() async {
    final id = (row['service_request_id'] ?? row['_id']).toString();
    await showDialog<void>(
      context: context,
      builder: (_) => _PhotosDialog(bookingId: id),
    );
  }

  @override
  Widget build(BuildContext context) {
    String s(dynamic v) => (v ?? '').toString().trim();
    String known(dynamic v) => s(v) == 'Unknown' ? '' : s(v);
    final customer = row['customer'] is Map ? row['customer'] as Map : const {};
    final loc = row['location'] is Map ? row['location'] as Map : const {};
    final status = s(row['status']);
    final style = bookingStatusStyle(status);
    final jobId = s(row['job_id']);
    final phone = known(customer['phone']);
    final lat = (loc['latitude'] as num?)?.toDouble();
    final lng = (loc['longitude'] as num?)?.toDouble();
    final hasPoint = lat != null && lng != null && !(lat == 0 && lng == 0);
    final photos = (row['photo_count'] as num? ?? 0).toInt();
    final waited = bookingWaitingMinutes(row, widget.now);
    final late =
        waited != null && bookingIsLate(row, waited, widget.unansweredAfter);
    final canOpenLeads = AdminRoles.canAccessPath(
      AdminRoles.currentRole(),
      '/leads',
    );

    final whenLines = <Widget>[];
    if (_isOffer) {
      whenLines.add(
        InfoLine(
          Icons.event_outlined,
          [
            'Offered time',
            if (row['scheduled_for'] != null)
              QatarDate.formatDateTime(row['scheduled_for']),
          ].join(' · '),
        ),
      );
      if (row['time_passed'] == true) {
        whenLines.add(
          const InfoLine(
            Icons.warning_amber_rounded,
            'This time has passed',
            color: AppColors.danger,
            bold: true,
          ),
        );
      }
      if (status == 'time_requested' && row['requested_for'] != null) {
        whenLines.add(
          InfoLine(
            Icons.update,
            'Customer asks for ${QatarDate.formatDateTime(row['requested_for'])}',
            color: AppColors.info,
          ),
        );
      }
    } else {
      final scheduled =
          s(row['timing']) == 'scheduled' && row['scheduled_for'] != null;
      whenLines.add(
        InfoLine(
          Icons.schedule,
          scheduled
              ? 'Scheduled · ${QatarDate.formatDateTime(row['scheduled_for'])}'
                  '${row['rescheduled_at'] != null ? ' (moved by the customer)' : ''}'
              : 'Now',
        ),
      );
      if (waited != null) {
        whenLines.add(
          InfoLine(
            Icons.hourglass_top,
            'Waiting ${bookingWaitingLabel(waited)}',
            color: late ? AppColors.danger : AppColors.warning,
            bold: late,
          ),
        );
      }
    }

    final whereLines = <Widget>[];
    if (_isOffer) {
      whereLines.add(
        const InfoLine(
          Icons.place_outlined,
          'The customer chooses the place when they confirm.',
        ),
      );
      if (s(row['requested_note']).isNotEmpty) {
        whereLines.add(
          InfoLine(
            Icons.chat_bubble_outline,
            'Customer: “${s(row['requested_note'])}”',
          ),
        );
      }
      if (s(row['note']).isNotEmpty) {
        whereLines.add(
          InfoLine(
            Icons.sticky_note_2_outlined,
            'Note to the customer: “${s(row['note'])}”',
          ),
        );
      }
    } else {
      whereLines.add(InfoLine(Icons.place_outlined, bookingPlace(row)));
      if (s(row['note']).isNotEmpty) {
        whereLines.add(
          InfoLine(Icons.sticky_note_2_outlined, '“${s(row['note'])}”'),
        );
      }
    }

    return DispatchCard(
      highlight: widget.highlight || late,
      onTap: _isOffer && !canOpenLeads ? null : _open,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  bookingRef(row),
                  style: AdminTypography.caption.copyWith(
                    fontWeight: FontWeight.w600,
                    color: AppColors.textMuted,
                  ),
                ),
              ),
              // Not Flexible: next to an Expanded/Spacer that split the row
              // in half and left the badge mid-card.
              WebBadge(
                style.$1,
                color: Color(style.$2),
                background: Color(style.$3),
                border: Color(style.$4),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            s(row['service_type']).isEmpty ? '—' : s(row['service_type']),
            style: AdminTypography.body.copyWith(fontWeight: FontWeight.w700),
          ),
          Text(
            [
              known(customer['name']).isEmpty ? '—' : known(customer['name']),
              if (phone.isNotEmpty) phone,
            ].join(' · '),
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          ...whenLines,
          InfoLine(Icons.directions_car_outlined, bookingVehicle(row)),
          ...whereLines,
          if (status == 'cancelled' && s(row['cancel_reason']).isNotEmpty)
            InfoLine(Icons.info_outline, s(row['cancel_reason'])),
          if (_isOffer && s(row['offered_by']).isNotEmpty)
            InfoLine(
              Icons.person_outline,
              'Offered by ${s(row['offered_by'])}',
            ),
          CardActions(
            children: [
              if (_isOffer)
                if (canOpenLeads)
                  SmallAction(
                    label: _busy ? 'Opening…' : 'Open lead',
                    icon: Icons.assignment_outlined,
                    primary: true,
                    loading: _busy,
                    onPressed:
                        s(row['lead_id']).isEmpty &&
                                s(row['free_inspection_id']).isEmpty
                            ? null
                            : _open,
                  )
                else
                  const SmallAction(
                    label: 'Waiting for customer',
                    onPressed: null,
                  )
              else ...[
                if (jobId.isNotEmpty)
                  SmallAction(
                    label: 'Open job',
                    icon: Icons.work_outline,
                    primary: true,
                    onPressed:
                        () => Navigator.of(
                          context,
                        ).pushNamed(Routes.jobDetailPath(jobId)),
                  ),
                SmallAction(
                  label: bookingCanOpenLead(row) ? 'Open lead' : 'View only',
                  icon: Icons.assignment_outlined,
                  primary: jobId.isEmpty && bookingCanOpenLead(row),
                  loading: _busy,
                  onPressed:
                      bookingCanOpenLead(row) || status == 'assigned'
                          ? _open
                          : null,
                ),
              ],
              if (photos > 0)
                SmallAction(
                  label: bookingPhotosLabel(photos),
                  icon: Icons.photo_library_outlined,
                  onPressed: _showPhotos,
                ),
              if (phone.isNotEmpty)
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  onPressed: () => callNumber(context, phone),
                ),
              if (!_isOffer && hasPoint)
                SmallAction(
                  label: 'Open in Maps',
                  icon: Icons.map_outlined,
                  onPressed:
                      () => openMaps(
                        context,
                        lat: lat,
                        lng: lng,
                        url:
                            s(loc['map_url']).isEmpty
                                ? null
                                : s(loc['map_url']),
                      ),
                ),
              if (!_isOffer && status == 'pending' && jobId.isEmpty)
                SmallAction(
                  label: 'Decline',
                  icon: Icons.close,
                  onPressed: _decline,
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// "Decline this booking?" with an optional reason shown to the customer.
/// Returns the reason ('' for none), or null to keep the booking.
class _DeclineDialog extends StatefulWidget {
  const _DeclineDialog({required this.message});
  final String message;

  @override
  State<_DeclineDialog> createState() => _DeclineDialogState();
}

class _DeclineDialogState extends State<_DeclineDialog> {
  final _reason = TextEditingController();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Decline this booking?'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(widget.message, style: AdminTypography.body),
          const SizedBox(height: 12),
          TextField(
            controller: _reason,
            maxLines: 3,
            maxLength: 300,
            decoration: const InputDecoration(
              labelText: 'Reason shown to the customer (optional)',
              hintText: 'For example: no technician in your area on that day',
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Keep booking'),
        ),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
          onPressed: () => Navigator.pop(context, _reason.text.trim()),
          child: const Text('Decline booking'),
        ),
      ],
    );
  }
}

/// The photos a customer attached, fetched only when asked for.
class _PhotosDialog extends StatefulWidget {
  const _PhotosDialog({required this.bookingId});
  final String bookingId;

  @override
  State<_PhotosDialog> createState() => _PhotosDialogState();
}

class _PhotosDialogState extends State<_PhotosDialog> {
  List<String>? _photos;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await DioHelper.getData(
      url: EndPoints.serviceRequest(widget.bookingId),
    );
    if (!mounted) return;
    final data = res.data is Map ? res.data as Map : const {};
    final request = data['request'] is Map ? data['request'] as Map : const {};
    final list = request['photos'];
    setState(() {
      _photos = [
        if (DioHelper.isOk(res) && list is List)
          for (final p in list)
            if (p is String && p.isNotEmpty) p,
      ];
    });
  }

  Widget _image(String src) {
    Widget broken() => const Center(
      child: Icon(Icons.broken_image_outlined, color: AppColors.muted),
    );
    if (src.startsWith('data:')) {
      try {
        final bytes = UriData.parse(src).contentAsBytes();
        return Image.memory(bytes, fit: BoxFit.cover);
      } catch (_) {
        return broken();
      }
    }
    return Image.network(
      src,
      fit: BoxFit.cover,
      errorBuilder: (_, _, _) => broken(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final photos = _photos;
    return AlertDialog(
      title: const Text('Photos from the customer'),
      content: SizedBox(
        width: double.maxFinite,
        child:
            photos == null
                ? const Padding(
                  padding: EdgeInsets.all(24),
                  child: Center(
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                )
                : photos.isEmpty
                ? Text(
                  'No photos on this booking.',
                  style: AdminTypography.body,
                )
                : SingleChildScrollView(
                  child: Column(
                    children: [
                      for (final p in photos)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(8),
                            child: AspectRatio(
                              aspectRatio: 4 / 3,
                              child: InteractiveViewer(child: _image(p)),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Close'),
        ),
      ],
    );
  }
}
