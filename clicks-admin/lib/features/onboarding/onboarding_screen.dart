import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import 'onboarding_logic.dart';
import 'onboarding_widgets.dart';

/// Customer Onboarding: the Mobile Support Specialist's home page.
///
/// The list answer also carries the counts of every card, so the cards and
/// the list come from one request. Its own loader (not AdminListScreen)
/// because the cards filter by three different query keys.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen>
    with WidgetsBindingObserver, PollWhileVisible {
  static const _limit = 20;

  String _tab = 'all';
  String _search = '';
  bool _mine = false;

  List<Map<String, dynamic>> _items = [];
  int _total = 0;
  int _page = 1;
  Map<String, dynamic> _counts = {};
  Map<String, dynamic> _inspectionCounts = {};
  bool _hasData = false;
  bool _loading = false;
  bool _loadingMore = false;
  String? _error;
  Map<String, dynamic>? _summary;

  /// Increases with every refresh; an older answer is thrown away.
  int _generation = 0;
  final _scroll = ScrollController();

  @override
  Duration get pollEvery => const Duration(seconds: 60);

  @override
  void onPollTick() => _refresh(quiet: true);

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.position.extentAfter < 400) _loadMore();
    });
    _summary = _rememberedSummary();
    _refresh(initial: true);
    startPolling();
  }

  @override
  void dispose() {
    stopPolling();
    _scroll.dispose();
    super.dispose();
  }

  Map<String, dynamic>? _rememberedSummary() {
    final seen = DioHelper.remembered(OnboardingApi.summary);
    return seen?.data is Map ? asMap(seen!.data) : null;
  }

  Map<String, dynamic> _query(int page) => listQuery(
    page: page,
    limit: _limit,
    search: _search,
    tab: _tab,
    mine: _mine,
  );

  void _applyPage(dynamic data, {required bool replace}) {
    final map = asMap(data);
    final rows = asMapList(map['items']);
    _total = asInt(map['total']);
    _counts = asMap(map['counts']);
    _inspectionCounts = asMap(map['inspection_counts']);
    _hasData = true;
    if (replace) {
      _items = rows;
    } else {
      final seen = _items.map((e) => str(e['id'])).toSet();
      _items = [..._items, ...rows.where((e) => !seen.contains(str(e['id'])))];
    }
  }

  /// Page 1 again. [quiet]: a background refresh that keeps loaded pages.
  Future<void> _refresh({bool quiet = false, bool initial = false}) async {
    final gen = ++_generation;
    if (!quiet) {
      // Speed: show what this filter held last time while it refreshes.
      final seen = DioHelper.remembered(OnboardingApi.list, query: _query(1));
      _loading = true;
      _error = null;
      if (seen != null) {
        _applyPage(seen.data, replace: true);
        _page = 1;
      }
      if (!initial) setState(() {});
    }
    final results = await Future.wait([
      DioHelper.getData(url: OnboardingApi.list, query: _query(1)),
      DioHelper.getData(url: OnboardingApi.summary),
    ]);
    if (!mounted || gen != _generation) return;
    final res = results[0];
    final sum = results[1];
    setState(() {
      _loading = false;
      if (DioHelper.isOk(sum) && sum.data is Map) _summary = asMap(sum.data);
      if (DioHelper.isOk(res)) {
        _error = null;
        if (quiet && _page > 1) {
          // Keep the pages already scrolled through; update the counts.
          final map = asMap(res.data);
          _total = asInt(map['total']);
          _counts = asMap(map['counts']);
          _inspectionCounts = asMap(map['inspection_counts']);
        } else {
          _applyPage(res.data, replace: true);
          _page = 1;
        }
      } else if (!quiet || !_hasData) {
        _error =
            DioHelper.errorMessage(res) ??
            'The list could not be loaded. Check the connection and try again.';
      }
    });
  }

  Future<void> _loadMore() async {
    if (_loading || _loadingMore || _items.length >= _total) return;
    final gen = _generation;
    setState(() => _loadingMore = true);
    final res = await DioHelper.getData(
      url: OnboardingApi.list,
      query: _query(_page + 1),
    );
    if (!mounted || gen != _generation) return;
    setState(() {
      _loadingMore = false;
      if (DioHelper.isOk(res)) {
        _page += 1;
        _applyPage(res.data, replace: false);
      } else {
        _error =
            DioHelper.errorMessage(res) ??
            'More customers could not be loaded.';
      }
    });
  }

  void _chooseTab(String key) {
    setState(() {
      _tab = _tab == key ? 'all' : key;
      _items = [];
      _total = 0;
    });
    _refresh();
  }

  void _searchChanged(String value) {
    if (value == _search) return;
    _search = value;
    _items = [];
    _refresh();
  }

  Future<void> _open(String id) async {
    await Navigator.of(context).pushNamed('/onboarding/$id');
    if (mounted) _refresh(quiet: true);
  }

  Future<void> _add() async {
    await Navigator.of(context).pushNamed('/onboarding/new');
    if (mounted) _refresh(quiet: true);
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
          child: Container(
            padding: const EdgeInsets.all(AppSpacing.sm),
            decoration: AppDecorations.toolbar(),
            child: Row(
              children: [
                Expanded(
                  child: AdminSearchField(
                    hint: 'Search name or phone…',
                    initialValue: _search,
                    onChanged: _searchChanged,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                PrimaryButton(
                  label: 'Add customer',
                  compact: true,
                  icon: const Icon(
                    Icons.person_add_alt_1,
                    size: 18,
                    color: Colors.white,
                  ),
                  onPressed: _add,
                ),
              ],
            ),
          ),
        ),
        if (_loading && _hasData)
          const LinearProgressIndicator(minHeight: 2, color: AppColors.primary),
        Expanded(
          child: RefreshIndicator(
            color: AppColors.primary,
            onRefresh: () => _refresh(quiet: true),
            child: _body(),
          ),
        ),
      ],
    );
  }

  Widget _body() {
    final more = _items.length < _total;
    final team =
        _summary?['scope'] == 'team'
            ? asMapList(_summary?['by_staff'])
            : const <Map<String, dynamic>>[];
    final children = <Widget>[
      _Figures(
        summary: _summary,
        counts: _counts,
        inspectionCounts: _inspectionCounts,
        hasData: _hasData,
        tab: _tab,
        mine: _mine,
        onTab: _chooseTab,
        onMine: (v) {
          setState(() {
            _mine = v;
            _items = [];
          });
          _refresh();
        },
      ),
      if (_error != null)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: OnbBox(kind: OnbBoxKind.stop, child: Text(_error!)),
        ),
    ];
    if (_items.isEmpty) {
      if (!_hasData && _loading) {
        children.add(
          const Padding(
            padding: EdgeInsets.all(40),
            child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
          ),
        );
      } else if (_error == null) {
        children.add(
          Container(
            height: 200,
            decoration: AppDecorations.card(),
            child: AdminEmptyState(
              message:
                  _search.isNotEmpty
                      ? 'No customer matches this search.'
                      : (_tab == 'all'
                          ? 'No customers added yet.'
                          : 'No customers here.'),
            ),
          ),
        );
      }
    }
    return ListView.builder(
      controller: _scroll,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 96),
      itemCount:
          children.length +
          _items.length +
          (more ? 1 : 0) +
          (team.isNotEmpty ? 1 : 0),
      itemBuilder: (context, i) {
        if (i < children.length) return children[i];
        var j = i - children.length;
        if (j < _items.length) {
          final row = _items[j];
          return Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: OnboardingCard(
              row: row,
              onOpen: () => _open(str(row['id'])),
            ),
          );
        }
        j -= _items.length;
        if (more && j == 0) {
          return Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child:
                _loadingMore
                    ? const Center(
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                    : PrimaryButton(
                      label: 'Load more',
                      outlined: true,
                      onPressed: _loadMore,
                    ),
          );
        }
        return _TeamTable(rows: team);
      },
    );
  }
}

