import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../l10n/tr.dart';
import 'sanad_tokens.dart';

/// The small shared pieces every version 2 screen is built from. A screen
/// that needs a card, a status pill or a back button takes it from here, so
/// they look the same everywhere.

/// A light grey card with a hairline border.
class SanadCard extends StatelessWidget {
  const SanadCard({
    super.key,
    required this.child,
    this.padding,
    this.color,
    this.borderColor,
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry? padding;
  final Color? color;
  final Color? borderColor;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(SanadRadius.card.r);
    final box = Container(
      width: double.infinity,
      padding: padding ?? EdgeInsets.all(14.w),
      decoration: BoxDecoration(
        color: color ?? SanadColors.card,
        borderRadius: radius,
        border: Border.all(color: borderColor ?? SanadColors.line),
      ),
      child: child,
    );
    if (onTap == null) return box;
    return Material(
      color: Colors.transparent,
      child: InkWell(borderRadius: radius, onTap: onTap, child: box),
    );
  }
}

enum SanadTone { neutral, green, amber, blue, danger, brand }

/// A short status word on a light fill: "Completed", "Pending", "Online".
class SanadPill extends StatelessWidget {
  const SanadPill(this.label, {super.key, this.tone = SanadTone.neutral});

  final String label;
  final SanadTone tone;

  static (Color, Color) colors(SanadTone tone) => switch (tone) {
        SanadTone.green => (SanadColors.greenBg, SanadColors.green),
        SanadTone.amber => (SanadColors.amberBg, SanadColors.amber),
        SanadTone.blue => (SanadColors.blueBg, SanadColors.blue),
        SanadTone.danger => (SanadColors.dangerBg, SanadColors.danger),
        SanadTone.brand => (SanadColors.redWash, SanadColors.red),
        SanadTone.neutral => (SanadColors.line, SanadColors.muted),
      };

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = colors(tone);
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 10.w, vertical: 3.h),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(SanadRadius.pill.r),
        border: tone == SanadTone.brand
            ? Border.all(color: SanadColors.redLine)
            : null,
      ),
      child: Text(
        label,
        maxLines: 1,
        style: TextStyle(
          fontFamily: 'Poppins',
          fontSize: 12.sp,
          fontWeight: FontWeight.w700,
          color: fg,
          height: 1.4,
        ),
      ),
    );
  }
}

/// A round 40 px button holding one icon: back, bell, calendar.
class SanadIconButton extends StatelessWidget {
  const SanadIconButton({
    super.key,
    required this.icon,
    required this.onPressed,
    this.tooltip,
    this.onPhoto = false,
    this.badge = false,
  });

  final IconData icon;
  final VoidCallback? onPressed;
  final String? tooltip;

  /// White button with a soft shadow, for use over a photo or a map.
  final bool onPhoto;

  /// A small red dot at the top right, top left in Arabic (unread
  /// notifications).
  final bool badge;

  @override
  Widget build(BuildContext context) {
    final size = SanadSizes.iconButton.r;
    Widget button = Material(
      color: Colors.white,
      shape: CircleBorder(
        side: onPhoto
            ? BorderSide.none
            : const BorderSide(color: SanadColors.line),
      ),
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: onPressed,
        child: SizedBox(
          width: size,
          height: size,
          child: Icon(icon, size: 20.r, color: SanadColors.ink),
        ),
      ),
    );
    if (onPhoto) {
      // A soft shadow lifts it off a photo or map; Material elevation drew a
      // hard dark ring instead.
      button = DecoratedBox(
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          boxShadow: [
            BoxShadow(
              color: Color(0x24000000),
              offset: Offset(0, 2),
              blurRadius: 8,
            ),
          ],
        ),
        child: button,
      );
    }
    if (badge) {
      button = Stack(
        clipBehavior: Clip.none,
        children: [
          button,
          PositionedDirectional(
            top: 2.r,
            end: 2.r,
            child: Container(
              width: 9.r,
              height: 9.r,
              decoration: BoxDecoration(
                color: SanadColors.red,
                shape: BoxShape.circle,
                border: Border.all(color: Colors.white, width: 1.5),
              ),
            ),
          ),
        ],
      );
    }
    if (tooltip == null) return button;
    return Tooltip(message: tooltip!, child: button);
  }
}

