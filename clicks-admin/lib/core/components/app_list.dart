import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../theme/admin_typography.dart';
import '../theme/app_colors.dart';
import '../theme/app_spacing.dart';

/// Parts of the app look (design version 1, chosen 5 Dec 2026): grouped
/// white lists on the grey page, as phone settings screens are drawn.
///
///   SectionLabel('Jobs')
///   ListGroup(children: [ListRow(...), ListRow(...)])

/// The small grey heading above a group ("JOBS", "TEAM").
class SectionLabel extends StatelessWidget {
  const SectionLabel(
    this.text, {
    super.key,
    this.trailing,
    this.padding = const EdgeInsets.fromLTRB(32, 20, 24, 8),
  });

  final String text;

  /// A small link at the right ("Refresh stats", "View all").
  final Widget? trailing;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: padding,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Text(
              text.toUpperCase(),
              style: AdminTypography.caption.copyWith(
                fontSize: 13,
                height: 1.2,
                fontWeight: FontWeight.w500,
                letterSpacing: 0.5,
                color: AppColors.greyText,
              ),
            ),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

/// A white rounded card holding rows, with a thin line between them.
class ListGroup extends StatelessWidget {
  const ListGroup({
    super.key,
    required this.children,
    this.margin = const EdgeInsets.symmetric(horizontal: 16),
    this.lineIndent = 59,
  });

  final List<Widget> children;
  final EdgeInsetsGeometry margin;

  /// Where the line between rows starts: under the words, past the icon.
  /// 16 for rows without an icon.
  final double lineIndent;

  @override
  Widget build(BuildContext context) {
    final rows = <Widget>[];
    for (var i = 0; i < children.length; i++) {
      if (i > 0) {
        rows.add(
          Padding(
            padding: EdgeInsets.only(left: lineIndent),
            child: const Divider(
              height: 1,
              thickness: 1,
              color: AppColors.rowLine,
            ),
          ),
        );
      }
      rows.add(children[i]);
    }
    return Padding(
      padding: margin,
      child: Material(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(AppRadii.card),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: rows,
        ),
      ),
    );
  }
}

/// One row of a [ListGroup]: icon, name (and a second line), a value, an
/// arrow when it opens something.
class ListRow extends StatelessWidget {
  const ListRow({
    super.key,
    required this.title,
    this.subtitle,
    this.subtitleColor,
    this.leading,
    this.value,
    this.trailing,
    this.badge = 0,
    this.onTap,
    this.chevron,
    this.danger = false,
  });

  final String title;
  final String? subtitle;
  final Color? subtitleColor;

  /// Usually an [IconSquare] or an avatar.
  final Widget? leading;

  /// Grey words at the right ("27", "Online").
  final String? value;
  final Widget? trailing;

  /// A red count at the right (waiting bookings, new leads).
  final int badge;
  final VoidCallback? onTap;

  /// Defaults to an arrow when the row opens something.
  final bool? chevron;

  /// Red words (Logout, Cancel job).
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final showChevron = chevron ?? onTap != null;
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 8, 12, 8),
          child: Row(
            children: [
              if (leading != null) ...[leading!, const SizedBox(width: 13)],
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: AdminTypography.body.copyWith(
                        fontSize: 16,
                        height: 1.3,
                        color:
                            danger ? AppColors.primary : AppColors.textPrimary,
                        fontWeight: danger ? FontWeight.w600 : null,
                      ),
                    ),
                    if (subtitle != null && subtitle!.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 1),
                        child: Text(
                          subtitle!,
                          style: AdminTypography.caption.copyWith(
                            fontSize: 13,
                            height: 1.3,
                            color: subtitleColor ?? AppColors.greyText,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              if (value != null) ...[
                const SizedBox(width: 8),
                Text(
                  value!,
                  style: AdminTypography.body.copyWith(
                    fontSize: 16,
                    color: AppColors.greyText,
                  ),
                ),
              ],
              if (badge > 0) ...[const SizedBox(width: 8), CountBadge(badge)],
              if (trailing != null) ...[const SizedBox(width: 8), trailing!],
              if (showChevron) ...[
                const SizedBox(width: 6),
                const Icon(
                  Icons.chevron_right_rounded,
                  size: 22,
                  color: AppColors.chevron,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// A label on the left, its value on the right (details of a job).
class KeyValueRow extends StatelessWidget {
  const KeyValueRow({
    super.key,
    required this.label,
    required this.value,
    this.valueColor,
    this.onTap,
  });

  final String label;
  final String value;
  final Color? valueColor;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 104,
              child: Text(
                label,
                style: AdminTypography.body.copyWith(
                  fontSize: 15,
                  height: 1.35,
                  color: AppColors.greyText,
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                value,
                textAlign: TextAlign.right,
                style: AdminTypography.body.copyWith(
                  fontSize: 15,
                  height: 1.35,
                  color:
                      valueColor ??
                      (onTap != null
                          ? AppColors.primary
                          : AppColors.textPrimary),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The grey rounded square behind a row's icon. Give an [icon] or the path
/// of one of the menu's line icons ([svg]).
class IconSquare extends StatelessWidget {
  const IconSquare({super.key, this.icon, this.svg, this.color})
    : assert(icon != null || svg != null);

  final IconData? icon;
  final String? svg;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = color ?? const Color(0xFF374151);
    return Container(
      width: 32,
      height: 32,
      decoration: BoxDecoration(
        color: AppColors.softFill,
        borderRadius: BorderRadius.circular(9),
      ),
      alignment: Alignment.center,
      child:
          svg != null
              ? SvgPicture.asset(
                svg!,
                width: 19,
                height: 19,
                colorFilter: ColorFilter.mode(c, BlendMode.srcIn),
              )
              : Icon(icon, size: 19, color: c),
    );
  }
}

/// Red count in a small round pill.
class CountBadge extends StatelessWidget {
  const CountBadge(this.count, {super.key, this.ring = false});

  final int count;

  /// A white ring, for a badge sitting on an icon.
  final bool ring;

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(minWidth: 20),
      height: 20,
      padding: const EdgeInsets.symmetric(horizontal: 6),
      decoration: BoxDecoration(
        color: AppColors.primary,
        borderRadius: BorderRadius.circular(999),
        border: ring ? Border.all(color: Colors.white, width: 2) : null,
      ),
      alignment: Alignment.center,
      child: Text(
        count > 99 ? '99+' : '$count',
        style: AdminTypography.caption.copyWith(
          color: Colors.white,
          fontWeight: FontWeight.w700,
          fontSize: 11,
          height: 1,
        ),
      ),
    );
  }
}

/// A round soft grey button with a red icon (Call, Map on a card).
class RoundIconButton extends StatelessWidget {
  const RoundIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.size = 44,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: Material(
        color: AppColors.softFill,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onPressed,
          child: SizedBox(
            width: size,
            height: size,
            child: Icon(
              icon,
              size: size * 0.48,
              color: onPressed == null ? AppColors.chevron : AppColors.primary,
            ),
          ),
        ),
      ),
    );
  }
}

/// A white tile with a red icon over a short name (Call client, WhatsApp,
/// Map, Call technician on a job). Put several in a row with [QuickActions].
class QuickAction {
  const QuickAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
}

class QuickActions extends StatelessWidget {
  const QuickActions({
    super.key,
    required this.actions,
    this.padding = const EdgeInsets.symmetric(horizontal: 16),
  });

  final List<QuickAction> actions;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    // One height for all tiles, even when a label takes two lines
    // ("Call technician"); icons line up along the top.
    return Padding(
      padding: padding,
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var i = 0; i < actions.length; i++) ...[
              if (i > 0) const SizedBox(width: 8),
              Expanded(child: _QuickTile(actions[i])),
            ],
          ],
        ),
      ),
    );
  }
}

