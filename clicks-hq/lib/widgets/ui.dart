import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/format.dart';
import '../core/live.dart';
import '../core/theme.dart';
import 'flag.dart';

export 'flag.dart';

/// True inside the red header: buttons, switches and the big figure there
/// draw themselves in white.
class OnRed extends InheritedWidget {
  const OnRed({super.key, required super.child, this.on = true});
  final bool on;

  static bool of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<OnRed>()?.on ?? false;

  @override
  bool updateShouldNotify(OnRed old) => old.on != on;
}

/// Marks a page child that belongs in the red header (a month switch, round
/// quick actions). [HqPage] lifts it there when it leads the page.
class InHeader extends StatelessWidget {
  const InHeader(this.child, {super.key});
  final Widget child;
  @override
  Widget build(BuildContext context) => child;
}

/// A page child that runs to the screen's edges (a carousel).
class Bleed extends StatelessWidget {
  const Bleed(this.child, {super.key});
  final Widget child;
  @override
  Widget build(BuildContext context) => child;
}

/// A screen: the red header (kicker, title, round buttons, and the switch and
/// big figure that lead the page), then the page on a white sheet that slides
/// over it. A slim red bar with the title appears once the header scrolls away.
///
/// Leading [children] that are a [Pills] (the first one), a [HeroTile] or an
/// [InHeader] go into the header; [Freshness] among them stays on the sheet.
class HqPage extends StatefulWidget {
  const HqPage({
    super.key,
    required this.title,
    this.kicker,
    this.actions = const [],
    this.children = const [],
    this.onRefresh,
    this.titleLead,
    this.titleTrail,
    this.trailing,
    this.bottom,
    this.gap = 12,
  });

  final String title;
  final String? kicker;
  final List<Widget> actions;
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final Widget? titleLead;
  final Widget? titleTrail;
  final Widget? trailing;
  final Widget? bottom;
  final double gap;

  @override
  State<HqPage> createState() => _HqPageState();
}

class _HqPageState extends State<HqPage> {
  final _compact = ValueNotifier<bool>(false);

  bool _scrolled(ScrollNotification n) {
    if (n.depth == 0 && n.metrics.axis == Axis.vertical) {
      final c = n.metrics.pixels > 84;
      if (c != _compact.value) _compact.value = c;
    }
    return false;
  }

