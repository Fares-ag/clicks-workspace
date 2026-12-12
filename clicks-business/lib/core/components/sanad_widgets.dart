import 'package:flutter/material.dart';

import '../motion/app_motion.dart';
import '../motion/press_scale.dart';
import '../theme/app_colors.dart';

/// The shared pieces of the Sanad look, shaped like the technician app's
/// (SanadCard, SanadPill, round header buttons, the dark red bottom bar) so
/// the business app reads as the same family.

/// Light grey card with a hairline edge and 16 px corners. Give [onTap] to
/// make the whole card a button.
class SanadCard extends StatelessWidget {
  const SanadCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.onTap,
    this.color = AppColors.card,
    this.borderColor = AppColors.border,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color color;
  final Color borderColor;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(AppShape.card);
    final body = Padding(padding: padding, child: child);
    return Material(
      color: color,
      shape: RoundedRectangleBorder(
        borderRadius: radius,
        side: BorderSide(color: borderColor),
      ),
      clipBehavior: Clip.antiAlias,
      child: onTap == null ? body : InkWell(onTap: onTap, child: body),
    );
  }
}

/// The colour family of a pill.
enum SanadTone { neutral, green, amber, blue, danger, brand }

/// A short word on a light fill of its own colour (the technician app's
/// SanadPill): 8 px corners, no edge.
class SanadPill extends StatelessWidget {
  const SanadPill({
    super.key,
    required this.label,
    this.tone = SanadTone.neutral,
    this.compact = false,
  });

  final String label;
  final SanadTone tone;

  /// Smaller, for a pill that sits beside a number.
  final bool compact;

  static (Color, Color) colorsFor(SanadTone tone) {
    switch (tone) {
      case SanadTone.green:
        return (AppColors.success, AppColors.successBg);
      case SanadTone.amber:
        return (AppColors.warning, AppColors.warningBg);
      case SanadTone.blue:
        return (AppColors.info, AppColors.infoBg);
      case SanadTone.danger:
        return (AppColors.danger, AppColors.dangerBg);
      case SanadTone.brand:
        return (AppColors.primary, AppColors.wash);
      case SanadTone.neutral:
        return (AppColors.muted, const Color(0xFFF2F4F7));
    }
  }

  @override
  Widget build(BuildContext context) {
    final (fg, bg) = colorsFor(tone);
    return Container(
      height: compact ? 22 : 26,
      padding: EdgeInsets.symmetric(horizontal: compact ? 6 : 10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(AppShape.pill),
      ),
      // As wide as its word, even where the parent offers a whole line.
      // Where the space is narrower than the words (small phones, big text),
      // the words shrink to fit rather than being cut off.
      child: Center(
        widthFactor: 1,
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(
            label,
            maxLines: 1,
            softWrap: false,
            style: TextStyle(
              fontFamily: AppFonts.family,
              fontSize: compact ? 10.5 : 12,
              fontWeight: FontWeight.w600,
              height: 1.2,
              color: fg,
            ),
          ),
        ),
      ),
    );
  }
}

/// A job's status as a pill: Pending in amber, the steps on the way in blue,
/// Completed in green, Cancelled in red.
class StatusPill extends StatelessWidget {
  const StatusPill({super.key, required this.label, required this.status});

  final String label;
  final String status;

  static SanadTone toneFor(String status) {
    switch (status) {
      case 'completed':
      case 'paid':
        return SanadTone.green;
      case 'cancelled':
        return SanadTone.danger;
      case 'pending':
      case 'on_hold':
      case 'unpaid':
        return SanadTone.amber;
      case 'assigned':
      case 'accepted':
      case 'confirmed':
      case 'en_route':
      case 'arrived':
      case 'in_progress':
        return SanadTone.blue;
      default:
        return SanadTone.neutral;
    }
  }

  @override
  Widget build(BuildContext context) =>
      SanadPill(label: label, tone: toneFor(status));
}

/// Round header button, 48 px: white with a hairline edge, or [glass] on the
/// red header (see-through white).
class RoundIconButton extends StatelessWidget {
  const RoundIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    this.onTap,
    this.glass = false,
    this.size = AppShape.roundButton,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;
  final bool glass;
  final double size;

