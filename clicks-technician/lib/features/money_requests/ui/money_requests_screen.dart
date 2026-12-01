import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/money_request.dart';
import '../logic/money_requests_cubit.dart';
import 'money_request_detail_screen.dart';
import 'money_request_form_screen.dart';
import 'money_request_parts.dart';

/// Every money request of this technician, newest first, by status.
class MoneyRequestsScreen extends StatelessWidget {
  const MoneyRequestsScreen({super.key, this.filter = MoneyFilter.all});

  final MoneyFilter filter;

  static Route<void> route({MoneyFilter filter = MoneyFilter.all}) =>
      MaterialPageRoute<void>(
        builder: (_) => MoneyRequestsScreen(filter: filter),
      );

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (_) => MoneyListCubit()..load(filter: filter),
      child: const _ListView(),
    );
  }
}

class _ListView extends StatefulWidget {
  const _ListView();

  @override
  State<_ListView> createState() => _ListViewState();
}

class _ListViewState extends State<_ListView> {
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.position.extentAfter < 300) {
        context.read<MoneyListCubit>().loadMore();
      }
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _open(MoneyRequest r) async {
    await Navigator.of(context)
        .push(MoneyRequestDetailScreen.route(r.id, initial: r));
    // A request cancelled there shows as cancelled here.
    if (mounted) context.read<MoneyListCubit>().refresh();
  }

  Future<void> _new() async {
    await Navigator.of(context).push(MoneyRequestFormScreen.route());
    if (mounted) context.read<MoneyListCubit>().refresh();
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<MoneyListCubit>().state;
    final cubit = context.read<MoneyListCubit>();

    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(
        title: t('Money requests'),
        actions: [
          SizedBox(
            height: SanadSizes.buttonHeightSmall.h,
            child: ElevatedButton.icon(
              onPressed: _new,
              style: ElevatedButton.styleFrom(
                backgroundColor: SanadColors.red,
                foregroundColor: Colors.white,
                elevation: 0,
                minimumSize: Size.zero,
                padding: EdgeInsets.symmetric(horizontal: 12.w),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(SanadRadius.button.r),
                ),
              ),
              icon: Icon(Icons.add_rounded, size: 18.r),
              label: Text(t('New'),
                  style:
                      moneyText(13, Colors.white, weight: FontWeight.w600)),
            ),
          ),
        ],
      ),
      body: Column(
        children: [
          SizedBox(
            height: 46.h,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: EdgeInsets.symmetric(horizontal: 16.w, vertical: 4.h),
              children: [
                for (final f in MoneyFilter.values) ...[
                  _FilterChip(
                    label: _filterLabel(f),
                    selected: state.filter == f,
                    onTap: () => cubit.setFilter(f),
                  ),
                  SizedBox(width: 8.w),
                ],
              ],
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              color: SanadColors.red,
              onRefresh: cubit.refresh,
              child: _body(state),
            ),
          ),
        ],
      ),
    );
  }

  Widget _body(MoneyListState state) {
    if (state.loading && state.requests.isEmpty) {
      return ListView(
        children: [
          SizedBox(height: 120.h),
          const Center(
              child: CircularProgressIndicator(color: SanadColors.red)),
        ],
      );
    }
    if (state.requests.isEmpty) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.all(24.w),
        children: [
          SizedBox(height: 80.h),
          Icon(moneyIcon, size: 44.r, color: SanadColors.faint),
          SizedBox(height: 10.h),
          Text(
            state.error ?? _emptyText(state.filter),
            textAlign: TextAlign.center,
            style: moneyText(14, SanadColors.muted, height: 1.4),
          ),
          if (state.error != null)
            Center(
              child: TextButton(
                onPressed: context.read<MoneyListCubit>().refresh,
                child: Text(t('Retry')),
              ),
            ),
        ],
      );
    }
    return ListView.separated(
      controller: _scroll,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: EdgeInsets.fromLTRB(16.w, 4.h, 16.w, 24.h),
      itemCount: state.requests.length + (state.hasMore ? 1 : 0),
      separatorBuilder: (_, __) => SizedBox(height: SanadSizes.gap.h),
      itemBuilder: (context, i) {
        if (i >= state.requests.length) {
          return Padding(
            padding: EdgeInsets.symmetric(vertical: 12.h),
            child: Center(
              child: state.loadingMore
                  ? const CircularProgressIndicator(color: SanadColors.red)
                  : TextButton(
                      onPressed: context.read<MoneyListCubit>().loadMore,
                      child: Text(t('Show more')),
                    ),
            ),
          );
        }
        final r = state.requests[i];
        return MoneyRequestCard(request: r, onTap: () => _open(r));
      },
    );
  }
}

String _filterLabel(MoneyFilter f) => switch (f) {
      MoneyFilter.all => t('All'),
      MoneyFilter.waiting => t('Waiting'),
      MoneyFilter.sent => t('Sent'),
      MoneyFilter.refused => t('Refused'),
    };