/// The figures line, the "mine" switch and the two rows of filter cards.
class _Figures extends StatelessWidget {
  const _Figures({
    required this.summary,
    required this.counts,
    required this.inspectionCounts,
    required this.hasData,
    required this.tab,
    required this.mine,
    required this.onTab,
    required this.onMine,
  });

  final Map<String, dynamic>? summary;
  final Map<String, dynamic> counts;
  final Map<String, dynamic> inspectionCounts;
  final bool hasData;
  final String tab;
  final bool mine;
  final ValueChanged<String> onTab;
  final ValueChanged<bool> onMine;

  Widget _row(List<OnbCard> cards, Map<String, dynamic> values, String prefix) {
    return SizedBox(
      // Two lines of title ("Asked for another time") and two of hint.
      height: 128,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: cards.length,
        separatorBuilder: (_, __) => const SizedBox(width: 8),
        itemBuilder: (context, i) {
          final card = cards[i];
          final key = '$prefix${card.key}';
          return _CountTile(
            card: card,
            value: hasData ? asInt(values[card.key]) : null,
            active: tab == key,
            onTap: () => onTab(key),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: AppDecorations.card(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Where customers stand',
            style: AdminTypography.heading.copyWith(fontSize: 16),
          ),
          const SizedBox(height: 2),
          Text(summaryLine(summary), style: AdminTypography.caption),
          SwitchListTile.adaptive(
            value: mine,
            onChanged: onMine,
            dense: true,
            contentPadding: EdgeInsets.zero,
            activeTrackColor: AppColors.primary,
            title: Text('Only customers I follow', style: AdminTypography.body),
          ),
          _row(statusCards, counts, ''),
          const SizedBox(height: 12),
          Text(
            'Free inspections',
            style: AdminTypography.body.copyWith(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          _row(inspectionCards, inspectionCounts, inspectionTabPrefix),
        ],
      ),
    );
  }
}

class _CountTile extends StatelessWidget {
  const _CountTile({
    required this.card,
    required this.value,
    required this.active,
    required this.onTap,
  });

  final OnbCard card;
  final int? value;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tone = (value ?? 0) > 0 ? card.tone : null;
    final accent = switch (tone) {
      OnbTone.warn => const Color(0xFFB54708),
      OnbTone.info => const Color(0xFF175CD3),
      OnbTone.good => const Color(0xFF027A48),
      _ => AppColors.textPrimary,
    };
    return Material(
      color: active ? AppColors.primaryTint : AppColors.surface,
      borderRadius: BorderRadius.circular(AppRadii.md),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(AppRadii.md),
        child: Container(
          width: 136,
          padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(AppRadii.md),
            border: Border.all(
              color: active ? AppColors.primary : AppColors.border,
              width: active ? 1.5 : 1,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                card.label,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: AdminTypography.caption.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
              Text(
                value == null ? '–' : '$value',
                style: AdminTypography.heading.copyWith(
                  color: accent,
                  height: 1.2,
                ),
              ),
              Text(
                card.hint,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: AdminTypography.caption.copyWith(
                  fontSize: 11,
                  height: 1.2,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// One customer in the list.
class OnboardingCard extends StatelessWidget {
  const OnboardingCard({super.key, required this.row, required this.onOpen});
  final Map<String, dynamic> row;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final status = str(row['status']);
    final inspection = str(row['inspection_status']);
    final phone = str(row['phone_number']);
    final cars = asInt(row['vehicles_count']);
    final followUp = row['follow_up_at'];
    final due =
        followUp != null && status != 'not_interested' && isDue(followUp);
    final lastNote = str(asMap(row['last_note'])['text']);
    final createdBy = str(asMap(row['created_by'])['name']);
    final owner = str(asMap(row['assigned_to'])['name']);
    return DispatchCard(
      onTap: onOpen,
      highlight: due,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  str(row['name']).isEmpty ? '—' : str(row['name']),
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              OnbBadge(statusMeta(status)),
            ],
          ),
          InfoLine(Icons.phone_outlined, phone),
          InfoLine(
            Icons.directions_car_outlined,
            cars == 0 ? 'No cars' : '$cars car${cars == 1 ? '' : 's'}',
          ),
          if (inspection.isNotEmpty && inspection != 'none')
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Row(
                children: [
                  Text('Free inspection  ', style: AdminTypography.caption),
                  OnbBadge(inspectionMeta(inspection)),
                ],
              ),
            ),
          if (followUp != null)
            InfoLine(
              Icons.event_outlined,
              'Follow-up ${formatDate(followUp)}${due ? ' · due' : ''}',
              color: due ? AppColors.danger : null,
              bold: due,
            ),
          if (lastNote.isNotEmpty)
            InfoLine(
              Icons.sticky_note_2_outlined,
              lastNote.length > 140
                  ? '${lastNote.substring(0, 140)}…'
                  : lastNote,
            ),
          InfoLine(
            Icons.person_add_alt_outlined,
            'Added ${formatDate(row['created_at'])}${createdBy.isNotEmpty ? ' by $createdBy' : ''}',
          ),
          if (owner.isNotEmpty)
            InfoLine(Icons.support_agent, 'Followed by $owner'),
          CardActions(
            children: [
              SmallAction(label: 'Open', primary: true, onPressed: onOpen),
              if (phone.isNotEmpty)
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  onPressed: () => callNumber(context, phone),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// "By team member" (full admins only, as on the website).
class _TeamTable extends StatelessWidget {
  const _TeamTable({required this.rows});
  final List<Map<String, dynamic>> rows;

  @override
  Widget build(BuildContext context) {
    return OnbSection(
      title: 'By team member',
      children: [
        for (var i = 0; i < rows.length; i++) ...[
          if (i > 0) const Divider(height: 16),
          Text.rich(
            TextSpan(
              text: str(rows[i]['name']),
              style: AdminTypography.body.copyWith(fontWeight: FontWeight.w600),
              children: [
                if (str(rows[i]['role']).isNotEmpty)
                  TextSpan(
                    text: ' · ${str(rows[i]['role'])}',
                    style: AdminTypography.caption,
                  ),
              ],
            ),
          ),
          const SizedBox(height: 2),
          Text(
            'Added ${asInt(rows[i]['added'])} · Last 7 days ${asInt(rows[i]['added_week'])} · '
            'Signed in ${asInt(rows[i]['signed_in'])} · Sign-in rate ${rateText(rows[i]['signed_in_rate'])}',
            style: AdminTypography.caption,
          ),
        ],
      ],
    );
  }
}
