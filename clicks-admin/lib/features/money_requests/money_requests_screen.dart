import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import '../payments/money_ui.dart';
import 'money_request_actions.dart';

const _tabs = [
  ('waiting', 'Waiting'),
  ('approved', 'Approved, to send'),
  ('sent', 'Sent'),
  ('refused', 'Refused'),
];

const _empty = {
  'waiting': 'No requests waiting.',
  'approved': 'Nothing approved and waiting to be sent.',
  'sent': 'No requests sent yet.',
  'refused': 'No refused or cancelled requests.',
};

/// Technicians' money requests, as the finance portal lists them. Full
/// admins approve, refuse and mark them sent here too (owner, 3 Dec 2026).
class MoneyRequestsScreen extends StatefulWidget {
  const MoneyRequestsScreen({super.key});

  @override
  State<MoneyRequestsScreen> createState() => _MoneyRequestsScreenState();
}

class _MoneyRequestsScreenState extends State<MoneyRequestsScreen> {
  String _tab = 'waiting';
  // The Sent tab's filters.
  String _q = '';
  String _purpose = '';
  String _method = '';
  String _from = '';
  String _to = '';
  int _searchKey = 0;
  ActionOutcome? _notice;

  late final PagedLoader _loader = PagedLoader(
    endpoint: MoneyRequestsApi.list,
    listKey: 'requests',
    query: _query(),
  )..refresh();

  bool get _onSent => _tab == 'sent';
  bool get _filtering =>
      _onSent &&
      (_q.isNotEmpty ||
          _purpose.isNotEmpty ||
          _method.isNotEmpty ||
          _from.isNotEmpty ||
          _to.isNotEmpty);

  Map<String, dynamic> _query() => {
    // The Refused tab lists refused and cancelled together.
    'status': _tab == 'refused' ? 'refused,cancelled' : _tab,
    if (_onSent) ...{
      'search': _q,
      'purpose': _purpose,
      'sent_from': _from,
      'sent_to': _to,
      'transfer_method': _method,
    },
  };

  @override
  void dispose() {
    _loader.dispose();
    super.dispose();
  }

  void _switchTab(String tab) {
    if (tab == _tab) return;
    setState(() {
      _tab = tab;
      _notice = null;
      _q = '';
      _searchKey++;
    });
    _loader.setQuery(_query());
  }

  void _filtersChanged() => _loader.setQuery(_query());

  void _clearFilters() {
    setState(() {
      _q = '';
      _purpose = '';
      _method = '';
      _from = '';
      _to = '';
      _searchKey++;
    });
    _filtersChanged();
  }

  Future<void> _act(RequestAction action, Map<String, dynamic> request) async {
    setState(() => _notice = null);
    final outcome = await openRequestAction(context, action, request);
    if (outcome == null || !mounted) return;
    setState(() => _notice = outcome);
    _loader.refresh();
  }