  @override
  void dispose() {
    _compact.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final w = widget;
    final canPop = Navigator.of(context).canPop();
    final pad = MediaQuery.paddingOf(context);
    final lifted = <Widget>[];
    final body = <Widget>[];
    var lifting = true, pills = 0;
    for (final c in w.children) {
      if (lifting) {
        if (c is HeroTile || c is InHeader || (c is Pills && pills == 0)) {
          if (c is Pills) pills++;
          lifted.add(c);
          continue;
        }
        if (c is Freshness) {
          body.add(c);
          continue;
        }
        lifting = false;
      }
      body.add(c);
    }
    final back = canPop ? IconBox(icon: Icons.arrow_back_rounded, label: 'Back', onTap: () => Navigator.of(context).maybePop()) : null;

    final header = OnRed(
      child: Container(
        decoration: const BoxDecoration(gradient: Hq.headerGradient),
        clipBehavior: Clip.hardEdge,
        child: Stack(
          children: [
            Positioned(right: -34, top: -26, child: Opacity(opacity: 0.07, child: Image.asset('assets/images/qtree-white.png', height: 250))),
            Positioned(left: -110, bottom: -40, child: _Circle(220, Colors.black.withValues(alpha: 0.06))),
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: EdgeInsets.fromLTRB(back == null ? 20 : 16, pad.top + 10, 20, 0),
                  child: Row(
                    children: [
                      if (back != null) ...[back, const SizedBox(width: 12)],
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (w.kicker != null && w.kicker!.isNotEmpty)
                              Text(
                                w.kicker!,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w500,
                                  height: 1.35,
                                  color: Colors.white.withValues(alpha: 0.8),
                                ),
                              ),
                            Row(
                              children: [
                                if (w.titleLead != null) ...[w.titleLead!, const SizedBox(width: 10)],
                                Flexible(
                                  child: Text(
                                    w.title,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: canPop ? 23 : 27,
                                      fontWeight: FontWeight.w600,
                                      height: 1.25,
                                      letterSpacing: -0.3,
                                      color: Colors.white,
                                    ),
                                  ),
                                ),
                                if (w.titleTrail != null) ...[const SizedBox(width: 10), w.titleTrail!],
                              ],
                            ),
                          ],
                        ),
                      ),
                      ?w.trailing,
                      for (final a in w.actions) ...[const SizedBox(width: 10), a],
                    ],
                  ),
                ),
                for (final part in lifted) Padding(padding: const EdgeInsets.fromLTRB(20, 18, 20, 0), child: part),
                const SizedBox(height: 26),
                const _SheetTop(),
              ],
            ),
          ],
        ),
      ),
    );

    Widget scroll = NotificationListener<ScrollNotification>(
      onNotification: _scrolled,
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(parent: ClampingScrollPhysics()),
        slivers: [
          SliverToBoxAdapter(child: header),
          DecoratedSliver(
            decoration: const BoxDecoration(color: Colors.white),
            sliver: SliverPadding(
              padding: EdgeInsets.only(bottom: pad.bottom + (w.bottom == null ? 28 : 110)),
              sliver: SliverList.separated(
                itemCount: body.length,
                separatorBuilder: (_, _) => SizedBox(height: w.gap),
                itemBuilder: (_, i) => body[i] is Bleed ? body[i] : Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: body[i]),
              ),
            ),
          ),
        ],
      ),
    );
    if (w.onRefresh != null) {
      scroll = RefreshIndicator(color: Hq.red, edgeOffset: pad.top, onRefresh: w.onRefresh!, child: scroll);
    }

    // Built only while shown, so the title is on screen once.
    final bar = ValueListenableBuilder<bool>(
      valueListenable: _compact,
      builder: (_, on, _) => AnimatedSwitcher(
        duration: const Duration(milliseconds: 180),
        child: !on
            ? const SizedBox.shrink()
            : OnRed(
                child: Container(
                  height: pad.top + 60,
                  padding: EdgeInsets.fromLTRB(back == null ? 20 : 12, pad.top, 12, 0),
                  decoration: const BoxDecoration(
                    gradient: Hq.headerGradient,
                    boxShadow: [BoxShadow(color: Color(0x33052B3E), blurRadius: 16, offset: Offset(0, 4))],
                  ),
                  child: Row(
                    children: [
                      if (back != null) ...[
                        IconBox(icon: Icons.arrow_back_rounded, label: 'Back', size: 40, onTap: () => Navigator.of(context).maybePop()),
                        const SizedBox(width: 10),
                      ],
                      Expanded(
                        child: Text(
                          w.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 17.5, fontWeight: FontWeight.w600, color: Colors.white),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
      ),
    );

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: Scaffold(
        backgroundColor: Colors.white,
        body: Stack(
          children: [
            Positioned.fill(child: scroll),
            Positioned(left: 0, right: 0, top: 0, child: bar),
          ],
        ),
        bottomSheet: w.bottom,
      ),
    );
  }
}

class _Circle extends StatelessWidget {
  const _Circle(this.size, this.color);
  final double size;
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(shape: BoxShape.circle, color: color),
  );
}

/// The rounded top of the white sheet, drawn over the bottom of the header.
class _SheetTop extends StatelessWidget {
  const _SheetTop();
  @override
  Widget build(BuildContext context) => Container(
    height: 24,
    decoration: const BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.vertical(top: Radius.circular(30)),
      boxShadow: [BoxShadow(color: Color(0x1A3C0A0A), blurRadius: 22, offset: Offset(0, -6))],
    ),
  );
}

/// Pull-to-refresh for a [Live] answer.
Future<void> Function() refreshOf(LiveState s) =>
    () => s.reload();

/// A round icon button (44 x 44): white on the red header, grey on the sheet.
class IconBox extends StatelessWidget {
  const IconBox({super.key, required this.icon, required this.label, this.onTap, this.dot = false, this.size = 44});
  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final bool dot;
  final double size;