String _emptyText(MoneyFilter f) => switch (f) {
      MoneyFilter.all => t(
          'No money requests yet. When you need money to buy something for work, tap New.'),
      MoneyFilter.waiting => t('No requests waiting for finance.'),
      MoneyFilter.sent => t('No money sent to you yet.'),
      MoneyFilter.refused => t('No refused or cancelled requests.'),
    };

class _FilterChip extends StatelessWidget {
  const _FilterChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(17.r);
    return Material(
      color: selected ? SanadColors.red : SanadColors.card,
      borderRadius: radius,
      child: InkWell(
        borderRadius: radius,
        onTap: onTap,
        child: Container(
          padding: EdgeInsets.symmetric(horizontal: 14.w),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            borderRadius: radius,
            border: Border.all(
                color: selected ? SanadColors.red : SanadColors.line),
          ),
          child: Text(
            label,
            style: moneyText(13, selected ? Colors.white : SanadColors.ink,
                weight: selected ? FontWeight.w600 : FontWeight.w500),
          ),
        ),
      ),
    );
  }
}

/// The Earnings card: how many requests are waiting, a button to ask, and
/// the way to the list.
class MoneyRequestsCard extends StatefulWidget {
  const MoneyRequestsCard({super.key, this.visible = true, this.refreshTick = 0});

  /// Earnings is built with the other tabs; it reads only when shown.
  final bool visible;

  /// Changes when Earnings is pulled down: the card reads again.
  final int refreshTick;

  @override
  State<MoneyRequestsCard> createState() => _MoneyRequestsCardState();
}

class _MoneyRequestsCardState extends State<MoneyRequestsCard> {
  late final MoneySummaryCubit _cubit = MoneySummaryCubit();

  @override
  void initState() {
    super.initState();
    if (widget.visible) _cubit.load();
  }

  @override
  void didUpdateWidget(covariant MoneyRequestsCard old) {
    super.didUpdateWidget(old);
    if ((widget.visible && !old.visible) ||
        widget.refreshTick != old.refreshTick) {
      _cubit.load();
    }
  }

  @override
  void dispose() {
    _cubit.close();
    super.dispose();
  }

  Future<void> _go(Route<void> route) async {
    await Navigator.of(context).push(route);
    if (mounted) _cubit.load();
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<MoneySummaryCubit, MoneySummaryState>(
      bloc: _cubit,
      builder: (context, state) {
        return Container(
          padding: EdgeInsets.all(14.w),
          decoration: BoxDecoration(
            color: SanadColors.redWash,
            borderRadius: BorderRadius.circular(SanadRadius.card.r),
            border: Border.all(color: SanadColors.redLine),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Container(
                    width: 40.r,
                    height: 40.r,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(SanadRadius.button.r),
                    ),
                    child: Icon(moneyIcon, color: SanadColors.red, size: 20.r),
                  ),
                  SizedBox(width: 12.w),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(t('Money requests'),
                            style: moneyText(15, SanadColors.ink,
                                weight: FontWeight.w700)),
                        Text(
                          summaryLine(state.summary),
                          style: moneyText(12, SanadColors.muted),
                        ),
                      ],
                    ),
                  ),
                  TextButton(
                    style: TextButton.styleFrom(
                      foregroundColor: SanadColors.red,
                      minimumSize: Size(0, 32.h),
                      padding: EdgeInsets.symmetric(horizontal: 6.w),
                    ),
                    onPressed: () => _go(MoneyRequestsScreen.route()),
                    child: Text(t('See all'),
                        style: moneyText(13, SanadColors.red,
                            weight: FontWeight.w600)),
                  ),
                ],
              ),
              SizedBox(height: 12.h),
              SizedBox(
                height: 40.h,
                child: ElevatedButton.icon(
                  onPressed: () => _go(MoneyRequestFormScreen.route()),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: SanadColors.red,
                    foregroundColor: Colors.white,
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius:
                          BorderRadius.circular(SanadRadius.button.r),
                    ),
                  ),
                  icon: Icon(Icons.add_rounded, size: 18.r),
                  label: Text(t('Request money'),
                      style: moneyText(14, Colors.white,
                          weight: FontWeight.w600)),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// "1 waiting · 1 sent this week", or what to do when there is nothing.
String summaryLine(MoneySummary s) {
  final parts = <String>[
    if (s.waiting > 0) t('{count} waiting', {'count': s.waiting}),
    if (s.approved > 0) t('{count} approved', {'count': s.approved}),
    if (s.sentThisWeek > 0)
      t('{count} sent this week', {'count': s.sentThisWeek}),
  ];
  if (parts.isEmpty) return t('Ask finance for money to buy parts.');
  return parts.join(moneySep);
}
