import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../cubit/paginated_list_cubit.dart';
import '../socket/admin_socket_service.dart';
import '../theme/admin_typography.dart';
import '../theme/app_colors.dart';
import '../theme/app_decorations.dart';
import '../theme/app_spacing.dart';
import 'admin_data_table.dart';
import 'admin_empty_state.dart';
import 'admin_search_field.dart';
import 'filter_chip_bar.dart';
import 'primary_button.dart';

typedef AdminRowBuilder = List<Widget> Function(Map<String, dynamic> item);
typedef AdminCardBuilder =
    Widget Function(
      BuildContext context,
      Map<String, dynamic> item,
      VoidCallback reload,
    );

/// Search, filter chips and a paged list.
///
/// Reloads by itself when the live connection reports a change to one of
/// [topics], after a reconnect, and when the app comes back to the front.
class AdminListScreen extends StatefulWidget {
  const AdminListScreen({
    super.key,
    required this.title,
    required this.endpoint,
    this.columns = const [],
    this.rowBuilder,
    this.cardBuilder,
    this.emptyMessage = 'No records',
    this.searchHint = 'Search',
    this.filterOptions,
    this.filterKey = 'status',
    this.initialFilter = '',
    this.extraQuery,
    this.topics = const {},
    this.onRowTap,
    this.headerActions,
    this.floatingAction,
    this.limit = 20,
    this.initialSearch = '',
  }) : assert(rowBuilder != null || cardBuilder != null);

  final String title;
  final String endpoint;
  final List<AdminTableColumn> columns;
  final AdminRowBuilder? rowBuilder;
  final AdminCardBuilder? cardBuilder;
  final String emptyMessage;
  final String searchHint;
  final List<FilterChipOption>? filterOptions;
  final String filterKey;
  final String initialFilter;
  final Map<String, String>? extraQuery;
  final Set<AdminTopic> topics;
  final void Function(Map<String, dynamic> item)? onRowTap;
  final List<Widget>? headerActions;
  final Widget? floatingAction;
  final int limit;

  /// Search text the list opens with (e.g. `/jobs?search=...`).
  final String initialSearch;

  @override
  State<AdminListScreen> createState() => _AdminListScreenState();
}

class _AdminListScreenState extends State<AdminListScreen> {
  late final PaginatedListCubit _cubit;
  late String _selectedFilter;
  StreamSubscription? _changesSub;
  Timer? _reloadDebounce;
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _selectedFilter = widget.initialFilter;
    _cubit =
        PaginatedListCubit(
            endpoint: widget.endpoint,
            limit: widget.limit,
            filters: {
              ...?widget.extraQuery,
              if (_selectedFilter.isNotEmpty) widget.filterKey: _selectedFilter,
            },
          )
          ..search = widget.initialSearch.trim()
          ..load(refresh: true);
    if (widget.topics.isNotEmpty) {
      _changesSub = AdminSocketService.instance.changes
          .where((c) => widget.topics.contains(c.topic))
          .listen((_) => _scheduleReload());
    }
    _scroll.addListener(() {
      if (_scroll.position.extentAfter < 300) _cubit.loadMore();
    });
  }

  void _scheduleReload() {
    _reloadDebounce?.cancel();
    _reloadDebounce = Timer(const Duration(milliseconds: 500), () {
      if (mounted) _cubit.load(refresh: true);
    });
  }

  @override
  void dispose() {
    _changesSub?.cancel();
    _reloadDebounce?.cancel();
    _scroll.dispose();
    _cubit.close();
    super.dispose();
  }

  Widget _cards(PaginatedListState state) {
    final items = state.items;
    if (state is PaginatedListLoading && items.isEmpty) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    if (items.isEmpty) {
      return ListView(
        children: [
          Container(
            margin: const EdgeInsets.symmetric(horizontal: 16),
            decoration: AppDecorations.card(),
            height: 240,
            child: AdminEmptyState(
              message:
                  state is PaginatedListError
                      ? state.message
                      : widget.emptyMessage,
            ),
          ),
        ],
      );
    }
    final more = items.length < state.total;
    return ListView.separated(
      controller: _scroll,
      // Room at the end for the floating button, when the page has one.
      padding: EdgeInsets.fromLTRB(
        16,
        0,
        16,
        widget.floatingAction != null ? 96 : 24,
      ),
      itemCount: items.length + (more ? 1 : 0),
      separatorBuilder: (_, __) => const SizedBox(height: 10),
      itemBuilder: (context, i) {
        if (i >= items.length) {
          return Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child:
                state is PaginatedListError
                    ? PrimaryButton(
                      label: 'Try again',
                      outlined: true,
                      onPressed: _cubit.loadMore,
                    )
                    : const Center(
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
          );
        }
        return widget.cardBuilder!(
          context,
          items[i],
          () => _cubit.load(refresh: true),
        );
      },
    );
  }

  Widget _table(PaginatedListState state) {
    final items = state.items;
    final rows = items.map(widget.rowBuilder!).toList();
    return Column(
      children: [
        Expanded(
          child: AdminDataTable(
            columns: widget.columns,
            rows: rows,
            emptyMessage:
                state is PaginatedListError && items.isEmpty
                    ? state.message
                    : widget.emptyMessage,
            loading: state is PaginatedListLoading && items.isEmpty,
            onRowTap:
                widget.onRowTap == null
                    ? null
                    : (index) => widget.onRowTap!(items[index]),
          ),
        ),
        if (items.isNotEmpty && items.length < state.total)
          Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: PrimaryButton(
              label: 'Load more',
              outlined: true,
              onPressed: _cubit.loadMore,
            ),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return BlocProvider.value(
      value: _cubit,
      child: Stack(
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 6, 16, 10),
                child: Container(
                  decoration: AppDecorations.toolbar(),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: AdminSearchField(
                              hint: widget.searchHint,
                              initialValue: widget.initialSearch,
                              onChanged: _cubit.searchChanged,
                            ),
                          ),
                          if (widget.headerActions != null) ...[
                            const SizedBox(width: AppSpacing.sm),
                            ...widget.headerActions!,
                          ],
                        ],
                      ),
                      if (widget.filterOptions != null) ...[
                        const SizedBox(height: 10),
                        FilterChipBar(
                          options: widget.filterOptions!,
                          selected: _selectedFilter,
                          onSelected: (value) async {
                            setState(() => _selectedFilter = value);
                            await _cubit.setFilter(widget.filterKey, value);
                          },
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              Expanded(
                child: BlocBuilder<PaginatedListCubit, PaginatedListState>(
                  builder: (context, state) {
                    final body =
                        widget.cardBuilder != null
                            ? _cards(state)
                            : _table(state);
                    return Column(
                      children: [
                        if (state is PaginatedListError &&
                            state.items.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                            child: Text(
                              state.message,
                              style: AdminTypography.caption.copyWith(
                                color: AppColors.danger,
                              ),
                            ),
                          ),
                        Expanded(
                          child: RefreshIndicator(
                            color: AppColors.primary,
                            onRefresh: () => _cubit.load(refresh: true),
                            child: body,
                          ),
                        ),
                      ],
                    );
                  },
                ),
              ),
            ],
          ),
          if (widget.floatingAction != null)
            Positioned(
              right: AppSpacing.md,
              bottom: AppSpacing.md + MediaQuery.paddingOf(context).bottom,
              child: widget.floatingAction!,
            ),
        ],
      ),
    );
  }
}
