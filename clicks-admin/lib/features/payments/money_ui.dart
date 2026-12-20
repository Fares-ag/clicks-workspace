import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/primary_button.dart';
import '../../core/helper/cache_helper.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';

// Shared pieces for the money pages: Finance, Money requests, Refunds,
// Payment ledger and Failed events.

final _moneyFormat = NumberFormat('#,##0.00', 'en_US');

/// A number from the server, or null when it is missing or not a number.
num? moneyNum(dynamic value) {
  if (value == null) return null;
  if (value is num) return value.isFinite ? value : null;
  final text = value.toString().replaceAll(',', '').trim();
  if (text.isEmpty) return null;
  final parsed = num.tryParse(text);
  return parsed != null && parsed.isFinite ? parsed : null;
}

/// `QAR 1,234.50`, or `—` when there is no amount. Without a [currency]
/// from the record: the currency of the country the app works in.
String formatMoney(dynamic value, {String? currency}) {
  final n = moneyNum(value);
  if (n == null) return '—';
  final cur =
      (currency ?? '').trim().isEmpty ? currentCurrency() : currency!.trim();
  return '$cur ${_moneyFormat.format(n)}';
}

/// A typed amount: above zero, two decimals; null if not valid.
double? parseAmount(String text) {
  final value = double.tryParse(text.replaceAll(',', '').trim());
  if (value == null || !value.isFinite || value <= 0) return null;
  return (value * 100).round() / 100;
}

String textOf(Map<String, dynamic>? map, String key) {
  final v = map?[key];
  if (v == null) return '';
  final s = v.toString().trim();
  return s == 'null' ? '' : s;
}

Map<String, dynamic>? mapOf(dynamic value) =>
    value is Map ? Map<String, dynamic>.from(value) : null;

/// The signed-in person's id, to mark "(you)" and the two-person rule.
String myAdminId() {
  final user = CacheHelper.getUserProfileSync();
  return textOf(user, 'id').isNotEmpty
      ? textOf(user, 'id')
      : textOf(user, '_id');
}

/// "just now", "12 min ago", "3 h ago", "2 days ago".
String timeAgo(dynamic raw, {DateTime? now}) {
  final at = QatarDate.parse(raw);
  if (at == null) return '';
  final minutes = (now ?? DateTime.now()).difference(at).inMinutes;
  if (minutes < 1) return 'just now';
  if (minutes < 60) return '$minutes min ago';
  final hours = (minutes / 60).round();
  if (hours < 24) return '$hours h ago';
  final days = (hours / 24).round();
  return '$days day${days == 1 ? '' : 's'} ago';
}

/// Loads a paged list from the server, newest answer wins.
///
/// Speed: the first page last seen this session shows at once while the
/// fresh one loads; filters change in place without a full spinner.
class PagedLoader extends ChangeNotifier {
  PagedLoader({
    required this.endpoint,
    required this.listKey,
    this.limit = 20,
    this.paged = true,
    Map<String, dynamic>? query,
  }) : _query = Map.of(query ?? const {});

  final String endpoint;
  final String listKey;
  final int limit;

  /// False for lists the server sends whole (only `limit`, no `page`).
  final bool paged;

  Map<String, dynamic> _query;
  List<Map<String, dynamic>> items = const [];
  int total = 0;

  /// The first page's whole answer (summary cards, counts, totals).
  Map<String, dynamic> body = const {};
  bool loading = false;
  bool loadingMore = false;
  bool loaded = false;
  String? error;
  int _page = 1;
  int _generation = 0;
  bool _disposed = false;

  bool get hasMore => paged && items.length < total;

  Map<String, dynamic> get query => _query;

  Map<String, dynamic> _queryFor(int page) => {
    for (final e in _query.entries)
      if (e.value != null && e.value.toString().isNotEmpty) e.key: e.value,
    if (paged) 'page': page,
    'limit': limit,
  };

  void _apply(dynamic data, {required bool append}) {
    final map = mapOf(data) ?? const <String, dynamic>{};
    final raw = map[listKey];
    final list =
        raw is List
            ? raw
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList()
            : <Map<String, dynamic>>[];
    if (append) {
      items = [...items, ...list];
    } else {
      items = list;
      body = map;
    }
    total = int.tryParse('${map['total'] ?? ''}') ?? items.length;
  }

  /// New filters: reloads from page one.
  void setQuery(Map<String, dynamic> query) {
    _query = Map.of(query);
    items = const [];
    body = const {};
    total = 0;
    loaded = false;
    refresh();
  }