  @override
  Widget build(BuildContext context) {
    final red = OnRed.of(context);
    final fg = red ? Colors.white : Hq.ink;
    return Semantics(
      button: true,
      label: label,
      child: Material(
        color: red ? Colors.white.withValues(alpha: 0.15) : Hq.surf,
        shape: const CircleBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(
            width: size,
            height: size,
            child: Stack(
              alignment: Alignment.center,
              children: [
                Icon(icon, size: size * 0.52, color: onTap == null ? fg.withValues(alpha: 0.35) : fg),
                if (dot)
                  Positioned(
                    top: size * 0.22,
                    right: size * 0.24,
                    child: Container(
                      width: 9,
                      height: 9,
                      decoration: BoxDecoration(
                        color: red ? const Color(0xFFFFC247) : Hq.bad,
                        shape: BoxShape.circle,
                        border: Border.all(color: red ? const Color(0xFF9C2121) : Colors.white, width: 2),
                      ),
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

/// The soft tint behind a round icon of [c].
Color tintFor(Color c) {
  if (c == Hq.red) return Hq.redTint;
  if (c == Hq.info) return Hq.infoTint;
  if (c == Hq.good || c == Hq.goodInk) return Hq.goodTint;
  if (c == Hq.warn || c == Hq.warnInk) return Hq.amberTint;
  if (c == Hq.bad) return Hq.badTint;
  return Hq.greyTint;
}

/// A round icon on its soft tint ([solid]: white on the colour).
class IconDot extends StatelessWidget {
  const IconDot(this.icon, {super.key, this.color = Hq.body, this.size = 40, this.solid = false, this.background});
  final IconData icon;
  final Color color;
  final double size;
  final bool solid;
  final Color? background;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(color: background ?? (solid ? color : tintFor(color)), shape: BoxShape.circle),
    child: Icon(icon, size: size * 0.52, color: solid ? Colors.white : color),
  );
}

/// The grey rounded tile every figure sits in. [raised]: white with a
/// shadow, for the one thing on the sheet that must stand out.
class Box extends StatelessWidget {
  const Box({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(16), this.color, this.border, this.raised = false});
  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsets padding;
  final Color? color;

  /// Kept for older callers: the look has no borders, the tint says it.
  final Color? border;
  final bool raised;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: raised ? Colors.white : (color ?? Hq.surf),
        borderRadius: BorderRadius.circular(Hq.radius),
        boxShadow: raised ? Hq.liftShadow : null,
      ),
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          borderRadius: BorderRadius.circular(Hq.radius),
          onTap: onTap == null
              ? null
              : () {
                  HapticFeedback.selectionClick();
                  onTap!();
                },
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}

/// Counts up to a number when it first appears or changes.
class CountUp extends StatelessWidget {
  const CountUp({super.key, required this.value, required this.format, this.style});
  final double? value;
  final String Function(double) format;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final v = value;
    if (v == null) return Text('–', style: style);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: v),
      duration: const Duration(milliseconds: 700),
      curve: Curves.easeOutCubic,
      builder: (_, x, _) => Text(format(x), style: style, maxLines: 1, overflow: TextOverflow.ellipsis),
    );
  }
}

/// A change such as "+5%" or "-28%" in a small chip, with an arrow.
class ChangeChip extends StatelessWidget {
  const ChangeChip(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) {
    final up = text.startsWith('+'), down = text.startsWith('-') || text.startsWith('−');
    return Container(
      height: 28,
      padding: EdgeInsets.fromLTRB(up || down ? 7 : 10, 0, 10, 0),
      decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(14)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (up || down) ...[
            Icon(up ? Icons.trending_up_rounded : Icons.trending_down_rounded, size: 18, color: Colors.white),
            const SizedBox(width: 4),
          ],
          Text(
            text,
            style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: Colors.white),
          ),
        ],
      ),
    );
  }
}

/// The big figure of a screen. In the red header (where [HqPage] puts it when
/// it leads the page) it is white type on red; anywhere else, a red tile.
class HeroTile extends StatelessWidget {
  const HeroTile({super.key, required this.label, this.value, this.text, this.format, this.sub, this.side, this.child, this.onTap});
  final String label;
  final double? value;
  final String? text;
  final String Function(double)? format;
  final String? sub;
  final String? side;
  final Widget? child;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final red = OnRed.of(context);
    const white = Colors.white;
    final big = TextStyle(color: white, fontSize: red ? 46 : 34, fontWeight: FontWeight.w600, letterSpacing: -1, height: 1.18);
    final figure = value != null && format != null ? CountUp(value: value, format: format!, style: big) : Text(text ?? '–', style: big, maxLines: 1);
    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: TextStyle(color: white.withValues(alpha: 0.84), fontSize: 14, fontWeight: FontWeight.w500, height: 1.4),
        ),
        const SizedBox(height: 2),
        Row(
          children: [
            Flexible(
              child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: figure),
            ),
            if (side != null && side!.isNotEmpty) ...[const SizedBox(width: 12), ChangeChip(side!)],
          ],
        ),
        if (sub != null && sub!.isNotEmpty) ...[
          const SizedBox(height: 2),
          Text(sub!, style: TextStyle(color: white.withValues(alpha: 0.8), fontSize: 13.5, height: 1.45)),
        ],
        if (child != null) ...[const SizedBox(height: 14), child!],
      ],
    );
    if (red) {
      return onTap == null ? content : GestureDetector(onTap: onTap, behavior: HitTestBehavior.opaque, child: content);
    }
    return Container(
      decoration: BoxDecoration(gradient: Hq.heroGradient, borderRadius: BorderRadius.circular(24), boxShadow: Hq.heroShadow),
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          borderRadius: BorderRadius.circular(24),
          onTap: onTap,
          child: Padding(padding: const EdgeInsets.fromLTRB(18, 16, 18, 18), child: content),
        ),
      ),
    );
  }
}