class _QuickTile extends StatelessWidget {
  const _QuickTile(this.a);
  final QuickAction a;

  @override
  Widget build(BuildContext context) {
    final on = a.onTap != null;
    final c = on ? AppColors.primary : AppColors.chevron;
    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: a.onTap,
        borderRadius: BorderRadius.circular(14),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 72),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(4, 14, 4, 10),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.start,
              children: [
                Icon(a.icon, size: 22, color: c),
                const SizedBox(height: 5),
                Text(
                  a.label,
                  textAlign: TextAlign.center,
                  maxLines: 2,
                  style: AdminTypography.caption.copyWith(
                    fontSize: 12.5,
                    height: 1.15,
                    fontWeight: FontWeight.w600,
                    color: c,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Two or three choices in one grey bar, the chosen one raised in white
/// (Pending / In call).
class SegmentedTabs<T> extends StatelessWidget {
  const SegmentedTabs({
    super.key,
    required this.options,
    required this.value,
    required this.onChanged,
  });

  /// Value → words shown.
  final Map<T, String> options;
  final T value;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 40,
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: AppColors.searchFill,
        borderRadius: BorderRadius.circular(11),
      ),
      child: Row(
        children: [
          for (final e in options.entries)
            Expanded(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => onChanged(e.key),
                child: Semantics(
                  button: true,
                  selected: e.key == value,
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    curve: Curves.easeOut,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color:
                          e.key == value
                              ? AppColors.surface
                              : Colors.transparent,
                      borderRadius: BorderRadius.circular(8),
                      boxShadow:
                          e.key == value
                              ? const [
                                BoxShadow(
                                  color: Color(0x1F101828),
                                  blurRadius: 3,
                                  offset: Offset(0, 1),
                                ),
                              ]
                              : null,
                    ),
                    child: Text(
                      e.value,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AdminTypography.body.copyWith(
                        fontSize: 14.5,
                        fontWeight: FontWeight.w600,
                        color:
                            e.key == value
                                ? AppColors.textPrimary
                                : const Color(0xFF374151),
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Initials in a circle (a client, a technician), with an optional green
/// dot for "online".
class InitialsCircle extends StatelessWidget {
  const InitialsCircle({
    super.key,
    required this.name,
    this.size = 40,
    this.online = false,
    this.background = AppColors.softFill,
    this.foreground = const Color(0xFF374151),
  });

  final String name;
  final double size;
  final bool online;
  final Color background;
  final Color foreground;

  static String initials(String name) {
    final parts =
        name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    if (parts.length == 1) return parts.first.characters.first.toUpperCase();
    return (parts.first.characters.first + parts.last.characters.first)
        .toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Container(
            width: size,
            height: size,
            decoration: BoxDecoration(
              color: background,
              shape: BoxShape.circle,
            ),
            alignment: Alignment.center,
            child: Text(
              initials(name),
              style: AdminTypography.body.copyWith(
                fontSize: size * 0.36,
                height: 1,
                fontWeight: FontWeight.w600,
                color: foreground,
              ),
            ),
          ),
          if (online)
            Positioned(
              right: 0,
              bottom: 0,
              child: Container(
                width: size * 0.28,
                height: size * 0.28,
                decoration: BoxDecoration(
                  color: const Color(0xFF16A34A),
                  shape: BoxShape.circle,
                  border: Border.all(color: Colors.white, width: 2),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