  Future<void> refresh() async {
    final gen = ++_generation;
    error = null;
    loading = true;
    loadingMore = false;
    if (items.isEmpty) {
      final seen = DioHelper.remembered(endpoint, query: _queryFor(1));
      if (seen != null) {
        _apply(seen.data, append: false);
        loaded = true;
      }
    }
    _notify();
    final res = await DioHelper.getData(url: endpoint, query: _queryFor(1));
    if (gen != _generation || _disposed) return;
    loading = false;
    if (DioHelper.isOk(res)) {
      _apply(res.data, append: false);
      _page = 1;
      loaded = true;
    } else {
      error =
          DioHelper.errorMessage(res) ?? 'Could not load this list. Try again.';
    }
    _notify();
  }

  Future<void> loadMore() async {
    if (loading || loadingMore || !hasMore) return;
    final gen = _generation;
    loadingMore = true;
    _notify();
    final res = await DioHelper.getData(
      url: endpoint,
      query: _queryFor(_page + 1),
    );
    if (gen != _generation || _disposed) return;
    loadingMore = false;
    if (DioHelper.isOk(res)) {
      _apply(res.data, append: true);
      _page++;
    } else {
      error = DioHelper.errorMessage(res) ?? 'Could not load more. Try again.';
    }
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

/// Header widgets, then the cards of a [PagedLoader], in one scroll.
/// Pull down to refresh; more pages load near the end.
class PagedCardList extends StatelessWidget {
  const PagedCardList({
    super.key,
    required this.loader,
    required this.header,
    required this.cardBuilder,
    required this.emptyMessage,
    this.emptyAction,
    this.footer,
    this.visibleCount,
  });

  final PagedLoader loader;
  final List<Widget> header;
  final Widget Function(BuildContext context, Map<String, dynamic> item)
  cardBuilder;
  final String emptyMessage;
  final Widget? emptyAction;
  final Widget? footer;

  /// For lists the server sends whole: how many to draw (paged on the phone).
  final int? visibleCount;

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: loader.refresh,
      child: NotificationListener<ScrollNotification>(
        onNotification: (n) {
          if (n.metrics.extentAfter < 400) loader.loadMore();
          return false;
        },
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
              sliver: SliverToBoxAdapter(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: header,
                ),
              ),
            ),
            ListenableBuilder(
              listenable: loader,
              builder: (context, _) => _body(context),
            ),
          ],
        ),
      ),
    );
  }

  Widget _body(BuildContext context) {
    final items = loader.items;
    if (items.isEmpty) {
      Widget child;
      if (loader.loading || !loader.loaded && loader.error == null) {
        child = const Padding(
          padding: EdgeInsets.all(AppSpacing.xl),
          child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
        );
      } else {
        child = EmptyCard(
          message: loader.error ?? emptyMessage,
          error: loader.error != null,
          action:
              loader.error != null
                  ? PrimaryButton(
                    label: 'Try again',
                    outlined: true,
                    compact: true,
                    onPressed: loader.refresh,
                  )
                  : emptyAction,
        );
      }
      return SliverPadding(
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 96),
        sliver: SliverToBoxAdapter(child: child),
      );
    }
    final shown =
        visibleCount == null
            ? items.length
            : visibleCount!.clamp(0, items.length);
    final more = loader.hasMore;
    final extra = (loader.error != null ? 1 : 0);
    return SliverPadding(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 96),
      sliver: SliverList.separated(
        itemCount: extra + shown + (more ? 1 : 0) + (footer != null ? 1 : 0),
        separatorBuilder: (_, __) => const SizedBox(height: 10),
        itemBuilder: (context, i) {
          if (extra == 1 && i == 0) {
            return Text(
              loader.error!,
              style: AdminTypography.caption.copyWith(color: AppColors.danger),
            );
          }
          final index = i - extra;
          if (index < shown) return cardBuilder(context, items[index]);
          if (more && index == shown) {
            return Padding(
              padding: const EdgeInsets.all(AppSpacing.md),
              child:
                  loader.loadingMore
                      ? const Center(
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                      : PrimaryButton(
                        label: 'Load more',
                        outlined: true,
                        onPressed: loader.loadMore,
                      ),
            );
          }
          return footer!;
        },
      ),
    );
  }
}