enum Tone { plain, good, warn, bad, info }

Color toneInk(Tone t) => switch (t) {
  Tone.good => Hq.good,
  Tone.warn => Hq.warnInk,
  Tone.bad => Hq.bad,
  Tone.info => Hq.info,
  Tone.plain => Hq.dim,
};

Color toneTint(Tone t) => switch (t) {
  Tone.good => Hq.goodTint,
  Tone.warn => Hq.warnTint,
  Tone.bad => Hq.badTint,
  Tone.info => Hq.infoTint,
  Tone.plain => const Color(0xFFE8EAEE),
};

/// A figure tile: an optional round icon and the label, the big value with an
/// optional chip beside it, and one line under it.
class Stat extends StatelessWidget {
  const Stat({
    super.key,
    required this.label,
    required this.value,
    this.sub,
    this.subTone = Tone.plain,
    this.tone = Tone.plain,
    this.onTap,
    this.icon,
    this.iconColor = Hq.body,
    this.chip,
    this.chipTone = Tone.plain,
    this.iconBeside = false,
  });
  final String label;
  final String value;
  final String? sub;
  final Tone subTone;
  final Tone tone;
  final VoidCallback? onTap;
  final IconData? icon;
  final Color iconColor;
  final String? chip;
  final Tone chipTone;

  /// The icon to the right of the value instead of before the label.
  final bool iconBeside;

  @override
  Widget build(BuildContext context) {
    final bad = tone == Tone.bad, warn = tone == Tone.warn;
    return Box(
      onTap: onTap,
      raised: bad,
      color: warn ? Hq.warnTint : null,
      padding: const EdgeInsets.fromLTRB(14, 14, 14, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (icon != null && !iconBeside) ...[IconDot(icon!, color: bad ? Hq.bad : iconColor, size: 34, solid: bad), const SizedBox(width: 9)],
              Expanded(
                child: Text(
                  label,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: Hq.body, height: 1.3),
                ),
              ),
              if (bad) ...[const SizedBox(width: 4), const Badge2('Urgent', tone: Tone.bad, solid: true)],
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(
                    value,
                    maxLines: 1,
                    style: TextStyle(
                      fontSize: 28,
                      fontWeight: FontWeight.w600,
                      letterSpacing: -0.5,
                      height: 1.15,
                      color: bad ? Hq.bad : (warn ? Hq.warn : Hq.ink),
                    ),
                  ),
                ),
              ),
              if (chip != null && chip!.isNotEmpty) ...[const SizedBox(width: 6), Badge2(chip!, tone: chipTone)],
              if (icon != null && iconBeside) ...[const SizedBox(width: 6), IconDot(icon!, color: bad ? Hq.bad : iconColor, size: 38, solid: bad)],
            ],
          ),
          if (sub != null && sub!.isNotEmpty) ...[
            const SizedBox(height: 3),
            Text(
              sub!,
              style: TextStyle(
                fontSize: 12.5,
                height: 1.4,
                fontWeight: subTone == Tone.plain ? FontWeight.w400 : FontWeight.w600,
                color: subTone == Tone.plain ? Hq.dim : toneInk(subTone),
              ),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ],
      ),
    );
  }
}

/// Lays tiles out two (or [columns]) to a row.
class TileGrid extends StatelessWidget {
  const TileGrid({super.key, required this.children, this.columns = 2, this.gap = 12});
  final List<Widget> children;
  final int columns;
  final double gap;

  @override
  Widget build(BuildContext context) {
    final rows = <Widget>[];
    for (var i = 0; i < children.length; i += columns) {
      final cells = <Widget>[];
      for (var c = 0; c < columns; c++) {
        if (c > 0) cells.add(SizedBox(width: gap));
        cells.add(Expanded(child: i + c < children.length ? children[i + c] : const SizedBox()));
      }
      if (rows.isNotEmpty) rows.add(SizedBox(height: gap));
      rows.add(
        IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: cells),
        ),
      );
    }
    return Column(children: rows);
  }
}