  @override
  Widget build(BuildContext context) {
    final fill = glass ? Colors.white.withValues(alpha: 0.16) : Colors.white;
    final edge = glass ? Colors.white.withValues(alpha: 0.32) : AppColors.border;
    final ink = glass ? Colors.white : AppColors.textPrimary;
    return Tooltip(
      message: tooltip,
      child: Semantics(
        button: true,
        label: tooltip,
        excludeSemantics: true,
        child: PressScale(
          enabled: onTap != null,
          child: Material(
            color: Colors.transparent,
            shape: const CircleBorder(),
            child: InkWell(
              onTap: onTap,
              customBorder: const CircleBorder(),
              child: Ink(
                width: size,
                height: size,
                decoration: BoxDecoration(
                  color: fill,
                  shape: BoxShape.circle,
                  border: Border.all(color: edge),
                ),
                child: Icon(icon, size: 22, color: ink),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The top of a page opened over Home: round back button, a bold title and
/// any round buttons on the right.
class PageHeader extends StatelessWidget {
  const PageHeader({super.key, required this.title, this.actions = const []});

  final String title;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final canPop = Navigator.of(context).canPop();
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
      child: Row(
        children: [
          if (canPop) ...[
            RoundIconButton(
              icon: Icons.arrow_back_rounded,
              tooltip: 'Back',
              onTap: () => Navigator.of(context).maybePop(),
            ),
            const SizedBox(width: 14),
          ],
          Expanded(
            child: Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontFamily: AppFonts.family,
                fontSize: 22,
                fontWeight: FontWeight.w700,
                color: AppColors.textPrimary,
              ),
            ),
          ),
          for (final a in actions) ...[const SizedBox(width: 10), a],
        ],
      ),
    );
  }
}

/// A card or section heading: red icon, then grey words ("Client Details:").
class SectionLabel extends StatelessWidget {
  const SectionLabel({super.key, required this.icon, required this.text});

  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(icon, size: 20, color: AppColors.primary),
        const SizedBox(width: 10),
        Flexible(
          child: Text(
            text,
            style: const TextStyle(
              fontFamily: AppFonts.family,
              fontSize: 14,
              fontWeight: FontWeight.w600,
              color: AppColors.muted,
            ),
          ),
        ),
      ],
    );
  }
}

class SanadNavItem {
  const SanadNavItem({
    required this.icon,
    required this.selectedIcon,
    required this.label,
  });

  final IconData icon;
  final IconData selectedIcon;
  final String label;
}

/// The technician app's bottom bar: dark red, the open tab on a Sanad red
/// block, the others white.
class SanadBottomBar extends StatelessWidget {
  const SanadBottomBar({
    super.key,
    required this.items,
    required this.selectedIndex,
    required this.onSelected,
  });

  final List<SanadNavItem> items;
  final int selectedIndex;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: AppColors.redDeep,
        border: Border(top: BorderSide(color: Color(0x28EFEFEF))),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
          child: Row(
            children: [
              for (var i = 0; i < items.length; i++) ...[
                if (i > 0) const SizedBox(width: 6),
                Expanded(child: _item(i)),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _item(int i) {
    final item = items[i];
    final selected = i == selectedIndex;
    final color = selected ? Colors.white : Colors.white.withValues(alpha: 0.82);
    final radius = BorderRadius.circular(10);
    return Semantics(
      button: true,
      selected: selected,
      label: item.label,
      excludeSemantics: true,
      child: PressScale(
        child: AnimatedContainer(
          duration: AppMotion.of(AppMotion.tab),
          curve: AppMotion.enter,
          decoration: BoxDecoration(
            color: selected ? AppColors.primary : Colors.transparent,
            borderRadius: radius,
          ),
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              onTap: () => onSelected(i),
              borderRadius: radius,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 9),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      selected ? item.selectedIcon : item.icon,
                      size: 22,
                      color: color,
                    ),
                    const SizedBox(height: 3),
                    Text(
                      item.label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontFamily: AppFonts.family,
                        fontSize: 13,
                        fontWeight:
                            selected ? FontWeight.w700 : FontWeight.w500,
                        color: color,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