class EmptyCard extends StatelessWidget {
  const EmptyCard({
    super.key,
    required this.message,
    this.error = false,
    this.action,
  });
  final String message;
  final bool error;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.xl,
      ),
      decoration: AppDecorations.card(),
      child: Column(
        children: [
          Icon(
            error ? Icons.error_outline : Icons.inbox_outlined,
            color: error ? AppColors.danger : AppColors.muted,
            size: 32,
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            message,
            textAlign: TextAlign.center,
            style: AdminTypography.body.copyWith(
              color: error ? AppColors.danger : AppColors.textMuted,
            ),
          ),
          if (action != null) ...[
            const SizedBox(height: AppSpacing.md),
            action!,
          ],
        ],
      ),
    );
  }
}

/// A plain line of explanation under a page's top bar.
class PageIntro extends StatelessWidget {
  const PageIntro(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Text(
        text,
        style: AdminTypography.caption.copyWith(color: AppColors.textMuted),
      ),
    );
  }
}

enum Tone { pending, info, success, danger, warning, muted }

Color toneText(Tone t) => switch (t) {
  Tone.pending => const Color(0xFFB54708),
  Tone.info => const Color(0xFF175CD3),
  Tone.success => const Color(0xFF027A48),
  Tone.danger => const Color(0xFFD92D20),
  Tone.warning => const Color(0xFFDC6803),
  Tone.muted => const Color(0xFF667085),
};

Color toneBack(Tone t) => switch (t) {
  Tone.pending => const Color(0xFFFFFAEB),
  Tone.info => const Color(0xFFEFF8FF),
  Tone.success => const Color(0xFFECFDF3),
  Tone.danger => const Color(0xFFFEF3F2),
  Tone.warning => const Color(0xFFFEF4E6),
  Tone.muted => const Color(0xFFF2F4F7),
};

class ToneBadge extends StatelessWidget {
  const ToneBadge(this.label, {super.key, this.tone = Tone.muted});
  final String label;
  final Tone tone;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: toneBack(tone),
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: toneText(tone).withValues(alpha: 0.35)),
      ),
      child: Text(
        label,
        style: AdminTypography.caption.copyWith(
          color: toneText(tone),
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

/// A coloured box with a sentence (status explanations, warnings).
class ToneBanner extends StatelessWidget {
  const ToneBanner(this.text, {super.key, this.tone = Tone.info});
  final String text;
  final Tone tone;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: AppSpacing.sm),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: toneBack(tone),
        borderRadius: BorderRadius.circular(AppRadii.md),
        border: Border.all(color: toneText(tone).withValues(alpha: 0.3)),
      ),
      child: Text(
        text,
        style: AdminTypography.body.copyWith(
          color: toneText(tone),
          fontSize: 13,
        ),
      ),
    );
  }
}

/// Label above, value below; for amounts inside cards.
class FigureCell extends StatelessWidget {
  const FigureCell({
    super.key,
    required this.label,
    required this.value,
    this.color,
    this.strong = false,
  });
  final String label;
  final String value;
  final Color? color;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: AdminTypography.caption),
        Text(
          value,
          style: AdminTypography.body.copyWith(
            fontWeight: strong ? FontWeight.w700 : FontWeight.w600,
            color: color,
          ),
        ),
      ],
    );
  }
}

/// A tappable day field ("From", "Sent to"). Holds `yyyy-MM-dd` or ''.
class DayField extends StatelessWidget {
  const DayField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.first,
    this.last,
  });

  final String label;
  final String value;
  final ValueChanged<String> onChanged;
  final DateTime? first;
  final DateTime? last;

  @override
  Widget build(BuildContext context) {
    final day = QatarDate.parseLocalDate(value);
    return InkWell(
      borderRadius: BorderRadius.circular(AppRadii.md),
      onTap: () async {
        final now = DateTime.now();
        final lastDay = last ?? DateTime(now.year + 1, 12, 31);
        final firstDay = first ?? DateTime(2023);
        var initial = day ?? (now.isAfter(lastDay) ? lastDay : now);
        if (initial.isBefore(firstDay)) initial = firstDay;
        if (initial.isAfter(lastDay)) initial = lastDay;
        final picked = await showDatePicker(
          context: context,
          initialDate: initial,
          firstDate: firstDay,
          lastDate: lastDay,
          helpText: label,
        );
        if (picked != null) onChanged(QatarDate.toLocalDateString(picked));
      },
      child: InputDecorator(
        decoration: InputDecoration(
          labelText: label,
          isDense: true,
          suffixIcon:
              value.isEmpty
                  ? const Icon(Icons.calendar_today_outlined, size: 18)
                  : IconButton(
                    tooltip: 'Clear',
                    icon: const Icon(Icons.close, size: 18),
                    onPressed: () => onChanged(''),
                  ),
        ),
        child: Text(
          day == null ? 'Any day' : DateFormat('d MMM y').format(day),
          style: AdminTypography.body.copyWith(
            color: day == null ? AppColors.muted : null,
          ),
        ),
      ),
    );
  }
}