/// A choice: a segmented control when the choices fit side by side, else a
/// row of chips that scrolls sideways. A label ending in a number ("Urgent 1")
/// shows the number in a small badge. In the red header it is drawn in white.
class Pills<T> extends StatelessWidget {
  const Pills({super.key, required this.options, required this.selected, required this.onSelect, this.lead});
  final List<(T, String)> options;
  final T selected;
  final ValueChanged<T> onSelect;

  /// A small picture before a choice's name (a country's flag).
  final Widget? Function(T value)? lead;

  static final _count = RegExp(r'^(.*\S) (\d[\d,]*)$');

  void _pick(T v) {
    HapticFeedback.selectionClick();
    onSelect(v);
  }

  @override
  Widget build(BuildContext context) {
    final red = OnRed.of(context);
    final scaler = MediaQuery.textScalerOf(context);
    return LayoutBuilder(
      builder: (context, box) {
        var widest = 0.0;
        for (final (v, label) in options) {
          final m = _count.firstMatch(label);
          final tp = TextPainter(
            text: TextSpan(
              text: m?.group(1) ?? label,
              style: const TextStyle(fontFamily: Hq.font, fontSize: 14, fontWeight: FontWeight.w600),
            ),
            textDirection: TextDirection.ltr,
            textScaler: scaler,
          )..layout();
          widest = math.max(widest, tp.width + 12 + (m != null ? 26 : 0) + (lead?.call(v) != null ? 28 : 0));
          tp.dispose();
        }
        final fits = box.hasBoundedWidth && options.length <= 4 && widest * options.length <= box.maxWidth - 8;
        return fits ? _segmented(red) : _chips(red);
      },
    );
  }

  Widget _label(T v, String label, bool on, bool red, {required bool chip}) {
    final m = _count.firstMatch(label);
    final name = m?.group(1) ?? label;
    final Color fg = red ? (on ? Hq.red : Colors.white.withValues(alpha: 0.88)) : (on ? (chip ? Colors.white : Hq.ink) : Hq.body);
    final l = lead?.call(v);
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (l != null) ...[l, const SizedBox(width: 6)],
        Text(
          name,
          maxLines: 1,
          style: TextStyle(fontSize: 14, fontWeight: on ? FontWeight.w600 : FontWeight.w500, color: fg),
        ),
        if (m != null) ...[
          const SizedBox(width: 6),
          Container(
            constraints: const BoxConstraints(minWidth: 20),
            height: 20,
            padding: const EdgeInsets.symmetric(horizontal: 6),
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: on
                  ? (red || !chip ? Hq.red : Colors.white.withValues(alpha: 0.22))
                  : (red ? Colors.white.withValues(alpha: 0.18) : const Color(0xFFE2E5EA)),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Text(
              m.group(2)!,
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, height: 1.2, color: on || red ? Colors.white : Hq.body),
            ),
          ),
        ],
      ],
    );
  }

  Widget _segmented(bool red) {
    final n = options.length;
    final at = options.indexWhere((o) => o.$1 == selected);
    return Container(
      height: 44,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: red ? Colors.black.withValues(alpha: 0.16) : const Color(0xFFEFF1F4), borderRadius: BorderRadius.circular(22)),
      child: Stack(
        children: [
          if (at >= 0)
            AnimatedAlign(
              alignment: Alignment(n == 1 ? 0 : -1 + 2 * at / (n - 1), 0),
              duration: const Duration(milliseconds: 260),
              curve: Curves.easeOutCubic,
              child: FractionallySizedBox(
                widthFactor: 1 / n,
                heightFactor: 1,
                child: Container(
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(18),
                    boxShadow: const [BoxShadow(color: Color(0x24101828), blurRadius: 8, offset: Offset(0, 2))],
                  ),
                ),
              ),
            ),
          Row(
            children: [
              for (final (v, label) in options)
                Expanded(
                  child: Semantics(
                    selected: v == selected,
                    button: true,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: () => _pick(v),
                      child: Center(
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 4),
                          child: FittedBox(fit: BoxFit.scaleDown, child: _label(v, label, v == selected, red, chip: false)),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _chips(bool red) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      clipBehavior: Clip.none,
      child: Row(
        children: [
          for (final (v, label) in options) ...[
            Semantics(
              selected: v == selected,
              button: true,
              child: GestureDetector(
                onTap: () => _pick(v),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 200),
                  curve: Curves.easeOut,
                  height: 40,
                  padding: const EdgeInsets.symmetric(horizontal: 15),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: v == selected ? (red ? Colors.white : Hq.red) : (red ? Colors.white.withValues(alpha: 0.15) : Hq.surf),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: _label(v, label, v == selected, red, chip: true),
                ),
              ),
            ),
            const SizedBox(width: 8),
          ],
        ],
      ),
    );
  }
}

/// Periods the website offers. The server takes these values.
const periods = [('today', 'Today'), ('7', '7 days'), ('30', '30 days'), ('90', '90 days')];

/// A section's title on the sheet. With [color], a small dot of that colour
/// leads it (the alert levels).
class SectionLabel extends StatelessWidget {
  const SectionLabel(this.text, {super.key, this.color, this.action, this.onAction, this.trailing});
  final String text;
  final Color? color;
  final String? action;
  final VoidCallback? onAction;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 14),
    child: Row(
      children: [
        if (color != null) ...[
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 8),
        ],
        Expanded(
          child: Text(
            text,
            style: TextStyle(fontSize: color != null ? 15.5 : 18, fontWeight: FontWeight.w600, height: 1.35, color: Hq.ink),
          ),
        ),
        ?trailing,
        if (action != null)
          GestureDetector(
            onTap: onAction,
            child: Text(
              action!,
              style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Hq.red),
            ),
          ),
      ],
    ),
  );
}

