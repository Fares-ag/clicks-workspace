import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/paginated_list_repository.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/app_list.dart';
import '../../core/components/primary_button.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';

/// A paged list whose query can change as a whole (several filters, a tapped
/// count card), and that keeps the server's whole first answer for pages
/// that read more than the rows (SOS queue counts, booking settings).
///
/// Speed rules, as AdminListScreen:
/// - the first page as last seen this session shows at once, then refreshes
///   in place;
/// - every refresh is numbered and an older answer is dropped;
/// - more rows load as the list nears its end.
class DispatchListController extends ChangeNotifier {
  DispatchListController({
    required this.endpoint,
    this.limit = 20,
    Map<String, String> query = const {},
  }) : _query = Map.of(query);

  final String endpoint;
  final int limit;
  Map<String, String> _query;

  List<Map<String, dynamic>> items = const [];
  int total = 0;

  /// The server's last first-page answer (for counts beside the rows).
  Map<String, dynamic> raw = const {};
  bool refreshing = false;
  bool loadingMore = false;
  bool loadedOnce = false;
  String? error;

  int _page = 1;
  int _generation = 0;
  bool _disposed = false;
  static final _parser = PaginatedListRepository();

  Map<String, String> get query => _query;
  bool get hasMore => _page * limit < total;

  Map<String, dynamic> _pageQuery(int page) => {
    'page': page,
    'limit': limit,
    ..._query,
  };

  /// A new filter, search or card: the old rows go, the new ones (as last
  /// seen, if they were) come at once.
  Future<void> setQuery(Map<String, String> query) {
    _query = Map.of(query);
    items = const [];
    total = 0;
    raw = const {};
    _page = 1;
    return refresh();
  }

  Future<void> refresh() async {
    final gen = ++_generation;
    error = null;
    refreshing = true;
    loadingMore = false;
    if (items.isEmpty) {
      final seen = DioHelper.remembered(endpoint, query: _pageQuery(1));
      if (seen != null) _apply(seen.data, replace: true);
    }
    _notify();
    final res = await DioHelper.getData(url: endpoint, query: _pageQuery(1));
    if (gen != _generation || _disposed) return;
    refreshing = false;
    loadedOnce = true;
    if (DioHelper.isOk(res)) {
      _page = 1;
      _apply(res.data, replace: true);
    } else {
      error = DioHelper.errorMessage(res) ?? 'Could not load the list';
    }
    _notify();
  }

  Future<void> loadMore() async {
    if (refreshing || loadingMore || !hasMore) return;
    final gen = _generation;
    loadingMore = true;
    _notify();
    final next = _page + 1;
    final res = await DioHelper.getData(url: endpoint, query: _pageQuery(next));
    if (gen != _generation || _disposed) return;
    loadingMore = false;
    if (DioHelper.isOk(res)) {
      _page = next;
      _apply(res.data, replace: false);
    } else {
      error = DioHelper.errorMessage(res) ?? 'Could not load more';
    }
    _notify();
  }

  void _apply(dynamic data, {required bool replace}) {
    final parsed = _parser.parse(data, _page);
    if (replace) {
      items = parsed.items;
      if (data is Map) raw = Map<String, dynamic>.from(data);
    } else {
      final seen = items.map(_idOf).whereType<String>().toSet();
      items = [
        ...items,
        ...parsed.items.where((e) {
          final id = _idOf(e);
          return id == null || !seen.contains(id);
        }),
      ];
    }
    total = parsed.total;
  }

  static String? _idOf(Map<String, dynamic> e) =>
      (e['_id'] ?? e['id'] ?? e['sos_id'] ?? e['free_inspection_id'])
          ?.toString();

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

/// The scrolling part of a list page: an optional header that scrolls away
/// (count cards), the rows as cards, paging, pull to refresh, and a reload
/// when the live connection reports a change to one of [topics].
class DispatchListView extends StatefulWidget {
  const DispatchListView({
    super.key,
    required this.controller,
    required this.cardBuilder,
    this.header,
    this.onReload,
    this.topics = const {},
    this.pollEvery,
    this.emptyMessage = 'Nothing here',
    this.bottomPadding = 96,
  });

