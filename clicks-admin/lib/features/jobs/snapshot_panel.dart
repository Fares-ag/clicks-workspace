import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/components/app_list.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';

/// How a count card is coloured (the website's jobs-stat-chip variants).
enum SnapshotTone { plain, warn, info, accent, revenue }

class SnapshotCard {
  const SnapshotCard({
    required this.kpi,
    required this.label,
    required this.value,
    this.hint = '',
    this.trend,
    this.tone = SnapshotTone.plain,
  });

  /// What a tap lists (`kpi=` on the list).
  final String kpi;
  final String label;
  final String value;
  final String hint;

  /// "+12% vs yesterday".
  final num? trend;
  final SnapshotTone tone;
}

class SnapshotSection {
  const SnapshotSection(this.title, this.cards);
  final String title;
  final List<SnapshotCard> cards;
}

/// "Today's snapshot": count cards that list the same rows when tapped
/// (JobStatsStrip / LeadStatsStrip).
///
/// The app look (design version 1): a small grey heading with a red
/// "Refresh stats" link, then every section's cards in one row of white
/// tiles that scrolls sideways (each section's name small above its tiles),
/// then the explanation and "Clear filters" under them. A card's hint shows
/// when it is pressed long, and under the tiles while it is the tapped one.
/// Tapping the heading folds the tiles away to give the list more room.
class SnapshotPanel extends StatelessWidget {
  const SnapshotPanel({
    super.key,
    required this.title,
    required this.subtitle,
    required this.sections,
    required this.activeKpi,
    required this.onTap,
    required this.onRefresh,
    this.onClear,
    this.updatedAt,
    this.refreshing = false,
    this.loading = false,
    this.collapsed = false,
    this.onToggleCollapsed,
  });

  final String title;
  final String subtitle;
  final List<SnapshotSection> sections;
  final String? activeKpi;
  final ValueChanged<String> onTap;
  final VoidCallback onRefresh;

  /// Shown as "Clear filters" when a card or a filter is on.
  final VoidCallback? onClear;
  final DateTime? updatedAt;
  final bool refreshing;

  /// Nothing to show yet: grey placeholders.
  final bool loading;
  final bool collapsed;
  final VoidCallback? onToggleCollapsed;

  @override
  Widget build(BuildContext context) {
    final updated =
        updatedAt == null
            ? ''
            : ' Updated ${DateFormat('h:mm a').format(updatedAt!)}'
                '${refreshing ? ' · refreshing…' : ''}';
    final active = _cardOf(activeKpi);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: onToggleCollapsed,
          child: SectionLabel(
            title,
            padding: const EdgeInsets.fromLTRB(32, 6, 16, 4),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (!collapsed)
                  _LinkButton(
                    label: refreshing ? 'Refreshing…' : 'Refresh stats',
                    onPressed: refreshing ? null : onRefresh,
                  ),
                if (onToggleCollapsed != null)
                  IconButton(
                    onPressed: onToggleCollapsed,
                    visualDensity: VisualDensity.compact,
                    constraints: const BoxConstraints.tightFor(
                      width: 36,
                      height: 36,
                    ),
                    padding: EdgeInsets.zero,
                    icon: Icon(
                      collapsed
                          ? Icons.expand_more_rounded
                          : Icons.expand_less_rounded,
                      size: 22,
                      color: AppColors.greyText,
                    ),
                  ),
              ],
            ),
          ),
        ),
        if (!collapsed) ...[
          _TileStrip(
            sections: sections,
            activeKpi: activeKpi,
            loading: loading,
            onTap: onTap,
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 10, 24, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (active != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text: 'Listing: ${active.label}',
                            style: const TextStyle(
                              color: AppColors.primary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          if (active.hint.isNotEmpty)
                            TextSpan(text: ' · ${active.hint}'),
                        ],
                      ),
                      style: _noteStyle,
                    ),
                  ),
                Text('$subtitle$updated', style: _noteStyle),
              ],
            ),
          ),
          if (onClear != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 2, 16, 0),
              child: Align(
                alignment: AlignmentDirectional.centerStart,
                child: _LinkButton(
                  label: 'Clear filters',
                  icon: Icons.filter_alt_off_outlined,
                  onPressed: onClear,
                ),
              ),
            ),
        ] else if (activeKpi != null && activeKpi!.isNotEmpty) ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(32, 0, 16, 0),
            child: Wrap(
              spacing: 8,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(
                  'Listing: ${_labelOf(activeKpi!)}',
                  style: _noteStyle.copyWith(
                    color: AppColors.primary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (onClear != null)
                  _LinkButton(
                    label: 'Clear filters',
                    icon: Icons.filter_alt_off_outlined,
                    onPressed: onClear,
                  ),
              ],
            ),
          ),
        ],
        // Room before the list's first card (or its heading).
        const SizedBox(height: 12),
      ],
    );
  }

  static final TextStyle _noteStyle = AdminTypography.caption.copyWith(
    fontSize: 13,
    height: 1.4,
    color: AppColors.greyText,
  );

  SnapshotCard? _cardOf(String? kpi) {
    if (kpi == null || kpi.isEmpty) return null;
    for (final s in sections) {
      for (final c in s.cards) {
        if (c.kpi == kpi) return c;
      }
    }
    return null;
  }

  String _labelOf(String kpi) => _cardOf(kpi)?.label ?? kpi;
}