/// A country's round flag, small (beside a name). [size] under 18 draws 20.
class CountryDot extends StatelessWidget {
  const CountryDot(this.code, {super.key, this.size = 10, this.index = 0});
  final String? code;
  final double size;
  final int index;

  @override
  Widget build(BuildContext context) => Flag(code, size: size < 18 ? 20 : size);
}

class Badge2 extends StatelessWidget {
  const Badge2(this.text, {super.key, this.tone = Tone.plain, this.solid = false});
  final String text;
  final Tone tone;
  final bool solid;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
    decoration: BoxDecoration(color: solid ? toneInk(tone) : toneTint(tone), borderRadius: BorderRadius.circular(999)),
    child: Text(
      text,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: TextStyle(
        fontSize: 12.5,
        height: 1.4,
        fontWeight: tone == Tone.plain && !solid ? FontWeight.w500 : FontWeight.w600,
        color: solid ? Colors.white : (tone == Tone.plain ? Hq.body : toneInk(tone)),
      ),
    ),
  );
}

/// Label on the left, value on the right; one line of a details card.
class KV extends StatelessWidget {
  const KV(this.label, this.value, {super.key, this.last = false, this.valueColor, this.onTap});
  final String label;
  final String value;
  final bool last;
  final Color? valueColor;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => InkWell(
    onTap: onTap,
    child: Container(
      padding: const EdgeInsets.symmetric(vertical: 11),
      decoration: BoxDecoration(
        border: last ? null : const Border(bottom: BorderSide(color: Hq.line)),
      ),
      child: LayoutBuilder(
        builder: (context, box) => Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ConstrainedBox(
              constraints: BoxConstraints(maxWidth: box.maxWidth * 0.6),
              child: Text(label, style: const TextStyle(fontSize: 14.5, color: Hq.dim, height: 1.4)),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Text(
                value,
                textAlign: TextAlign.right,
                style: TextStyle(fontSize: 14.5, height: 1.4, fontWeight: FontWeight.w600, color: valueColor ?? (onTap != null ? Hq.red : Hq.ink)),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class Meter extends StatelessWidget {
  const Meter({super.key, required this.value, this.color = Hq.red, this.height = 10});
  final double value;
  final Color color;
  final double height;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(height),
    child: Container(
      height: height,
      color: const Color(0xFFE6E8EC),
      alignment: Alignment.centerLeft,
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: value.clamp(0, 1).toDouble()),
        duration: const Duration(milliseconds: 700),
        curve: Curves.easeOutCubic,
        builder: (_, v, _) => FractionallySizedBox(
          widthFactor: v,
          child: Container(
            decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(height)),
          ),
        ),
      ),
    ),
  );
}

/// A small bar chart (white in the red header, or a card with [color]).
class Bars extends StatelessWidget {
  const Bars({super.key, required this.values, this.color = Colors.white, this.height = 56, this.highlightLast = true});
  final List<double> values;
  final Color color;
  final double height;
  final bool highlightLast;

  @override
  Widget build(BuildContext context) {
    if (values.isEmpty) return SizedBox(height: height);
    return Semantics(
      label: 'Chart of ${values.length} days',
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: const Duration(milliseconds: 800),
        curve: Curves.easeOutCubic,
        builder: (_, t, _) => CustomPaint(size: Size(double.infinity, height), painter: _BarsPainter(values, color, t, highlightLast)),
      ),
    );
  }
}

class _BarsPainter extends CustomPainter {
  _BarsPainter(this.values, this.color, this.t, this.highlightLast);
  final List<double> values;
  final Color color;
  final double t;
  final bool highlightLast;