  final DispatchListController controller;
  final Widget Function(BuildContext context, Map<String, dynamic> item)
  cardBuilder;
  final Widget? header;

  /// What a pull, a live change or the timer reloads (default: the rows).
  final Future<void> Function()? onReload;
  final Set<AdminTopic> topics;

  /// Read again this often while on screen (the website polls its queues).
  final Duration? pollEvery;
  final String emptyMessage;
  final double bottomPadding;

  @override
  State<DispatchListView> createState() => _DispatchListViewState();
}

class _DispatchListViewState extends State<DispatchListView>
    with WidgetsBindingObserver {
  final _scroll = ScrollController();
  StreamSubscription? _changes;
  Timer? _debounce;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _scroll.addListener(() {
      if (_scroll.hasClients && _scroll.position.extentAfter < 400) {
        widget.controller.loadMore();
      }
    });
    if (widget.topics.isNotEmpty) {
      _changes = AdminSocketService.instance.changes
          .where((c) => widget.topics.contains(c.topic))
          .listen((_) => _scheduleReload());
    }
    _startPoll();
  }

  void _startPoll() {
    _poll?.cancel();
    final every = widget.pollEvery;
    if (every != null) _poll = Timer.periodic(every, (_) => _reload());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // No polling while the phone is in a pocket.
    if (state == AppLifecycleState.resumed) {
      _startPoll();
    } else if (state == AppLifecycleState.paused) {
      _poll?.cancel();
    }
  }

  void _scheduleReload() {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 500), _reload);
  }

  Future<void> _reload() async {
    if (!mounted) return;
    await (widget.onReload ?? widget.controller.refresh)();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _changes?.cancel();
    _debounce?.cancel();
    _poll?.cancel();
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _reload,
      child: ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) {
          final c = widget.controller;
          final items = c.items;
          return CustomScrollView(
            controller: _scroll,
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: [
              if (widget.header != null)
                SliverToBoxAdapter(child: widget.header)
              else
                // A little air between the search row and the first card.
                const SliverToBoxAdapter(child: SizedBox(height: 8)),
              if (c.error != null && items.isNotEmpty)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                    child: Text(
                      c.error!,
                      style: AdminTypography.caption.copyWith(
                        fontSize: 13,
                        color: AppColors.danger,
                      ),
                    ),
                  ),
                ),
              if (items.isEmpty)
                SliverToBoxAdapter(child: _empty(c))
              else
                // The app look: cards 16 from the screen edges, 10 apart.
                SliverPadding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  sliver: SliverList.separated(
                    itemCount: items.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder:
                        (context, i) => widget.cardBuilder(context, items[i]),
                  ),
                ),
              if (items.isNotEmpty && c.hasMore)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child:
                        c.error != null && !c.loadingMore
                            ? PrimaryButton(
                              label: 'Try again',
                              outlined: true,
                              onPressed: c.loadMore,
                            )
                            : const Center(
                              child: CircularProgressIndicator(strokeWidth: 2),
                            ),
                  ),
                ),
              SliverToBoxAdapter(child: SizedBox(height: widget.bottomPadding)),
            ],
          );
        },
      ),
    );
  }

  Widget _empty(DispatchListController c) {
    if (c.refreshing && !c.loadedOnce) {
      return const Padding(
        padding: EdgeInsets.all(48),
        child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
      );
    }
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 16),
      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 36),
      decoration: AppDecorations.card(),
      child: Column(
        children: [
          Icon(
            c.error != null ? Icons.cloud_off_outlined : Icons.inbox_outlined,
            size: 40,
            color: AppColors.chevron,
          ),
          const SizedBox(height: 12),
          Text(
            c.error ?? widget.emptyMessage,
            textAlign: TextAlign.center,
            style: AdminTypography.body.copyWith(
              fontSize: 15,
              height: 1.4,
              color: AppColors.greyText,
            ),
          ),
          if (c.error != null) ...[
            const SizedBox(height: 12),
            PrimaryButton(
              label: 'Try again',
              outlined: true,
              compact: true,
              onPressed: _reload,
            ),
          ],
        ],
      ),
    );
  }
}