/// A red text link ("Refresh stats", "Clear filters").
class _LinkButton extends StatelessWidget {
  const _LinkButton({required this.label, this.icon, this.onPressed});
  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final style = TextButton.styleFrom(
      foregroundColor: AppColors.primary,
      disabledForegroundColor: AppColors.greyText,
      minimumSize: const Size(0, 36),
      padding: const EdgeInsets.symmetric(horizontal: 8),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      visualDensity: VisualDensity.compact,
      textStyle: AdminTypography.body.copyWith(
        fontSize: 14,
        fontWeight: FontWeight.w500,
      ),
    );
    return icon == null
        ? TextButton(onPressed: onPressed, style: style, child: Text(label))
        : TextButton.icon(
          onPressed: onPressed,
          style: style,
          icon: Icon(icon, size: 17),
          label: Text(label),
        );
  }
}

/// Every section's tiles in one sideways row, the section's name small
/// above its own tiles. All tiles take the height of the tallest.
class _TileStrip extends StatelessWidget {
  const _TileStrip({
    required this.sections,
    required this.activeKpi,
    required this.loading,
    required this.onTap,
  });

  final List<SnapshotSection> sections;
  final String? activeKpi;
  final bool loading;
  final ValueChanged<String> onTap;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var g = 0; g < sections.length; g++) ...[
              if (g > 0) const SizedBox(width: 16),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(4, 0, 4, 6),
                    child: Text(
                      sections[g].title,
                      maxLines: 1,
                      style: AdminTypography.caption.copyWith(
                        fontSize: 12.5,
                        height: 1.3,
                        fontWeight: FontWeight.w500,
                        color: AppColors.greyText,
                      ),
                    ),
                  ),
                  Expanded(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (var i = 0; i < sections[g].cards.length; i++) ...[
                          if (i > 0) const SizedBox(width: 8),
                          loading
                              ? const _LoadingCard()
                              : _CountCard(
                                card: sections[g].cards[i],
                                active: activeKpi == sections[g].cards[i].kpi,
                                onTap: () => onTap(sections[g].cards[i].kpi),
                              ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

const double _kTileWidth = 104;
const double _kTileMinHeight = 88;
const double _kTileRadius = 14;

/// One white tile: the count large over its name; the tapped one has a red
/// outline and a red name.
class _CountCard extends StatelessWidget {
  const _CountCard({
    required this.card,
    required this.active,
    required this.onTap,
  });

  final SnapshotCard card;
  final bool active;
  final VoidCallback onTap;

  Color get _valueColor => switch (card.tone) {
    SnapshotTone.warn => const Color(0xFFB54708),
    SnapshotTone.info => const Color(0xFF175CD3),
    SnapshotTone.accent => const Color(0xFF5925DC),
    SnapshotTone.revenue => const Color(0xFF027A48),
    SnapshotTone.plain => const Color(0xFF111827),
  };

  @override
  Widget build(BuildContext context) {
    final trend = card.trend;
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(_kTileRadius),
      side:
          active
              ? const BorderSide(color: AppColors.primary, width: 1.5)
              : BorderSide.none,
    );
    Widget tile = Material(
      color: AppColors.surface,
      shape: shape,
      child: InkWell(
        onTap: onTap,
        customBorder: shape,
        child: SizedBox(
          width: _kTileWidth,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: _kTileMinHeight),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 10, 10, 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  // A long amount (revenue) shrinks to fit rather than cut.
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: AlignmentDirectional.centerStart,
                    child: Text(
                      card.value,
                      maxLines: 1,
                      style: AdminTypography.heading.copyWith(
                        fontSize: 22,
                        height: 1.25,
                        fontWeight: FontWeight.w700,
                        color: _valueColor,
                      ),
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    card.label,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: AdminTypography.caption.copyWith(
                      fontSize: 12.5,
                      height: 1.35,
                      fontWeight: active ? FontWeight.w600 : FontWeight.w400,
                      color: active ? AppColors.primary : AppColors.greyText,
                    ),
                  ),
                  if (trend != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        '${trend >= 0 ? '+' : ''}$trend% vs yesterday',
                        maxLines: 2,
                        style: AdminTypography.caption.copyWith(
                          fontSize: 11.5,
                          height: 1.3,
                          fontWeight: FontWeight.w600,
                          color:
                              trend >= 0 ? AppColors.success : AppColors.danger,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    if (card.hint.isNotEmpty) {
      tile = Tooltip(message: card.hint, child: tile);
    }
    return Semantics(selected: active, child: tile);
  }
}

class _LoadingCard extends StatelessWidget {
  const _LoadingCard();

  @override
  Widget build(BuildContext context) {
    Widget bar(double width, double height) => Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: AppColors.softFill,
        borderRadius: BorderRadius.circular(4),
      ),
    );
    return Container(
      width: _kTileWidth,
      height: _kTileMinHeight,
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(_kTileRadius),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          bar(28, 20),
          const SizedBox(height: 10),
          bar(64, 10),
          const SizedBox(height: 6),
          bar(44, 10),
        ],
      ),
    );
  }
}

/// `1,234`.
String formatCount(int n) => NumberFormat('#,##0').format(n);
