import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../api/paginated_list_repository.dart';

part 'paginated_list_state.dart';

/// Paged list loader.
///
/// Fixes from the 21 Nov QA:
/// - A filter or search chosen while a page is loading is no longer dropped:
///   every refresh starts a new request and the answers of older ones are
///   thrown away.
/// - A failed "Load more" no longer skips a page: the page number only
///   moves on when the page arrived.
class PaginatedListCubit extends Cubit<PaginatedListState> {
  PaginatedListCubit({
    required this.endpoint,
    this.filters,
    this.limit = 20,
    PaginatedListRepository? repository,
  }) : _repo = repository ?? PaginatedListRepository(),
       super(PaginatedListInitial());

  final String endpoint;
  Map<String, String>? filters;
  final int limit;
  final PaginatedListRepository _repo;

  List<Map<String, dynamic>> items = [];
  int page = 1;
  int total = 0;
  String search = '';
  String? error;
  Timer? _searchDebounce;

  /// Increases with every refresh; an answer for an older one is ignored.
  int _generation = 0;
  bool _loadingMore = false;
  bool _refreshing = false;

  bool get loading => _refreshing || _loadingMore;

  Future<void> load({bool refresh = false}) async {
    if (refresh || items.isEmpty) return _refresh();
    return loadMore();
  }

  Future<void> _refresh() async {
    final gen = ++_generation;
    _refreshing = true;
    _loadingMore = false;
    error = null;
    if (items.isEmpty) {
      // Speed: show what this list held last time while it refreshes.
      final seen = _repo.remembered(
        endpoint: endpoint,
        limit: limit,
        search: search,
        filters: filters,
      );
      if (seen != null) {
        items = seen.items;
        total = seen.total;
      }
    }
    if (!isClosed) {
      emit(PaginatedListLoading(items: List.from(items), total: total));
    }
    try {
      final result = await _repo.fetch(
        endpoint: endpoint,
        page: 1,
        limit: limit,
        search: search,
        filters: filters,
      );
      if (gen != _generation || isClosed) return;
      page = 1;
      items = result.items;
      total = result.total;
      _refreshing = false;
      emit(PaginatedListLoaded(items: List.from(items), total: total));
    } catch (e) {
      if (gen != _generation || isClosed) return;
      _refreshing = false;
      error = _clean(e);
      emit(
        PaginatedListError(
          message: error!,
          items: List.from(items),
          total: total,
        ),
      );
    }
  }

  void searchChanged(String value) {
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 400), () {
      search = value.trim();
      _refresh();
    });
  }

  Future<void> setFilter(String key, String value) async {
    filters ??= {};
    if (value.isEmpty) {
      filters!.remove(key);
    } else {
      filters![key] = value;
    }
    items = [];
    await _refresh();
  }

  Future<void> setFilters(Map<String, String> next) async {
    filters = Map.of(next)..removeWhere((_, v) => v.isEmpty);
    items = [];
    await _refresh();
  }

  Future<void> loadMore() async {
    if (_refreshing || _loadingMore || items.length >= total) return;
    final gen = _generation;
    _loadingMore = true;
    emit(PaginatedListLoading(items: List.from(items), total: total));
    try {
      final result = await _repo.fetch(
        endpoint: endpoint,
        page: page + 1,
        limit: limit,
        search: search,
        filters: filters,
      );
      if (gen != _generation || isClosed) return;
      page += 1;
      final seen = items.map(_idOf).whereType<String>().toSet();
      items = [
        ...items,
        ...result.items.where((e) {
          final id = _idOf(e);
          return id == null || !seen.contains(id);
        }),
      ];
      total = result.total;
      _loadingMore = false;
      emit(PaginatedListLoaded(items: List.from(items), total: total));
    } catch (e) {
      if (gen != _generation || isClosed) return;
      _loadingMore = false;
      error = _clean(e);
      emit(
        PaginatedListError(
          message: error!,
          items: List.from(items),
          total: total,
        ),
      );
    }
  }

  static String? _idOf(Map<String, dynamic> e) =>
      (e['_id'] ?? e['id'])?.toString();

  static String _clean(Object e) {
    final s = e.toString();
    return s.startsWith('Exception: ') ? s.substring(11) : s;
  }

  @override
  Future<void> close() {
    _searchDebounce?.cancel();
    return super.close();
  }
}