/// The height of the square buttons beside the search box. The drawing has
/// 42, but the shared search box is 48 tall (its search icon keeps the
/// 48 px touch size), and the squares line up with it.
const double _kToolbarControl = 48;

/// The search box, a Filter button with its count and page buttons, right
/// on the grey page under the large title (the app look: no white bar).
class DispatchToolbar extends StatelessWidget {
  const DispatchToolbar({
    super.key,
    required this.search,
    this.filterCount,
    this.onFilter,
    this.actions = const [],
    this.below,
  });

  final Widget search;

  /// Null: no Filter button.
  final int? filterCount;
  final VoidCallback? onFilter;
  final List<Widget> actions;
  final Widget? below;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: search),
              if (onFilter != null) ...[
                const SizedBox(width: AppSpacing.sm),
                FilterButton(count: filterCount ?? 0, onPressed: onFilter!),
              ],
              for (final a in actions) ...[
                const SizedBox(width: AppSpacing.sm),
                a,
              ],
            ],
          ),
          if (below != null) ...[const SizedBox(height: 10), below!],
        ],
      ),
    );
  }
}

/// The Filter button: a white rounded square with the filter icon, its
/// count in a red badge on the corner. "Filter" or "Filter (3)", as on the
/// website, is its tooltip and what a screen reader says.
class FilterButton extends StatelessWidget {
  const FilterButton({super.key, required this.count, required this.onPressed});
  final int count;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final active = count > 0;
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(12),
      side:
          active
              ? const BorderSide(color: AppColors.primary, width: 1.5)
              : BorderSide.none,
    );
    return Tooltip(
      message: active ? 'Filter ($count)' : 'Filter',
      child: SizedBox.square(
        dimension: _kToolbarControl,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Positioned.fill(
              child: Material(
                color: AppColors.surface,
                shape: shape,
                child: InkWell(
                  onTap: onPressed,
                  customBorder: shape,
                  child: Icon(
                    Icons.tune_rounded,
                    size: 22,
                    color: active ? AppColors.primary : const Color(0xFF111827),
                  ),
                ),
              ),
            ),
            if (active)
              Positioned(
                top: -6,
                right: -6,
                child: ExcludeSemantics(child: CountBadge(count, ring: true)),
              ),
          ],
        ),
      ),
    );
  }
}

/// `QAR 1,234` or `QAR 1,234.50`, in the currency of the country the app
/// works in (`EGP 1,234` in Egypt).
String formatQar(dynamic amount) {
  final n = amount is num ? amount : num.tryParse('${amount ?? ''}');
  if (n == null) return '—';
  final whole = n == n.roundToDouble();
  return withCurrency(NumberFormat(whole ? '#,##0' : '#,##0.00').format(n));
}

/// A status badge in the exact colours a website page uses for it.
class WebBadge extends StatelessWidget {
  const WebBadge(
    this.label, {
    super.key,
    required this.color,
    required this.background,
    required this.border,
  });

  /// From a website STATUS_COLORS entry: (text, background, border).
  factory WebBadge.of(String label, (int, int, int) colors) => WebBadge(
    label,
    color: Color(colors.$1),
    background: Color(colors.$2),
    border: Color(colors.$3),
  );

  final String label;
  final Color color;
  final Color background;

  /// Kept for the website's colour triples; the app look draws no outline.
  final Color border;

  @override
  Widget build(BuildContext context) =>
      _Pill(label: label, color: color, background: background);
}

/// A small coloured label (payment, tags) beside a status pill.
class TagChip extends StatelessWidget {
  const TagChip(this.label, {super.key, required this.color, this.background});
  final String label;
  final Color color;
  final Color? background;

  @override
  Widget build(BuildContext context) => _Pill(
    label: label,
    color: color,
    background: background ?? color.withValues(alpha: 0.12),
  );
}

/// The app look's pill, the same size as [StatusPill]: fully round, a soft
/// fill, no outline.
class _Pill extends StatelessWidget {
  const _Pill({
    required this.label,
    required this.color,
    required this.background,
  });

  final String label;
  final Color color;
  final Color background;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: AdminTypography.caption.copyWith(
          color: color,
          fontWeight: FontWeight.w600,
          fontSize: 12.5,
        ),
      ),
    );
  }
}
