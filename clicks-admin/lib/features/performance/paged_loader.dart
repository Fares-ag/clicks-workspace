import 'package:flutter/foundation.dart';

import '../../core/api/dio_helper.dart';

/// A paged list read from an endpoint whose rows sit under [listKey]
/// (`performance`, `logs`), which the shared AdminListScreen does not read.
///
/// Same speed rules as AdminListScreen: the first page as last seen this
/// session shows at once, then the fresh answer replaces it in place.
class PagedLoader extends ChangeNotifier {
  PagedLoader({
    required this.endpoint,
    required this.listKey,
    this.limit = 20,
    this.alwaysSendSearch = false,
  });

  final String endpoint;
  final String listKey;
  final int limit;

  /// The website sends `search=` even when empty (performanceApi.js).
  final bool alwaysSendSearch;

  List<Map<String, dynamic>> items = const [];
  int total = 0;
  bool loading = false;
  bool loadingMore = false;
  String? error;

  /// True once a first answer (remembered or fresh) has arrived.
  bool hasData = false;

  int _page = 1;
  int _generation = 0;
  Map<String, dynamic> _filters = const {};
  String _search = '';
  bool _disposed = false;

  bool get hasMore => items.length < total;

  Map<String, dynamic> _query(int page) => {
    'page': page,
    'limit': limit,
    if (alwaysSendSearch || _search.isNotEmpty) 'search': _search,
    ..._filters,
  };

  /// Reads `{<listKey>: [...], total | pagination.total}`.
  ({List<Map<String, dynamic>> rows, int total}) parse(dynamic data) {
    if (data is! Map) return (rows: const [], total: 0);
    final raw = data[listKey];
    final rows =
        raw is List
            ? raw
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList()
            : <Map<String, dynamic>>[];
    final p = data['pagination'];
    final t = p is Map && p['total'] != null ? p['total'] : data['total'];
    return (
      rows: rows,
      total: t is num ? t.toInt() : int.tryParse('$t') ?? rows.length,
    );
  }

  /// Changes the search / filters and reads page one again.
  Future<void> reload({String? search, Map<String, dynamic>? filters}) {
    if (search != null) _search = search;
    if (filters != null) {
      _filters = {
        for (final e in filters.entries)
          if (e.value != null && '${e.value}'.isNotEmpty) e.key: e.value,
      };
    }
    return _loadFirst();
  }

  Future<void> _loadFirst() async {
    final gen = ++_generation;
    final query = _query(1);
    final seen = DioHelper.remembered(endpoint, query: query);
    if (seen != null) {
      final r = parse(seen.data);
      items = r.rows;
      total = r.total;
      hasData = true;
    }
    loading = true;
    error = null;
    _notify();
    final res = await DioHelper.getData(url: endpoint, query: query);
    if (gen != _generation || _disposed) return;
    loading = false;
    if (DioHelper.isOk(res)) {
      final r = parse(res.data);
      items = r.rows;
      total = r.total;
      _page = 1;
      hasData = true;
    } else {
      error = DioHelper.errorMessage(res) ?? 'The list did not load.';
      if (seen == null) {
        items = const [];
        total = 0;
      }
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
      query: _query(_page + 1),
    );
    if (gen != _generation || _disposed) return;
    loadingMore = false;
    if (DioHelper.isOk(res)) {
      final r = parse(res.data);
      _page += 1;
      items = [...items, ...r.rows];
      total = r.total;
      error = null;
    } else {
      error = DioHelper.errorMessage(res) ?? 'More rows did not load.';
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