  @override
  Widget build(BuildContext context) {
    return RefreshWhileOpen(
      onRefresh: _loader.refresh,
      every: const Duration(seconds: 60),
      child: PagedCardList(
        loader: _loader,
        emptyMessage:
            _filtering
                ? 'No sent requests match these filters.'
                : _empty[_tab]!,
        emptyAction:
            _filtering
                ? TextButton(
                  onPressed: _clearFilters,
                  child: const Text('Clear the filters'),
                )
                : null,
        header: [
          const PageIntro(
            'What technicians asked for in their app: parts and battery stock, sent by Fawran, '
            'bank transfer or cash. Finance sees the same list in the finance portal. '
            'Whoever acts first, the other sees it.',
          ),
          ListenableBuilder(
            listenable: _loader,
            builder:
                (context, _) => _SummaryCards(
                  summary: mapOf(_loader.body['summary']),
                  tab: _tab,
                  onOpen: _switchTab,
                ),
          ),
          const SizedBox(height: AppSpacing.md),
          ListenableBuilder(
            listenable: _loader,
            builder: (context, _) {
              final counts = mapOf(_loader.body['counts']) ?? const {};
              int count(String k) => int.tryParse('${counts[k] ?? 0}') ?? 0;
              return MoneyTabs(
                tabs: [
                  for (final t in _tabs)
                    (
                      t.$1,
                      t.$2,
                      t.$1 == 'waiting' || t.$1 == 'approved' ? count(t.$1) : 0,
                    ),
                ],
                selected: _tab,
                onSelected: _switchTab,
              );
            },
          ),
          const SizedBox(height: AppSpacing.sm),
          if (_notice != null)
            _Notice(
              text: _notice!.stale ? staleMessage : (_notice!.message ?? ''),
              error: _notice!.stale,
              onClose: () => setState(() => _notice = null),
            ),
          if (_onSent) ...[
            _sentFilters(),
            const SizedBox(height: AppSpacing.sm),
            ListenableBuilder(
              listenable: _loader,
              builder: (context, _) => _sentSummary(),
            ),
          ],
        ],
        cardBuilder:
            (context, r) => MoneyRequestCard(
              request: r,
              showMethod: _onSent,
              onAction: (a) => _act(a, r),
            ),
      ),
    );
  }

  Widget _sentFilters() {
    final today = DateTime.now();
    return Container(
      padding: const EdgeInsets.all(AppSpacing.sm),
      decoration: AppDecorations.toolbar(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AdminSearchField(
            key: ValueKey('mr-search-$_searchKey'),
            hint: 'MR number, job, technician name or phone',
            onChanged: (v) {
              if (v == _q) return;
              setState(() => _q = v);
              _filtersChanged();
            },
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: _Select(
                  label: 'For',
                  value: _purpose,
                  options: [
                    ('', 'Everything'),
                    ...purposeLabels.entries.map((e) => (e.key, e.value)),
                  ],
                  onChanged: (v) {
                    setState(() => _purpose = v);
                    _filtersChanged();
                  },
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: _Select(
                  label: 'Method',
                  value: _method,
                  options: [('', 'Any method'), ...transferMethods],
                  onChanged: (v) {
                    setState(() => _method = v);
                    _filtersChanged();
                  },
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: DayField(
                  label: 'Sent from',
                  value: _from,
                  last: QatarDate.parseLocalDate(_to) ?? today,
                  onChanged: (v) {
                    setState(() => _from = v);
                    _filtersChanged();
                  },
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: DayField(
                  label: 'Sent to',
                  value: _to,
                  first: QatarDate.parseLocalDate(_from),
                  last: today,
                  onChanged: (v) {
                    setState(() => _to = v);
                    _filtersChanged();
                  },
                ),
              ),
            ],
          ),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: _filtering ? _clearFilters : null,
              child: const Text('Clear'),
            ),
          ),
        ],
      ),
    );
  }

  Widget _sentSummary() {
    if (!_loader.loaded || _loader.error != null) {
      return const SizedBox.shrink();
    }
    final total = _loader.total;
    final sentTotal = _loader.body['sent_total'];
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: Text.rich(
        TextSpan(
          style: AdminTypography.body,
          children: [
            TextSpan(
              text: '$total request${total == 1 ? '' : 's'}',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            TextSpan(
              text:
                  _filtering
                      ? (total == 1 ? ' matches' : ' match')
                      : ' sent in all',
            ),
            if (sentTotal is num) ...[
              const TextSpan(text: ' · '),
              TextSpan(
                text: formatMoney(sentTotal),
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              const TextSpan(text: ' sent'),
            ],
          ],
        ),
      ),
    );
  }
}

