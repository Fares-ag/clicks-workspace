import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/app_list.dart'
    show RoundIconButton, SegmentedTabs;
import '../../core/components/dispatch_ui.dart';
import '../../core/components/journey.dart' show CountdownRing, SosSteps;
import '../../core/forms/form_fields.dart';
import '../../core/helper/cache_helper.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/session/alert_center.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../jobs/dispatch_list.dart';
import 'sos_rules.dart';

/// SOS Inbox — mirrors clicks-interface/src/pages/SOSInbox.
///
/// Rows come from GET /api/sos (`mapSos`): the id is `sos_id` and the place
/// is `location{latitude, longitude, coordinates:"lat, lng"}`. The list
/// opens on the live queue (pending, oldest first), with the queue counts,
/// "Take next oldest", and the on-call warning, as on the website.
class SosScreen extends StatefulWidget {
  const SosScreen({super.key, this.initialStatus});

  /// A bell row can open the inbox on the filter that holds it (the
  /// website's `?status=`). Default: pending.
  final String? initialStatus;

  static String sosIdOf(Map<String, dynamic> item) =>
      (item['sos_id'] ?? item['_id'] ?? item['id'])?.toString() ?? '';

  static bool isOpen(String status) =>
      status == 'pending' || status == 'in_call';

  static String? myId() {
    final me = CacheHelper.getUserProfileSync();
    return (me?['id'] ?? me?['_id'])?.toString();
  }

  static String? _claimedById(Map<String, dynamic> item) {
    final c = item['claimed_by'];
    if (c is Map) return (c['id'] ?? c['_id'])?.toString();
    if (c is String && c.isNotEmpty) return c;
    return null;
  }

  static bool claimedByMe(Map<String, dynamic> item) {
    final by = _claimedById(item);
    return by != null && by == myId();
  }

  static bool claimedByOther(Map<String, dynamic> item) {
    final by = _claimedById(item);
    return item['status']?.toString() == 'in_call' &&
        by != null &&
        by != myId();
  }

  /// Year, colour, make, model (the website's Vehicle column).
  static String vehicleLabel(dynamic vehicle) {
    if (vehicle is! Map) return '';
    return [
          vehicle['year'],
          vehicle['color'],
          vehicle['make'],
          vehicle['model'],
        ]
        .where(
          (p) =>
              p != null &&
              p.toString().trim().isNotEmpty &&
              p.toString() != 'Unknown',
        )
        .map((p) => p.toString().trim())
        .join(' ');
  }

  static ({double lat, double lng})? pointOf(Map<String, dynamic> item) {
    final loc = item['location'];
    if (loc is! Map) return null;
    final lat = (loc['latitude'] as num?)?.toDouble();
    final lng = (loc['longitude'] as num?)?.toDouble();
    if (lat == null || lng == null || (lat == 0 && lng == 0)) return null;
    return (lat: lat, lng: lng);
  }

  /// Claim (unless it is already mine), read the fresh record and open the
  /// job form. Keeps the claim alive while the form is open.
  static Future<void> claimAndCreate(
    BuildContext context,
    Map<String, dynamic> item,
    VoidCallback reload,
  ) async {
    final id = sosIdOf(item);
    if (id.isEmpty) return;
    if (!isSosRowOpen(item)) {
      showToast(
        context,
        'This SOS can no longer be converted to a job.',
        error: true,
      );
      return;
    }
    if (!claimedByMe(item)) {
      final res = await DioHelper.postData(
        url: EndPoints.sosClaim(id),
        data: {},
      );
      if (!context.mounted) return;
      if (!DioHelper.isOk(res)) {
        showToast(
          context,
          sosErrorMessage(res.data, 'Failed to claim SOS'),
          error: true,
        );
        reload();
        return;
      }
    }
    AlertCenter.instance.resolve(id);
    final fresh = await DioHelper.getData(url: EndPoints.sosOne(id));
    if (!context.mounted) return;
    Map<String, dynamic> sos = Map<String, dynamic>.from(item);
    if (DioHelper.isOk(fresh) &&
        fresh.data is Map &&
        (fresh.data as Map)['request'] is Map) {
      sos = Map<String, dynamic>.from((fresh.data as Map)['request'] as Map);
    }
    sos['sos_id'] = id;
    await Navigator.of(
      context,
    ).pushNamed(Routes.jobNew, arguments: {'sos': sos});
    reload();
  }