/// The round back button at the top left of a page (top right in Arabic,
/// where the arrow turns round by itself).
class SanadBackButton extends StatelessWidget {
  const SanadBackButton({super.key, this.onPressed, this.onPhoto = false});

  final VoidCallback? onPressed;
  final bool onPhoto;

  @override
  Widget build(BuildContext context) {
    return SanadIconButton(
      icon: Icons.arrow_back_rounded,
      tooltip: t('Back'),
      onPhoto: onPhoto,
      onPressed: onPressed ?? () => Navigator.of(context).maybePop(),
    );
  }
}

/// Page top bar: round back button and a bold title, white, no line under.
class SanadAppBar extends StatelessWidget implements PreferredSizeWidget {
  const SanadAppBar({
    super.key,
    required this.title,
    this.onBack,
    this.showBack = true,
    this.actions = const [],
  });

  final String title;
  final VoidCallback? onBack;
  final bool showBack;
  final List<Widget> actions;

  @override
  Size get preferredSize => Size.fromHeight(60.h);

  @override
  Widget build(BuildContext context) {
    return AppBar(
      automaticallyImplyLeading: false,
      titleSpacing: 0,
      toolbarHeight: 60.h,
      title: Padding(
        padding: EdgeInsets.symmetric(horizontal: 12.w),
        child: Row(
          children: [
            if (showBack) ...[
              SanadBackButton(onPressed: onBack),
              SizedBox(width: 10.w),
            ],
            Expanded(
              child: Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontFamily: 'Poppins',
                  fontSize: 17.sp,
                  fontWeight: FontWeight.w700,
                  color: SanadColors.ink,
                ),
              ),
            ),
            ...actions,
          ],
        ),
      ),
    );
  }
}

/// The grey bar at the top of a bottom sheet.
class SanadSheetHandle extends StatelessWidget {
  const SanadSheetHandle({super.key});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Container(
        width: 40.w,
        height: 4.h,
        margin: EdgeInsets.only(top: 10.h, bottom: 8.h),
        decoration: BoxDecoration(
          color: SanadColors.fieldLine,
          borderRadius: BorderRadius.circular(99),
        ),
      ),
    );
  }
}

/// Small grey heading over a group: "Vehicle Information", "Price".
class SanadLabel extends StatelessWidget {
  const SanadLabel(this.text, {super.key, this.color});

  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      style: TextStyle(
        fontFamily: 'Poppins',
        fontSize: 12.sp,
        fontWeight: FontWeight.w600,
        color: color ?? SanadColors.muted,
      ),
    );
  }
}

/// Text the app did not write (a notification, a note from dispatch): how
/// to lay it out so it reads in its own language while lining up with the
/// rest of the screen. An English sentence inside the Arabic app keeps its
/// full stop at its end, and still sits on the screen's starting side.
///
///     final layout = contentLayout(body);
///     Text(body, textDirection: layout.direction, textAlign: layout.align)
({TextDirection direction, TextAlign align}) contentLayout(String text) {
  final arabic = contentIsArabic(text);
  return (
    direction: arabic ? TextDirection.rtl : TextDirection.ltr,
    align: arabic == appIsArabic ? TextAlign.start : TextAlign.end,
  );
}

/// One "Label ........ value" line, with a hairline under it.

class SanadKeyValue extends StatelessWidget {
  const SanadKeyValue(
    this.label,
    this.value, {
    super.key,
    this.last = false,
    this.valueWidget,
  });

  final String label;
  final String value;
  final bool last;
  final Widget? valueWidget;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.symmetric(vertical: 9.h),
      decoration: BoxDecoration(
        border: last
            ? null
            : const Border(bottom: BorderSide(color: SanadColors.line)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              fontFamily: 'Poppins',
              fontSize: 14.sp,
              color: SanadColors.muted,
            ),
          ),
          SizedBox(width: 12.w),
          Expanded(
            child: Align(
              alignment: AlignmentDirectional.centerEnd,
              child: valueWidget ??
                  Text(
                    value,
                    textAlign: TextAlign.end,
                    style: TextStyle(
                      fontFamily: 'Poppins',
                      fontSize: 14.sp,
                      fontWeight: FontWeight.w600,
                      color: SanadColors.ink,
                    ),
                  ),
            ),
          ),
        ],
      ),
    );
  }
}
