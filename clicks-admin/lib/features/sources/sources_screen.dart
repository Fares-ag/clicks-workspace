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
import '../businesses/business_api.dart';
import '../businesses/business_widgets.dart';
import '../partners/partner_logic.dart';
import 'source_sheets.dart';

/// Source Configuration (website pages/SourceConfigurator/Sources.jsx).
///
/// The server sends every source at once (no pages), so the search runs on
/// the phone, over main and sub-source names, as on the website.
class SourcesScreen extends StatefulWidget {
  const SourcesScreen({super.key});

  @override
  State<SourcesScreen> createState() => _SourcesScreenState();
}

class _SourcesScreenState extends State<SourcesScreen> {
  List<Map<String, dynamic>>? _all;
  List<Map<String, dynamic>> _shown = const [];
  String _query = '';
  String? _error;
  final Set<String> _expanded = {};
  String? _busy;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await DioHelper.getWithMemory(
      url: BusinessApi.sources,
      onData: (d) {
        if (!mounted || d is! Map) return;
        final list =
            d['sources'] is List
                ? (d['sources'] as List)
                    .whereType<Map>()
                    .map((e) => Map<String, dynamic>.from(e))
                    .where((s) => !isHiddenSourceName('${s['mainSourceName']}'))
                    .toList()
                : <Map<String, dynamic>>[];
        setState(() {
          _all = list;
          _shown = filterSources(list, _query);
          _error = null;
        });
      },
    );
    if (!mounted) return;
    if (!DioHelper.isOk(res) && _all == null) {
      setState(
        () => _error = DioHelper.errorMessage(res) ?? 'Could not load sources',
      );
    }
  }

  void _search(String q) {
    setState(() {
      _query = q;
      _shown = filterSources(_all ?? const [], q);
    });
  }

  Future<void> _add() async {
    final ok = await openFormSheet<bool>(context, const AddSourceSheet());
    if (ok == true && mounted) {
      showToast(context, 'Source created successfully');
      _load();
    }
  }

  Future<void> _edit(Map<String, dynamic> source) async {
    final ok = await openFormSheet<bool>(
      context,
      EditSourceSheet(source: source),
    );
    if (ok == true && mounted) {
      showToast(context, 'Source updated successfully');
      _load();
    }
  }

  Future<void> _delete(Map<String, dynamic> source) async {
    final ok = await confirmAction(
      context,
      title: 'Are you sure you want to delete this source?',
      message: '${source['mainSourceName'] ?? ''}',
      confirm: 'Delete',
      danger: true,
    );
    if (!ok || !mounted) return;
    final id = '${source['_id']}';
    setState(() => _busy = id);
    final res = await DioHelper.deleteData(url: BusinessApi.source(id));
    if (!mounted) return;
    setState(() => _busy = null);
    if (reportResult(
      context,
      res,
      success: 'Source deleted successfully',
      failure: 'Failed to delete source',
    )) {
      _load();
    }
  }

  Future<void> _deleteSub(Map<String, dynamic> source, Map sub) async {
    final ok = await confirmAction(
      context,
      title: 'Are you sure you want to delete this sub-source?',
      message: '${sub['name'] ?? ''}',
      confirm: 'Delete',
      danger: true,
    );
    if (!ok || !mounted) return;
    final subId = '${sub['_id']}';
    setState(() => _busy = subId);
    final res = await DioHelper.deleteData(
      url: BusinessApi.subSource('${source['_id']}', subId),
    );
    if (!mounted) return;
    setState(() => _busy = null);
    if (reportResult(
      context,
      res,
      success: 'Sub-source deleted successfully',
      failure: 'Failed to delete sub-source',
    )) {
      _load();
    }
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
                  child: AdminSearchField(hint: 'Search', onChanged: _search),
                ),
                const SizedBox(width: AppSpacing.sm),
                PrimaryButton(
                  label: 'Add',
                  compact: true,
                  icon: const Icon(Icons.add, size: 18, color: Colors.white),
                  onPressed: _add,
                ),
              ],
            ),
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            color: AppColors.primary,
            onRefresh: _load,
            child: _body(),
          ),
        ),
      ],
    );
  }

  Widget _body() {
    if (_all == null) {
      if (_error == null) {
        return const Center(child: CircularProgressIndicator(strokeWidth: 2));
      }
      return ListView(
        children: [
          SizedBox(
            height: 320,
            child: AdminEmptyState(
              message: _error!,
              iconAsset: 'assets/icons/warning.svg',
              action: PrimaryButton(label: 'Try again', onPressed: _load),
            ),
          ),
        ],
      );
    }
    if (_shown.isEmpty) {
      return ListView(
        children: const [
          SizedBox(
            height: 280,
            child: AdminEmptyState(message: 'No sources found'),
          ),
        ],
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 96),
      itemCount: _shown.length,
      separatorBuilder: (_, __) => const SizedBox(height: 10),
      itemBuilder: (context, i) {
        final source = _shown[i];
        final id = '${source['_id']}';
        return _SourceCard(
          source: source,
          expanded: _expanded.contains(id),
          busyId: _busy,
          onToggle:
              () => setState(() {
                if (!_expanded.remove(id)) _expanded.add(id);
              }),
          onEdit: () => _edit(source),
          onDelete: () => _delete(source),
          onDeleteSub: (sub) => _deleteSub(source, sub),
        );
      },
    );
  }
}