  @override
  State<SosScreen> createState() => _SosScreenState();
}

class _SosScreenState extends State<SosScreen> {
  late String _status =
      isSosFilter(widget.initialStatus) ? widget.initialStatus! : 'pending';
  String _search = '';
  bool _takingNext = false;

  late final DispatchListController _list = DispatchListController(
    endpoint: EndPoints.sos,
    limit: 15,
    query: _query(),
  );

  Map<String, String> _query() =>
      sosListQuery(search: _search, status: _status);

  /// The chip of the status the page was opened on, scrolled into view when
  /// it starts off the screen (a bell row opening "Completed").
  final _initialChip = GlobalKey();

  @override
  void initState() {
    super.initState();
    _list.refresh();
    if (!isSosQueueFilter(_status)) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final chip = _initialChip.currentContext;
        if (!mounted || chip == null || !chip.mounted) return;
        Scrollable.ensureVisible(
          chip,
          alignmentPolicy: ScrollPositionAlignmentPolicy.keepVisibleAtEnd,
        );
      });
    }
  }

  @override
  void dispose() {
    _list.dispose();
    super.dispose();
  }

  void _setStatus(String v) {
    setState(() => _status = v);
    _list.setQuery(_query());
  }

  int _queueCount(String key) {
    final q = _list.raw['queue'];
    final v = q is Map ? q[key] : null;
    return v is num ? v.toInt() : int.tryParse('${v ?? ''}') ?? 0;
  }

  bool get _oncallMissing {
    final ops = _list.raw['ops'];
    return ops is Map && ops['oncall_configured'] == false;
  }

  Future<void> _takeNext() async {
    if (_takingNext) return;
    setState(() => _takingNext = true);
    try {
      final res = await DioHelper.postData(
        url: EndPoints.sosClaimNext,
        data: {},
      );
      if (!mounted) return;
      if (!DioHelper.isOk(res) ||
          res.data is! Map ||
          (res.data as Map)['request'] is! Map) {
        showToast(
          context,
          sosErrorMessage(res.data, 'Failed to claim SOS'),
          error: true,
        );
        _list.refresh();
        return;
      }
      final sos = Map<String, dynamic>.from(
        (res.data as Map)['request'] as Map,
      );
      await SosScreen.claimAndCreate(context, sos, _list.refresh);
    } finally {
      if (mounted) setState(() => _takingNext = false);
    }
  }

  /// The rest of the website's status menu (All requests, Expired, …) as a
  /// row of chips under the Pending / In call switch.
  Widget _statusChips() {
    final others = [
      for (final o in sosFilterOptions)
        if (!isSosQueueFilter(o.$1)) o,
    ];
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Row(
        children: [
          for (var i = 0; i < others.length; i++) ...[
            if (i > 0) const SizedBox(width: 8),
            _StatusChip(
              key: others[i].$1 == widget.initialStatus ? _initialChip : null,
              label: others[i].$2,
              selected: _status == others[i].$1,
              onTap: () => _setStatus(others[i].$1),
            ),
          ],
        ],
      ),
    );
  }

  /// The page above the cards, as in the drawing: the Pending / In call
  /// switch, the other statuses, search, "Take next oldest", the note, and
  /// the on-call warning. All of it scrolls with the cards, so a phone
  /// still shows a whole SOS under the page title.
  Widget _header() {
    const side = EdgeInsets.symmetric(horizontal: 16);
    return Padding(
      // The frame's title leaves 6 below it: 12 in all, as drawn.
      padding: const EdgeInsets.only(top: 6, bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: side,
            child: SegmentedTabs<String>(
              options: {
                'pending': 'Pending ${_queueCount('pending')}',
                'in_call': 'In call ${_queueCount('in_call')}',
              },
              value: _status,
              onChanged: _setStatus,
            ),
          ),
          const SizedBox(height: 10),
          _statusChips(),
          const SizedBox(height: 12),
          Padding(
            padding: side,
            child: AdminSearchField(
              // Kept by key: the note and warning below change around it.
              key: const ValueKey('sos-search'),
              hint: 'Search name, phone, plate…',
              initialValue: _search,
              onChanged: (v) {
                _search = v.trim();
                _list.setQuery(_query());
              },
            ),
          ),
          const SizedBox(height: 12),
          Padding(
            padding: side,
            child: FilledButton(
              style: FilledButton.styleFrom(
                minimumSize: const Size.fromHeight(50),
                padding: const EdgeInsets.symmetric(horizontal: 16),
                disabledBackgroundColor: AppColors.searchFill,
                disabledForegroundColor: AppColors.greyText,
                textStyle: _buttonText,
              ),
              onPressed:
                  _takingNext || _queueCount('pending') < 1 ? null : _takeNext,
              child: Text(_takingNext ? 'Claiming…' : 'Take next oldest'),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
            child: Text(
              isSosQueueFilter(_status)
                  ? 'Live queue, oldest first. Take the next unclaimed request — do not cherry-pick.'
                  : 'Full register of emergency requests, including cancelled and completed.',
              style: AdminTypography.caption.copyWith(
                fontSize: 13,
                height: 1.4,
                color: AppColors.greyText,
              ),
            ),
          ),
          if (_oncallMissing)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              child: _oncallWarning(),
            ),
        ],
      ),
    );
  }

  /// A soft amber box: on-call phones are not set.
  Widget _oncallWarning() {
    const ink = Color(0xFF7C4A03);
    return Container(
      padding: const EdgeInsets.fromLTRB(13, 11, 13, 11),
      decoration: BoxDecoration(
        color: const Color(0xFFFFF7E6),
        borderRadius: BorderRadius.circular(AppRadii.button),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.only(top: 1),
            child: Icon(Icons.warning_amber_rounded, size: 18, color: ink),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              'Level-2 SMS has nowhere to go. Set on-call phones in Ops '
              'Settings (or ONCALL_PHONE) so a surge pages a real number, '
              'not only logged-in admins.',
              style: AdminTypography.body.copyWith(
                fontSize: 13,
                height: 1.4,
                fontWeight: FontWeight.w500,
                color: ink,
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return DispatchListView(
      controller: _list,
      topics: const {AdminTopic.sos},
      pollEvery: const Duration(seconds: 20),
      emptyMessage: 'No SOS requests',
      bottomPadding: 24,
      header: ListenableBuilder(
        listenable: _list,
        builder: (context, _) => _header(),
      ),
      cardBuilder:
          (context, item) => SosCard(item: item, reload: _list.refresh),
    );
  }
}

/// Words on the big buttons of this page.
final TextStyle _buttonText = AdminTypography.body.copyWith(
  fontSize: 16,
  fontWeight: FontWeight.w600,
);

/// One of the other statuses: white on the grey page, red when chosen.
class _StatusChip extends StatelessWidget {
  const _StatusChip({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      selected: selected,
      child: Material(
        color: selected ? AppColors.primary : AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(18),
          child: Container(
            height: 36,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            alignment: Alignment.center,
            child: Text(
              label,
              maxLines: 1,
              style: AdminTypography.body.copyWith(
                fontSize: 14,
                height: 1.2,
                fontWeight: FontWeight.w600,
                color: selected ? Colors.white : const Color(0xFF374151),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class SosCard extends StatefulWidget {
  const SosCard({super.key, required this.item, required this.reload});
  final Map<String, dynamic> item;
  final VoidCallback reload;

  @override
  State<SosCard> createState() => _SosCardState();
}

class _SosCardState extends State<SosCard> {
  Timer? _tick;
  bool _working = false;

  Map<String, dynamic> get item => widget.item;
  String get status => item['status']?.toString() ?? '';
  String get id => SosScreen.sosIdOf(item);

  @override
  void initState() {
    super.initState();
    _startTick();
  }

  @override
  void didUpdateWidget(covariant SosCard old) {
    super.didUpdateWidget(old);
    _startTick();
  }

  /// The age keeps counting (every second) while the SOS is open.
  void _startTick() {
    final open = SosScreen.isOpen(status);
    if (open && _tick == null) {
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted) setState(() {});
      });
    } else if (!open) {
      _tick?.cancel();
      _tick = null;
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    if (_working) return;
    setState(() => _working = true);
    try {
      await action();
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  String get _customerName {
    final c = item['customer'];
    final n = c is Map ? (c['name'] ?? '').toString().trim() : '';
    return n.isEmpty ? 'The customer' : n;
  }

  Future<void> _notAJob() async {
    final reason = await showDialog<String>(
      context: context,
      builder:
          (_) => _OutcomeDialog(
            close: true,
            customerName: _customerName,
            serviceType: '',
          ),
    );
    if (reason == null || !mounted) return;
    await _run(() async {
      final res = await DioHelper.postData(
        url: EndPoints.sosClose(id),
        data: {'reason': reason},
      );
      if (!mounted) return;
      if (DioHelper.isOk(res)) {
        showToast(context, 'SOS closed. The customer has been told.');
        AlertCenter.instance.resolve(id);
      } else {
        showToast(context, sosErrorMessage(res.data), error: true);
      }
      widget.reload();
    });
  }

  Future<void> _schedule() async {
    final result = await showDialog<_Booking>(
      context: context,
      builder:
          (_) => _OutcomeDialog(
            close: false,
            customerName: _customerName,
            serviceType: item['service_type']?.toString() ?? '',
          ),
    );
    if (result == null || !mounted) return;
    await _run(() async {
      final res = await DioHelper.postData(
        url: EndPoints.sosSchedule(id),
        data: {
          'service_type': result.service,
          'scheduled_for': QatarDate.toServer(result.when),
          if (item['customer_vehicle_id'] != null)
            'customer_vehicle_id': item['customer_vehicle_id'],
        },
      );
      if (!mounted) return;
      if (DioHelper.isOk(res)) {
        showToast(context, 'Booked for later. The customer has been told.');
        AlertCenter.instance.resolve(id);
      } else {
        showToast(context, sosErrorMessage(res.data), error: true);
      }
      widget.reload();
    });
  }

  Future<void> _release() async {
    final ok = await confirmAction(
      context,
      title: 'Hand this SOS back to the queue?',
      message: 'Every dispatcher is alerted again.',
      confirm: 'Hand back',
    );
    if (!ok || !mounted) return;
    await _run(() async {
      final res = await DioHelper.postData(
        url: EndPoints.sosRelease(id),
        data: {},
      );
      if (!mounted) return;
      if (DioHelper.isOk(res)) {
        showToast(context, 'Handed back. Every dispatcher has been alerted.');
      } else {
        showToast(
          context,
          sosErrorMessage(res.data, 'Could not hand the SOS back'),
          error: true,
        );
      }
      widget.reload();
    });
  }

  Future<void> _takeOver(String holder) async {
    final ok = await confirmAction(
      context,
      title: 'Take this SOS over?',
      message: '${holder.isEmpty ? 'The dispatcher' : holder} will lose it.',
      confirm: 'Take over',
    );
    if (!ok || !mounted) return;
    await _run(() async {
      final res = await DioHelper.postData(
        url: EndPoints.sosTakeover(id),
        data: {},
      );
      if (!mounted) return;
      if (DioHelper.isOk(res)) {
        showToast(context, 'You hold this SOS now.');
      } else {
        showToast(
          context,
          sosErrorMessage(res.data, 'Could not take the SOS over'),
          error: true,
        );
      }
      widget.reload();
    });
  }

  @override
  Widget build(BuildContext context) {
    final open = isSosRowOpen(item);
    final customer =
        item['customer'] is Map ? item['customer'] as Map : const {};
    final name = (customer['name'] ?? '').toString().trim();
    final phone = (customer['phone'] ?? '').toString();
    final vehicle =
        item['skip_vehicle'] == true
            ? 'Vehicle not given'
            : SosScreen.vehicleLabel(item['vehicle']);
    final plate =
        item['vehicle'] is Map
            ? (item['vehicle']['plate'] ?? '').toString()
            : '';
    final point = SosScreen.pointOf(item);
    final quality = item['location_quality'];
    final accuracy =
        quality is Map ? (quality['accuracy_m'] as num?)?.round() : null;
    final level = (item['escalation_level'] as num?)?.toInt() ?? 0;
    final owes = (item['outstanding_balance'] as num?)?.toDouble() ?? 0;
    final released = (item['claim_release_count'] as num?)?.toInt() ?? 0;
    final claimedBy = item['claimed_by'];
    final claimerName =
        claimedBy is Map
            ? (claimedBy['name'] ?? claimedBy['email'] ?? '').toString()
            : '';
    final mine = SosScreen.claimedByMe(item);
    final other = SosScreen.claimedByOther(item);
    final fullAdmin = AdminRoles.isFullAdmin(AdminRoles.currentRole());
    final upcoming = item['upcoming_bookings'];
    final levelLabel = switch (level) {
      1 => 'Level 1 · pushed again',
      2 => 'Level 2 · on-call paged',
      3 => 'Level 3 · customer told to call',
      _ => '',
    };
    final style = sosStatusStyle(sosDisplayStatus(item));
    final holder = sosHolderLabel(item, SosScreen.myId());
    // Pending or in call: the wait counts on a ring at the left of the name.
    final queued = SosScreen.isOpen(status);
    final age = sosAgeSeconds(item, DateTime.now());
    final ageLevel = queued ? sosAgeLevel(age) : 0;
    final reason = sosReason(item);
    final updated = sosUpdatedAt(item);
    final jobId = (item['job_id'] ?? '').toString();
    final highlight = ageLevel == 2 || (open && !other && ageLevel == 1);
    final shortId = sosShortId(item);
    // Received — Claimed — Job created: on every SOS in the queue, and on
    // any other once a job was made from it.
    final steps =
        queued
            ? SosSteps(
              claimed: status == 'in_call',
              jobCreated: jobId.isNotEmpty,
            )
            : jobId.isNotEmpty
            ? const SosSteps(claimed: true, jobCreated: true)
            : null;
    // Under the name: the phone, and in the queue the short id after it
    // (the top row with the id is gone there).
    final subline =
        queued ? [if (phone.isNotEmpty) phone, shortId].join(' · ') : phone;

    // The main action across the card (red), the others two by two (grey).
    Widget? main;
    final more = <Widget>[];
    if (open && other) {
      main =
          fullAdmin
              ? _CardButton(
                label: 'Take over',
                primary: true,
                loading: _working,
                onPressed: _working ? null : () => _takeOver(claimerName),
              )
              : const _CardButton(label: 'Being handled', onPressed: null);
    }
    if (open && !other) {
      main = _CardButton(
        label: 'Create job',
        primary: true,
        loading: _working,
        onPressed:
            _working
                ? null
                : () => _run(
                  () => SosScreen.claimAndCreate(context, item, widget.reload),
                ),
      );
      more.add(
        _CardButton(label: 'Not a job', onPressed: _working ? null : _notAJob),
      );
      more.add(
        _CardButton(label: 'Schedule', onPressed: _working ? null : _schedule),
      );
      if (mine) {
        more.add(
          _CardButton(label: 'Release', onPressed: _working ? null : _release),
        );
      }
    }
    if (jobId.isNotEmpty) {
      more.add(
        _CardButton(
          label: 'Open job',
          icon: Icons.open_in_new,
          onPressed:
              () =>
                  Navigator.of(context).pushNamed(Routes.jobDetailPath(jobId)),
        ),
      );
    } else if (!open) {
      more.add(const _CardButton(label: 'View only', onPressed: null));
    }

    const radius = BorderRadius.all(Radius.circular(22));
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 15, 16, 16),
      decoration: const BoxDecoration(
        color: AppColors.surface,
        borderRadius: radius,
      ),
      // Waiting too long: a red edge, as the website marks the row. Drawn
      // over the card, so nothing in it moves when the edge comes on.
      foregroundDecoration:
          highlight
              ? BoxDecoration(
                borderRadius: radius,
                border: Border.all(color: AppColors.primary, width: 1.5),
              )
              : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Done with (expired, accepted, closed…): the id and the status
          // at the top, as before. In the queue the ring and the steps say
          // it.
          if (!queued)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: _TopRow(
                shortId: shortId,
                level: level,
                label: style.$1,
                color: Color(style.$2),
                background: Color(style.$3),
              ),
            ),
          Padding(
            padding: EdgeInsets.only(bottom: steps == null ? 4 : 0),
            child: Row(
              children: [
                if (queued) ...[
                  CountdownRing(seconds: age),
                  const SizedBox(width: 12),
                ],
                Expanded(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        name.isEmpty ? '—' : name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AdminTypography.body.copyWith(
                          fontSize: 20,
                          height: 1.25,
                          fontWeight: FontWeight.w700,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      if (subline.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(
                            subline,
                            style: AdminTypography.body.copyWith(
                              fontSize: 14,
                              height: 1.3,
                              color: AppColors.greyText,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                if (phone.isNotEmpty) ...[
                  const SizedBox(width: 10),
                  RoundIconButton(
                    icon: Icons.call_outlined,
                    tooltip: 'Call',
                    onPressed: () => callNumber(context, phone),
                  ),
                ],
                if (point != null) ...[
                  const SizedBox(width: 10),
                  RoundIconButton(
                    icon: Icons.map_outlined,
                    tooltip: 'Map',
                    onPressed:
                        () => openMaps(context, lat: point.lat, lng: point.lng),
                  ),
                ],
              ],
            ),
          ),
          if (steps != null)
            Padding(
              padding: const EdgeInsets.only(top: 14, bottom: 4),
              child: steps,
            ),
          if (owes > 0)
            InfoLine(
              Icons.payments_outlined,
              'Owes ${formatQar(owes)} from earlier jobs: collect on site',
              color: const Color(0xFFB45309),
              bold: true,
            ),
          InfoLine(
            Icons.directions_car_outlined,
            [vehicle, plate].where((s) => s.isNotEmpty).join(' · '),
          ),
          InfoLine(
            Icons.build_outlined,
            (item['service_type'] ?? '').toString(),
          ),
          if (point != null)
            InfoLine(
              Icons.location_on_outlined,
              '${point.lat.toStringAsFixed(5)}, ${point.lng.toStringAsFixed(5)}'
              '${accuracy != null ? ' (±$accuracy m)' : ''}',
            ),
          if (holder.isNotEmpty)
            InfoLine(
              Icons.headset_mic_outlined,
              holder,
              bold: true,
              color: mine ? AppColors.success : null,
            ),
          if (levelLabel.isNotEmpty && open)
            InfoLine(
              Icons.warning_amber_rounded,
              levelLabel,
              color: AppColors.danger,
              bold: true,
            ),
          if (released > 0 && open)
            InfoLine(Icons.replay, 'Claim released ×$released'),
          if (item['after_hours'] == true)
            const InfoLine(Icons.nightlight_outlined, 'Raised after hours'),
          if (upcoming is List && upcoming.isNotEmpty)
            InfoLine(
              Icons.event_outlined,
              'Has ${upcoming.length} upcoming booking(s)',
            ),
          if (reason.isNotEmpty) InfoLine(Icons.notes, 'Reason: $reason'),
          if (updated != null)
            InfoLine(
              Icons.access_time_rounded,
              'Updated ${QatarDate.formatDateTime(updated)}',
            ),
          if (main != null || more.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: _ActionGrid(main: main, more: more),
            ),
        ],
      ),
    );
  }
}

/// The top row of an SOS that has left the queue: the short id at the left,
/// the level (L1–L3) and the status at the right.
class _TopRow extends StatelessWidget {
  const _TopRow({
    required this.shortId,
    required this.level,
    required this.label,
    required this.color,
    required this.background,
  });

  final String shortId;
  final int level;
  final String label;
  final Color color;
  final Color background;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Text(
          shortId,
          style: AdminTypography.body.copyWith(
            fontSize: 13,
            height: 1.2,
            fontWeight: FontWeight.w500,
            color: AppColors.greyText,
          ),
        ),
        const SizedBox(width: 8),
        // The pills sit at the right; a long status shortens itself
        // instead of pushing the row off the card.
        Expanded(
          child: Align(
            alignment: AlignmentDirectional.centerEnd,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (level >= 1) ...[
                  _Pill(
                    'L$level',
                    color: AppColors.danger,
                    background: const Color(0xFFFEF3F2),
                  ),
                  const SizedBox(width: 6),
                ],
                Flexible(
                  child: _Pill(label, color: color, background: background),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// A fully round pill with no outline (the level, the status).
class _Pill extends StatelessWidget {
  const _Pill(this.label, {required this.color, required this.background});

  final String label;
  final Color color;
  final Color background;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 24,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: AdminTypography.caption.copyWith(
                fontSize: 12.5,
                height: 1.2,
                fontWeight: FontWeight.w600,
                color: color,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// The main action across the card, then the others two to a row; an odd
/// last one takes the whole row.
class _ActionGrid extends StatelessWidget {
  const _ActionGrid({required this.main, required this.more});

  final Widget? main;
  final List<Widget> more;

  @override
  Widget build(BuildContext context) {
    final rows = <Widget>[
      if (main != null) main!,
      for (var i = 0; i < more.length; i += 2)
        if (i + 1 < more.length)
          Row(
            children: [
              Expanded(child: more[i]),
              const SizedBox(width: 8),
              Expanded(child: more[i + 1]),
            ],
          )
        else
          more[i],
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var i = 0; i < rows.length; i++) ...[
          if (i > 0) const SizedBox(height: 8),
          rows[i],
        ],
      ],
    );
  }
}

/// A 50 px card button: red for the main action, soft grey for the others.
class _CardButton extends StatelessWidget {
  const _CardButton({
    required this.label,
    required this.onPressed,
    this.primary = false,
    this.loading = false,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool primary;
  final bool loading;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final child =
        loading
            ? const SizedBox(
              width: 20,
              height: 20,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: AppColors.greyText,
              ),
            )
            : Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 18),
                  const SizedBox(width: 8),
                ],
                Flexible(
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            );
    final press = loading ? null : onPressed;
    if (primary) {
      return FilledButton(
        onPressed: press,
        style: FilledButton.styleFrom(
          minimumSize: const Size.fromHeight(50),
          padding: const EdgeInsets.symmetric(horizontal: 12),
          disabledBackgroundColor: AppColors.softFill,
          disabledForegroundColor: AppColors.greyText,
          textStyle: _buttonText,
        ),
        child: child,
      );
    }
    return OutlinedButton(
      onPressed: press,
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(50),
        padding: const EdgeInsets.symmetric(horizontal: 12),
        disabledBackgroundColor: AppColors.softFill,
        disabledForegroundColor: AppColors.greyText,
        textStyle: _buttonText,
      ),
      child: child,
    );
  }
}

/// The time and service a "Book for later" was given.
class _Booking {
  const _Booking(this.service, this.when);
  final String service;
  final DateTime when;
}

/// Close as not a job (returns the reason), or book for later (returns a
/// [_Booking]); null keeps the SOS as it is.
class _OutcomeDialog extends StatefulWidget {
  const _OutcomeDialog({
    required this.close,
    required this.customerName,
    required this.serviceType,
  });
  final bool close;
  final String customerName;
  final String serviceType;

  @override
  State<_OutcomeDialog> createState() => _OutcomeDialogState();
}

class _OutcomeDialogState extends State<_OutcomeDialog> {
  late final _reason = TextEditingController();
  late final _service = TextEditingController(text: widget.serviceType);
  DateTime? _when;
  String? _error;

  @override
  void dispose() {
    _reason.dispose();
    _service.dispose();
    super.dispose();
  }

  bool get _ready =>
      widget.close ? _reason.text.trim().isNotEmpty : _when != null;

  void _confirm() {
    if (widget.close) {
      Navigator.pop(context, _reason.text.trim());
      return;
    }
    final when = _when!;
    if (!when.isAfter(DateTime.now())) {
      setState(() => _error = 'Pick a time in the future');
      return;
    }
    final service = _service.text.trim();
    Navigator.pop(
      context,
      _Booking(service.isEmpty ? 'Roadside service' : service, when),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(
        widget.close
            ? 'Close this SOS: not a job?'
            : 'Book this SOS for later?',
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              widget.close
                  ? '${widget.customerName} is told the SOS was closed, with '
                      'the reason below. Use it for a duplicate, a prank, or '
                      'a problem solved on the phone.'
                  : '${widget.customerName} is told the time. The SOS is '
                      'closed and a booking is made.',
              style: AdminTypography.body,
            ),
            const SizedBox(height: 12),
            if (widget.close)
              TextField(
                controller: _reason,
                maxLines: 3,
                maxLength: 300,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  labelText: 'Reason the customer will see',
                ),
              )
            else ...[
              TextField(
                controller: _service,
                decoration: const InputDecoration(
                  labelText: 'Service',
                  hintText: 'Roadside service',
                ),
              ),
              const SizedBox(height: 12),
              DateTimePickerField(
                value: _when,
                label: 'When',
                onChanged:
                    (dt) => setState(() {
                      _when = dt;
                      _error = null;
                    }),
              ),
            ],
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  _error!,
                  style: AdminTypography.caption.copyWith(
                    color: AppColors.danger,
                  ),
                ),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Back'),
        ),
        FilledButton(
          onPressed: _ready ? _confirm : null,
          child: Text(widget.close ? 'Close SOS' : 'Book it'),
        ),
      ],
    );
  }
}