class _Select extends StatelessWidget {
  const _Select({
    required this.label,
    required this.value,
    required this.options,
    required this.onChanged,
  });
  final String label;
  final String value;
  final List<(String, String)> options;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return DropdownButtonFormField<String>(
      key: ValueKey('$label:$value'),
      initialValue: value,
      isExpanded: true,
      decoration: InputDecoration(labelText: label, isDense: true),
      items: [
        for (final o in options)
          DropdownMenuItem(
            value: o.$1,
            child: Text(o.$2, overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: (v) => onChanged(v ?? ''),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({
    required this.text,
    required this.error,
    required this.onClose,
  });
  final String text;
  final bool error;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final tone = error ? Tone.danger : Tone.success;
    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.sm),
      padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
      decoration: BoxDecoration(
        color: toneBack(tone),
        borderRadius: BorderRadius.circular(AppRadii.md),
        border: Border.all(color: toneText(tone).withValues(alpha: 0.3)),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              text,
              style: AdminTypography.body.copyWith(
                color: toneText(tone),
                fontSize: 13,
              ),
            ),
          ),
          IconButton(
            tooltip: 'Dismiss',
            icon: Icon(Icons.close, size: 18, color: toneText(tone)),
            onPressed: onClose,
          ),
        ],
      ),
    );
  }
}

/// "2026-12" → "December".
String _monthName(String month) {
  final at = DateTime.tryParse('$month-01');
  return at == null ? 'this month' : DateFormat('MMMM').format(at);
}

String _plural(int n) => '$n request${n == 1 ? '' : 's'}';

/// The cards above the tabs: every request, whatever the filters. A card
/// opens its tab.
class _SummaryCards extends StatelessWidget {
  const _SummaryCards({
    required this.summary,
    required this.tab,
    required this.onOpen,
  });
  final Map<String, dynamic>? summary;
  final String tab;
  final ValueChanged<String> onOpen;

  @override
  Widget build(BuildContext context) {
    final s = summary;
    if (s == null) return const SizedBox.shrink();
    final waiting = mapOf(s['waiting']) ?? const {};
    final approved = mapOf(s['approved']) ?? const {};
    final sent = mapOf(s['sent']) ?? const {};
    final refused = mapOf(s['refused']) ?? const {};
    int n(Map m, String k) => int.tryParse('${m[k] ?? 0}') ?? 0;
    final waitedFor = timeAgo(waiting['oldest_at']).replaceAll(' ago', '');
    final cards = [
      _CardData(
        'waiting',
        'Waiting for approval',
        formatMoney(waiting['amount'] ?? 0),
        [
          _plural(n(waiting, 'count')),
          if (n(waiting, 'count') > 0 && waitedFor.isNotEmpty)
            'Oldest waiting $waitedFor',
        ],
        n(waiting, 'count') > 0 ? Tone.pending : null,
      ),
      _CardData(
        'approved',
        'Approved, to send',
        formatMoney(approved['amount'] ?? 0),
        [_plural(n(approved, 'count'))],
        n(approved, 'count') > 0 ? Tone.info : null,
      ),
      _CardData(
        'sent',
        'Sent in ${_monthName(textOf(sent, 'month'))}',
        formatMoney(sent['month_amount'] ?? 0),
        [
          _plural(n(sent, 'month_count')),
          '${formatMoney(sent['amount'] ?? 0)} sent in all',
        ],
        Tone.success,
      ),
      _CardData('refused', 'Refused or cancelled', '${n(refused, 'count')}', [
        n(refused, 'cancelled') > 0
            ? '${n(refused, 'cancelled')} cancelled by the technician'
            : 'None cancelled',
      ], null),
    ];
    Widget card(_CardData c) => Expanded(
      child: _SummaryCard(
        data: c,
        active: tab == c.key,
        onTap: () => onOpen(c.key),
      ),
    );
    return Column(
      children: [
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              card(cards[0]),
              const SizedBox(width: 10),
              card(cards[1]),
            ],
          ),
        ),
        const SizedBox(height: 10),
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              card(cards[2]),
              const SizedBox(width: 10),
              card(cards[3]),
            ],
          ),
        ),
      ],
    );
  }
}

class _CardData {
  const _CardData(this.key, this.label, this.value, this.lines, this.tone);
  final String key;
  final String label;
  final String value;
  final List<String> lines;
  final Tone? tone;
}