  @override
  void paint(Canvas canvas, Size size) {
    final top = values.fold<double>(0, math.max);
    if (top <= 0) return;
    final gap = values.length > 40 ? 2.0 : 4.0;
    final w = (size.width - gap * (values.length - 1)) / values.length;
    final dimmed = color == Colors.white ? 0.32 : 0.55;
    for (var i = 0; i < values.length; i++) {
      final h = math.max(2.0, size.height * (values[i] / top) * t);
      final last = highlightLast && i == values.length - 1;
      final p = Paint()..color = color.withValues(alpha: last ? 1 : dimmed);
      final x = i * (w + gap);
      final r = Radius.circular(math.min(3, w / 2));
      canvas.drawRRect(RRect.fromRectAndCorners(Rect.fromLTWH(x, size.height - h, w, h), topLeft: r, topRight: r), p);
    }
  }

  @override
  bool shouldRepaint(_BarsPainter old) => old.t != t || old.values != values;
}

class Note extends StatelessWidget {
  const Note(this.text, {super.key, this.tone = Tone.plain, this.icon});
  final String text;
  final Tone tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.fromLTRB(12, 12, 14, 12),
    decoration: BoxDecoration(color: tone == Tone.plain ? Hq.surf : toneTint(tone), borderRadius: BorderRadius.circular(18)),
    child: Row(
      children: [
        Container(
          width: 36,
          height: 36,
          decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
          child: Icon(
            icon ?? Icons.info_outline_rounded,
            size: 20,
            color: tone == Tone.warn ? Hq.warn : (tone == Tone.plain ? Hq.dim : toneInk(tone)),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Text(text, style: TextStyle(fontSize: 13.5, height: 1.45, color: tone == Tone.plain ? Hq.body : toneInk(tone))),
        ),
      ],
    ),
  );
}

class Empty extends StatelessWidget {
  const Empty(this.text, {super.key, this.icon = Icons.check_circle_outline_rounded});
  final String text;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Box(
    padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 18),
    child: Column(
      children: [
        IconDot(icon, color: Hq.good, size: 46),
        const SizedBox(height: 10),
        Text(
          text,
          textAlign: TextAlign.center,
          style: const TextStyle(color: Hq.dim, fontSize: 14, height: 1.45),
        ),
      ],
    ),
  );
}

/// A banner when the figures on screen are a saved copy or could not refresh.
class Freshness extends StatelessWidget {
  const Freshness(this.state, {super.key});
  final LiveState state;

  @override
  Widget build(BuildContext context) {
    final saved = state.savedAt;
    final failed = state.error != null;
    if (saved == null && !failed) return const SizedBox.shrink();
    final when = saved ?? state.loadedAt;
    return Note(
      failed
          ? 'Could not refresh${when != null ? '. Showing figures from ${F.clock(when)}' : ''}. Pull down to try again.'
          : 'Showing the figures saved at ${F.clock(saved)} while new ones load.',
      tone: Tone.warn,
      icon: Icons.cloud_off_rounded,
    );
  }
}

class _Plain extends InheritedWidget {
  const _Plain({required this.on, required super.child});
  final bool on;
  static bool of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<_Plain>()?.on ?? false;
  @override
  bool updateShouldNotify(_Plain old) => old.on != on;
}

/// A list row: a leading mark, the title, a line under it, and a chevron
/// when it opens something. Rows are at least 64 high.
class RowTile extends StatelessWidget {
  const RowTile({super.key, required this.title, this.sub, this.lead, this.trail, this.onTap, this.last = false});
  final String title;
  final String? sub;
  final Widget? lead;
  final Widget? trail;
  final VoidCallback? onTap;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final plain = _Plain.of(context);
    final side = plain ? 0.0 : 14.0;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: EdgeInsets.only(left: side),
        child: Row(
          children: [
            if (lead != null) ...[lead!, const SizedBox(width: 14)],
            Expanded(
              child: Container(
                constraints: const BoxConstraints(minHeight: 64),
                padding: EdgeInsets.fromLTRB(0, 11, plain ? 0 : 10, 11),
                decoration: BoxDecoration(
                  border: last ? null : Border(bottom: BorderSide(color: plain ? Hq.lineSoft : const Color(0xFFE6E8EC))),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            title,
                            style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, height: 1.4, color: Hq.ink),
                          ),
                          if (sub != null && sub!.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 1),
                              child: Text(sub!, style: const TextStyle(fontSize: 13.5, color: Hq.dim, height: 1.4)),
                            ),
                        ],
                      ),
                    ),
                    if (trail != null) ...[const SizedBox(width: 8), trail!],
                    if (onTap != null) const Icon(Icons.chevron_right_rounded, color: Hq.faint, size: 24),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// [RowTile]s together: on a grey rounded tile, or [plain] on the sheet.