/// A row of tabs that scrolls sideways, with an optional count on each.
class MoneyTabs extends StatelessWidget {
  const MoneyTabs({
    super.key,
    required this.tabs,
    required this.selected,
    required this.onSelected,
  });
  final List<(String value, String label, int count)> tabs;
  final String selected;
  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (final t in tabs) ...[
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: ChoiceChip(
                selected: selected == t.$1,
                showCheckmark: false,
                onSelected: (_) => onSelected(t.$1),
                label: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      t.$2,
                      style: AdminTypography.caption.copyWith(
                        fontWeight: FontWeight.w600,
                        color:
                            selected == t.$1
                                ? Colors.white
                                : const Color(0xFF374151),
                      ),
                    ),
                    if (t.$3 > 0) ...[
                      const SizedBox(width: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 1,
                        ),
                        // White on a chosen (red) chip, red on the others.
                        decoration: BoxDecoration(
                          color:
                              selected == t.$1
                                  ? Colors.white
                                  : AppColors.primary,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '${t.$3}',
                          style: AdminTypography.caption.copyWith(
                            color:
                                selected == t.$1
                                    ? AppColors.primary
                                    : Colors.white,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// A tall bottom sheet with a title and a scrolling body.
Future<T?> showMoneySheet<T>(
  BuildContext context, {
  required String title,
  required Widget Function(BuildContext sheetContext) builder,
}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
    ),
    builder:
        (sheetContext) => DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.85,
          minChildSize: 0.4,
          maxChildSize: 0.95,
          builder:
              (ctx, scroll) => Padding(
                padding: EdgeInsets.only(
                  bottom: MediaQuery.viewInsetsOf(ctx).bottom,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        margin: const EdgeInsets.only(top: 8),
                        width: 40,
                        height: 4,
                        decoration: BoxDecoration(
                          color: AppColors.border,
                          borderRadius: BorderRadius.circular(2),
                        ),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 8, 4, 0),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(title, style: AdminTypography.heading),
                          ),
                          IconButton(
                            tooltip: 'Close',
                            icon: const Icon(Icons.close),
                            onPressed: () => Navigator.of(ctx).pop(),
                          ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: SingleChildScrollView(
                        controller: scroll,
                        padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
                        child: builder(ctx),
                      ),
                    ),
                  ],
                ),
              ),
        ),
  );
}

/// Label: value rows for a detail sheet.
class DetailRows extends StatelessWidget {
  const DetailRows(this.rows, {super.key, this.errorLabels = const {}});
  final List<(String, String)> rows;
  final Set<String> errorLabels;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final r in rows)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 8),
            decoration: const BoxDecoration(
              border: Border(bottom: BorderSide(color: AppColors.border)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(r.$1, style: AdminTypography.caption),
                SelectableText(
                  r.$2,
                  style: AdminTypography.body.copyWith(
                    color: errorLabels.contains(r.$1) ? AppColors.danger : null,
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// Re-reads when the app comes back to the front, and every [every] if set.
class RefreshWhileOpen extends StatefulWidget {
  const RefreshWhileOpen({
    super.key,
    required this.onRefresh,
    required this.child,
    this.every,
  });
  final VoidCallback onRefresh;
  final Widget child;
  final Duration? every;

  @override
  State<RefreshWhileOpen> createState() => _RefreshWhileOpenState();
}

class _RefreshWhileOpenState extends State<RefreshWhileOpen> {
  late final AppLifecycleListener _life;
  Timer? _timer;
  bool _front = true;

  @override
  void initState() {
    super.initState();
    _life = AppLifecycleListener(
      onResume: () {
        _front = true;
        widget.onRefresh();
      },
      onHide: () => _front = false,
    );
    if (widget.every != null) {
      _timer = Timer.periodic(widget.every!, (_) {
        if (_front && mounted) widget.onRefresh();
      });
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _life.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