class _SummaryCard extends StatelessWidget {
  const _SummaryCard({
    required this.data,
    required this.active,
    required this.onTap,
  });
  final _CardData data;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final accent = data.tone == null ? AppColors.muted : toneText(data.tone!);
    return Material(
      color: Colors.transparent,
      child: Ink(
        decoration: AppDecorations.card(
          color: data.tone == null ? null : toneBack(data.tone!),
        ).copyWith(
          border: Border.all(
            color: active ? AppColors.primary : AppColors.border,
            width: active ? 1.5 : 1,
          ),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(AppRadii.lg),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  data.label,
                  style: AdminTypography.caption.copyWith(
                    color: accent,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  data.value,
                  style: AdminTypography.body.copyWith(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                for (final l in data.lines)
                  Text(l, style: AdminTypography.caption),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// "10:40 AM" today, "1 Dec, 10:40 AM" before.
String _askedAt(dynamic raw) {
  final at = QatarDate.parse(raw);
  if (at == null) return '—';
  final now = DateTime.now();
  final time = DateFormat('h:mm a').format(at);
  if (at.year == now.year && at.month == now.month && at.day == now.day) {
    return time;
  }
  return '${DateFormat('d MMM').format(at)}, $time';
}

class MoneyRequestCard extends StatelessWidget {
  const MoneyRequestCard({
    super.key,
    required this.request,
    required this.showMethod,
    required this.onAction,
  });
  final Map<String, dynamic> request;
  final bool showMethod;
  final ValueChanged<RequestAction> onAction;

  @override
  Widget build(BuildContext context) {
    final r = request;
    final status = textOf(r, 'status');
    final tech = mapOf(r['technician']) ?? const {};
    final job = mapOf(r['job']);
    final jobId = textOf(job, 'id');
    final shown =
        status == 'sent'
            ? (r['amount_sent'] ?? r['amount_approved'])
            : status == 'approved'
            ? r['amount_approved']
            : r['amount_requested'];
    final differs =
        (status == 'sent' || status == 'approved') &&
        moneyNum(shown) != moneyNum(r['amount_requested']);
    final open = status == 'waiting' || status == 'approved';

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
                      requestLabel(r),
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      _askedAt(r['created_at']),
                      style: AdminTypography.caption,
                    ),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    requestMoney(r, shown),
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w700,
                      fontSize: 15,
                    ),
                  ),
                  if (differs)
                    Text(
                      'asked ${requestMoney(r, r['amount_requested'])}',
                      style: AdminTypography.caption,
                    ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 6),
          _StatusBlock(request: r),
          const SizedBox(height: 4),
          InfoLine(
            Icons.engineering_outlined,
            textOf(tech, 'name').isEmpty ? '—' : textOf(tech, 'name'),
            bold: true,
          ),
          InfoLine(Icons.phone_outlined, textOf(tech, 'phone')),
          InfoLine(Icons.shopping_bag_outlined, purposeWithJob(r)),
          InfoLine(Icons.store_outlined, textOf(r, 'shop')),
          InfoLine(
            Icons.notes_outlined,
            textOf(r, 'note').isEmpty ? 'No note' : textOf(r, 'note'),
          ),
          if (textOf(r, 'finance_note').isNotEmpty)
            InfoLine(
              Icons.reply_outlined,
              'Note to technician: ${textOf(r, 'finance_note')}',
            ),
          if (showMethod) ...[
            InfoLine(Icons.swap_horiz, 'Method: ${transferMethodLabel(r)}'),
            if (textOf(r, 'fawran_reference').isNotEmpty)
              InfoLine(Icons.tag, 'Ref ${textOf(r, 'fawran_reference')}'),
          ],
          CardActions(
            children: [
              if (r['has_photo'] == true)
                SmallAction(
                  label: 'Photo',
                  icon: Icons.image_outlined,
                  onPressed: () => showRequestPhoto(context, r),
                ),
              if (jobId.isNotEmpty)
                SmallAction(
                  label:
                      'Job ${textOf(job, 'reference').isEmpty ? '' : textOf(job, 'reference')}'
                          .trim(),
                  icon: Icons.work_outline,
                  onPressed:
                      () => Navigator.of(
                        context,
                      ).pushNamed(Routes.jobDetailPath(jobId)),
                ),
              if (textOf(tech, 'phone').isNotEmpty)
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  onPressed: () => callNumber(context, textOf(tech, 'phone')),
                ),
              if (open)
                SmallAction(
                  label: 'Refuse',
                  onPressed: () => onAction(RequestAction.refuse),
                ),
              if (status == 'waiting')
                SmallAction(
                  label: 'Approve',
                  primary: true,
                  onPressed: () => onAction(RequestAction.approve),
                ),
              if (status == 'approved')
                SmallAction(
                  label: 'Mark as sent',
                  primary: true,
                  onPressed: () => onAction(RequestAction.sent),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Where the request stands, and who moved it (finance, or an admin).
class _StatusBlock extends StatelessWidget {
  const _StatusBlock({required this.request});
  final Map<String, dynamic> request;

  @override
  Widget build(BuildContext context) {
    final r = request;
    final lines = <Widget>[];
    Widget sub(String t, {Color? color}) =>
        Text(t, style: AdminTypography.caption.copyWith(color: color));
    ToneBadge badge;
    switch (textOf(r, 'status')) {
      case 'waiting':
        badge = const ToneBadge('Waiting for approval', tone: Tone.pending);
        final f = timeAgo(r['created_at']).replaceAll(' ago', '');
        lines.add(sub('for ${f.isEmpty ? 'a moment' : f}'));
      case 'approved':
        badge = const ToneBadge('Approved, not sent yet', tone: Tone.info);
        if (textOf(r, 'approved_by_name').isNotEmpty) {
          final when = timeAgo(r['approved_at']);
          lines.add(
            sub(
              'by ${textOf(r, 'approved_by_name')}${when.isEmpty ? '' : ', $when'}',
            ),
          );
        }
      case 'sent':
        final day = textOf(r, 'sent_date');
        badge = ToneBadge(
          'Sent${day.isEmpty ? '' : ' ${QatarDate.formatDay(day, empty: day)}'}',
          tone: Tone.success,
        );
        if (textOf(r, 'sent_by_name').isNotEmpty) {
          lines.add(sub('by ${textOf(r, 'sent_by_name')}'));
        }
        final settlement = mapOf(r['settlement']);
        lines.add(
          sub(
            textOf(settlement, 'number').isNotEmpty
                ? 'In settlement ${textOf(settlement, 'number')}'
                : 'Goes into the next settlement',
          ),
        );
        if (r['job'] != null) {
          final added = r['job_cost_added'] == true;
          lines.add(
            sub(
              added
                  ? "Added to the job's costs"
                  : (textOf(r, 'job_cost_note').isNotEmpty
                      ? textOf(r, 'job_cost_note')
                      : "Not added to the job's costs"),
              color: added ? AppColors.success : AppColors.warning,
            ),
          );
        }
      case 'cancelled':
        badge = const ToneBadge(
          'Cancelled by the technician',
          tone: Tone.muted,
        );
        final when = timeAgo(r['cancelled_at']);
        if (when.isNotEmpty) lines.add(sub(when));
      default:
        badge = const ToneBadge('Refused', tone: Tone.danger);
        if (textOf(r, 'refused_reason').isNotEmpty) {
          lines.add(
            Text(
              textOf(r, 'refused_reason'),
              style: AdminTypography.body.copyWith(fontSize: 13),
            ),
          );
        }
        if (textOf(r, 'refused_by_name').isNotEmpty) {
          lines.add(sub('by ${textOf(r, 'refused_by_name')}'));
        }
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [badge, ...lines],
    );
  }
}