class ListBox extends StatelessWidget {
  const ListBox({super.key, required this.children, this.plain = false});
  final List<Widget> children;
  final bool plain;

  @override
  Widget build(BuildContext context) {
    final rows = _Plain(
      on: plain,
      child: Material(
        type: MaterialType.transparency,
        child: Column(children: children),
      ),
    );
    if (plain) return rows;
    return Container(
      decoration: BoxDecoration(color: Hq.surf, borderRadius: BorderRadius.circular(Hq.radius)),
      clipBehavior: Clip.antiAlias,
      child: rows,
    );
  }
}

class Avatar extends StatelessWidget {
  const Avatar(this.name, {super.key, this.tone = Tone.info, this.size = 40, this.square = false});
  final String name;
  final Tone tone;
  final double size;
  final bool square;

  @override
  Widget build(BuildContext context) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    final letters = parts.isEmpty ? '?' : (parts.first[0] + (parts.length > 1 ? parts.last[0] : '')).toUpperCase();
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: tone == Tone.plain ? Hq.greyTint : toneTint(tone),
        borderRadius: BorderRadius.circular(square ? size * 0.32 : size),
      ),
      child: Text(
        letters,
        style: TextStyle(color: toneInk(tone), fontWeight: FontWeight.w600, fontSize: size * 0.36),
      ),
    );
  }
}

/// Snaps a sideways list to whole cards of [extent] (a card and its gap).
class SnapPhysics extends ScrollPhysics {
  const SnapPhysics({required this.extent, super.parent});
  final double extent;

  @override
  SnapPhysics applyTo(ScrollPhysics? ancestor) => SnapPhysics(extent: extent, parent: buildParent(ancestor));

  @override
  Simulation? createBallisticSimulation(ScrollMetrics position, double velocity) {
    if ((velocity <= 0 && position.pixels <= position.minScrollExtent) || (velocity >= 0 && position.pixels >= position.maxScrollExtent)) {
      return super.createBallisticSimulation(position, velocity);
    }
    var page = position.pixels / extent;
    final t = toleranceFor(position);
    if (velocity < -t.velocity) {
      page = page.floorToDouble();
    } else if (velocity > t.velocity) {
      page = page.ceilToDouble();
    } else {
      page = page.roundToDouble();
    }
    final target = (page * extent).clamp(position.minScrollExtent, position.maxScrollExtent);
    if ((target - position.pixels).abs() < t.distance) return null;
    return ScrollSpringSimulation(spring, position.pixels, target, velocity, tolerance: t);
  }

  @override
  bool get allowImplicitScrolling => false;
}

/// Opens a website or a phone number outside the app.
Future<void> openOutside(BuildContext context, String url) async {
  final ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Could not open $url')));
  }
}

void toast(BuildContext context, String text) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text)));
}

/// Before a change to live data: the person types the number to go ahead.
Future<bool> confirmTyped(BuildContext context, {required String title, required String body, required String typed, required String action}) async {
  final ok = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => _TypedConfirm(title: title, body: body, typed: typed, action: action),
  );
  return ok ?? false;
}

class _TypedConfirm extends StatefulWidget {
  const _TypedConfirm({required this.title, required this.body, required this.typed, required this.action});
  final String title, body, typed, action;
  @override
  State<_TypedConfirm> createState() => _TypedConfirmState();
}

class _TypedConfirmState extends State<_TypedConfirm> {
  final _c = TextEditingController();
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final match = _c.text.trim() == widget.typed;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.of(context).viewInsets.bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(widget.title, style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          Text(widget.body, style: Theme.of(context).textTheme.bodyMedium),
          const SizedBox(height: 16),
          TextField(
            controller: _c,
            autofocus: true,
            keyboardType: TextInputType.number,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(labelText: 'Type ${widget.typed} to go ahead'),
          ),
          const SizedBox(height: 16),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Hq.bad),
            onPressed: match ? () => Navigator.pop(context, true) : null,
            child: Text(widget.action),
          ),
          const SizedBox(height: 8),
          OutlinedButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
        ],
      ),
    );
  }
}