class _SourceCard extends StatelessWidget {
  const _SourceCard({
    required this.source,
    required this.expanded,
    required this.busyId,
    required this.onToggle,
    required this.onEdit,
    required this.onDelete,
    required this.onDeleteSub,
  });

  final Map<String, dynamic> source;
  final bool expanded;
  final String? busyId;
  final VoidCallback onToggle;
  final VoidCallback onEdit;
  final VoidCallback onDelete;
  final void Function(Map sub) onDeleteSub;

  @override
  Widget build(BuildContext context) {
    final subs =
        source['subSources'] is List
            ? (source['subSources'] as List).whereType<Map>().toList()
            : const <Map>[];
    final id = '${source['_id']}';
    return DispatchCard(
      onTap: onToggle,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${source['mainSourceName'] ?? ''}',
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      subs.isEmpty
                          ? 'No sub-sources'
                          : '${subs.length} sub-source${subs.length == 1 ? '' : 's'}',
                      style: AdminTypography.caption.copyWith(
                        color: AppColors.muted,
                      ),
                    ),
                  ],
                ),
              ),
              Icon(
                expanded ? Icons.expand_less : Icons.expand_more,
                color: AppColors.muted,
              ),
            ],
          ),
          if (expanded && subs.isNotEmpty) ...[
            const SizedBox(height: 8),
            for (final sub in subs)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(
                  children: [
                    const Icon(
                      Icons.subdirectory_arrow_right,
                      size: 16,
                      color: AppColors.muted,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        '${sub['name'] ?? ''}',
                        style: AdminTypography.body,
                      ),
                    ),
                    busyId == '${sub['_id']}'
                        ? const Padding(
                          padding: EdgeInsets.all(12),
                          child: SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
                        )
                        : IconButton(
                          tooltip: 'Delete sub-source',
                          icon: const Icon(
                            Icons.delete_outline,
                            color: AppColors.danger,
                            size: 20,
                          ),
                          onPressed: () => onDeleteSub(sub),
                        ),
                  ],
                ),
              ),
          ],
          CardActions(
            children: [
              SmallAction(
                label: 'Edit',
                icon: Icons.edit_outlined,
                onPressed: onEdit,
              ),
              SmallAction(
                label: 'Delete',
                icon: Icons.delete_outline,
                loading: busyId == id,
                onPressed: onDelete,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
