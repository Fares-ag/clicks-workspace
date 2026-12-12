import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/motion.dart';
import '../core/scope.dart';
import '../core/theme.dart';

/// Figures line up in columns.
const tabular = [FontFeature.tabularFigures()];

bool isRtl(BuildContext context) => Directionality.of(context) == TextDirection.rtl;

/// The "forward" chevron, pointing the way the text reads.
IconData forwardChevron(BuildContext context) => isRtl(context) ? Icons.chevron_left_rounded : Icons.chevron_right_rounded;
IconData backChevron(BuildContext context) => isRtl(context) ? Icons.chevron_right_rounded : Icons.chevron_left_rounded;

void toast(BuildContext context, String message) {
  final m = ScaffoldMessenger.maybeOf(context);
  m?.hideCurrentSnackBar();
  m?.showSnackBar(SnackBar(content: Text(message), duration: const Duration(seconds: 4)));
}

Future<void> openOutside(BuildContext context, String url) async {
  final ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication).catchError((_) => false);
  if (!ok && context.mounted) toast(context, url);
}

Future<void> copyText(BuildContext context, String text) async {
  await Clipboard.setData(ClipboardData(text: text));
  HapticFeedback.selectionClick();
  if (context.mounted) toast(context, context.w.copied);
}

/// The page of a tab or a screen: white, the content scrolls, pulled down it
/// refreshes. [header] runs edge to edge at the top (Home's red welcome
/// header) and scrolls away with the page. Cards arrive one after the other.
class JPage extends StatelessWidget {
  const JPage({super.key, required this.children, this.onRefresh, this.padding, this.gap = 14, this.controller, this.header});
  final List<Widget> children;
  final Future<void> Function()? onRefresh;
  final EdgeInsets? padding;
  final double gap;
  final ScrollController? controller;
  final Widget? header;

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    final side = padding?.left ?? 16.0;
    final lead = header == null ? 0 : 1;
    final list = ListView.builder(
      controller: controller,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: EdgeInsets.only(top: header != null ? 0 : (padding?.top ?? top + 12), bottom: padding?.bottom ?? 28),
      itemCount: children.length + lead,
      itemBuilder: (_, i) {
        if (i < lead) return Padding(padding: EdgeInsets.only(bottom: gap + 2), child: header);
        final child = children[i - lead];
        final last = i == children.length + lead - 1;
        return Enter(
          key: child.key == null ? null : ValueKey(('enter', child.key)),
          index: i <= 8 ? i : 0,
          child: Padding(padding: EdgeInsets.fromLTRB(side, 0, side, last ? 0 : gap), child: child),
        );
      },
    );
    final body = onRefresh == null ? list : RefreshIndicator(color: Jy.red, backgroundColor: Colors.white, onRefresh: onRefresh!, child: list);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: (header != null ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark).copyWith(statusBarColor: Colors.transparent),
      child: ColoredBox(color: Colors.white, child: body),
    );
  }
}

/// A page's bold title, as on the business app's Job Management.
class PageTitle extends StatelessWidget {
  const PageTitle(this.text, {super.key, this.above, this.below, this.size = 26});
  final String text;
  final String? above;
  final String? below;
  final double size;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (above != null) Text(above!, style: const TextStyle(fontSize: 13, color: Jy.g1)),
      Semantics(
        header: true,
        child: Text(
          text,
          style: TextStyle(fontSize: size, fontWeight: FontWeight.w700, letterSpacing: -0.2, height: 1.25, color: Jy.ink),
        ),
      ),
      if (below != null) Text(below!, style: const TextStyle(fontSize: 14, color: Jy.g1)),
    ],
  );
}

/// The top of a screen opened over the tabs: the brand's round back button
/// with where it leads ("Requests"), and an ID on the other side.
class BackLink extends StatelessWidget {
  const BackLink(this.label, {super.key, this.right, this.onTap});
  final String label;
  final String? right;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Semantics(
        button: true,
        label: label,
        excludeSemantics: true,
        child: PressScale(
          child: InkWell(
            customBorder: const StadiumBorder(),
            onTap: onTap ?? () => Navigator.of(context).maybePop(),
            child: Padding(
              padding: const EdgeInsetsDirectional.only(end: 14),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(color: Colors.white, shape: BoxShape.circle, border: Border.all(color: Jy.line)),
                    child: Icon(isRtl(context) ? Icons.arrow_forward_rounded : Icons.arrow_back_rounded, color: Jy.ink, size: 22),
                  ),
                  const SizedBox(width: 12),
                  Text(
                    label,
                    style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Jy.g2),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
      const Spacer(),
      if (right != null)
        Container(
          height: 28,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          alignment: Alignment.center,
          decoration: BoxDecoration(color: Jy.track, borderRadius: BorderRadius.circular(Jy.pillRadius)),
          child: Text(
            right!,
            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Jy.g2, fontFeatures: tabular),
          ),
        ),
    ],
  );
}

/// The brand card: light grey on the white page, a hairline edge, 16 px
/// corners. With [onTap] the whole card is a button and answers the finger.
class JCard extends StatelessWidget {
  const JCard({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.onTap, this.color, this.borderColor});
  final Widget child;
  final EdgeInsets padding;
  final VoidCallback? onTap;
  final Color? color;
  final Color? borderColor;

  @override
  Widget build(BuildContext context) {
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(Jy.radius),
      side: BorderSide(color: borderColor ?? Jy.line),
    );
    final card = Material(
      color: color ?? Jy.warm,
      shape: shape,
      clipBehavior: Clip.antiAlias,
      child: onTap == null
          ? Padding(padding: padding, child: child)
          : InkWell(
              onTap: onTap,
              child: Padding(padding: padding, child: child),
            ),
    );
    return onTap == null ? card : PressScale(scale: 0.985, child: card);
  }
}

/// A card's heading: "Money requests", "Needs you". With [icon] it is the
/// brand's section label: a red icon, then the words.
class CardTitle extends StatelessWidget {
  const CardTitle(this.text, {super.key, this.trailing, this.icon});
  final String text;
  final String? trailing;
  final IconData? icon;
  @override
  Widget build(BuildContext context) => Row(
    children: [
      if (icon != null) ...[Icon(icon, size: 20, color: Jy.red), const SizedBox(width: 10)],
      Expanded(
        child: Text(
          text,
          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Jy.ink),
        ),
      ),
      if (trailing != null)
        Text(
          trailing!,
          style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Jy.ink, fontFeatures: tabular),
        ),
    ],
  );
}

/// The four steps of the money: Asked, Approved, Sent, Settled, each in its
/// status colour (amber waits, blue is on its way, red is out with the
/// technician, green is done). On top, one bar split by how much money sits
/// at each step; under it each step's count, name and amount.
class JourneySteps extends StatelessWidget {
  const JourneySteps({super.key, required this.counts, required this.labels, this.amounts, this.shares, this.onTap});
  final List<String> counts;
  final List<String> labels;

  /// Each step's money, written out ("QAR 1,550"); shown under its name.
  final List<String>? amounts;

  /// Each step's money as a number: the widths of the bar on top.
  final List<double>? shares;
  final ValueChanged<int>? onTap;

  static const tones = [(Jy.amberTint, Jy.amber), (Jy.blueTint, Jy.blue), (Jy.soft, Jy.red), (Jy.greenTint, Jy.green)];

  @override
  Widget build(BuildContext context) {
    final cells = <Widget>[];
    for (var i = 0; i < 4; i++) {
      final busy = counts[i] != '0' && counts[i] != '٠';
      final (bg, fg) = busy ? tones[i] : (Jy.track, Jy.faint);
      cells.add(
        Expanded(
          child: Semantics(
            button: onTap != null,
            label: '${labels[i]} ${counts[i]}',
            excludeSemantics: true,
            child: PressScale(
              enabled: onTap != null,
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: onTap == null ? null : () => onTap!(i),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2),
                  child: Column(
                    children: [
                      AnimatedContainer(
                        duration: Motion.of(Motion.content),
                        width: 46,
                        height: 46,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: bg, shape: BoxShape.circle),
                        child: ContentSwitcher(
                          alignment: Alignment.center,
                          child: Text(
                            counts[i],
                            key: ValueKey(counts[i]),
                            style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: fg, fontFeatures: tabular),
                          ),
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        labels[i],
                        textAlign: TextAlign.center,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12, color: busy ? Jy.ink : Jy.g1, fontWeight: busy ? FontWeight.w600 : FontWeight.w500),
                      ),
                      if (amounts != null)
                        FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(
                            amounts![i],
                            maxLines: 1,
                            style: TextStyle(fontSize: 11, height: 1.5, color: busy ? Jy.g1 : Jy.faint, fontFeatures: tabular),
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
      if (i < 3) {
        cells.add(
          Container(
            width: 10,
            height: 2,
            margin: const EdgeInsets.only(top: 24),
            decoration: BoxDecoration(color: Jy.pill, borderRadius: BorderRadius.circular(1)),
          ),
        );
      }
    }
    final row = Row(crossAxisAlignment: CrossAxisAlignment.start, children: cells);
    final total = shares?.fold<double>(0, (a, b) => a + b) ?? 0;
    if (total <= 0) return row;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ExcludeSemantics(child: SplitBar(shares: shares!, colors: [for (final t in tones) t.$2])),
        const SizedBox(height: 14),
        row,
      ],
    );
  }
}

/// One bar cut into coloured parts by their share: where the money is.
/// Grows from the start when first shown.
class SplitBar extends StatelessWidget {
  const SplitBar({super.key, required this.shares, required this.colors});
  final List<double> shares;
  final List<Color> colors;

  @override
  Widget build(BuildContext context) {
    final total = shares.fold<double>(0, (a, b) => a + b);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: Motion.of(Motion.fill),
      curve: Motion.easeOut,
      builder: (context, v, _) => ClipRRect(
        borderRadius: BorderRadius.circular(5),
        child: Container(
          height: 10,
          color: Jy.track,
          alignment: AlignmentDirectional.centerStart,
          child: FractionallySizedBox(
            widthFactor: v,
            heightFactor: 1,
            child: Row(
              children: [
                for (var i = 0; i < shares.length; i++)
                  if (shares[i] > 0)
                    Expanded(
                      // Never thinner than a sliver, however small the share.
                      flex: (shares[i] / total * 1000).round().clamp(25, 1000),
                      child: Container(margin: const EdgeInsetsDirectional.only(end: 2), color: colors[i]),
                    ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The four steps as bars: how far one payment has gone (1 to 4). The bars
/// fill one after the other when first shown.
class SegBar extends StatelessWidget {
  const SegBar(this.filled, {super.key, this.color = Jy.red});
  final int filled;
  final Color color;
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: 0, end: filled.toDouble()),
    duration: Motion.of(Motion.fill),
    curve: Motion.easeOut,
    builder: (context, v, _) => Row(
      children: [
        for (var i = 0; i < 4; i++) ...[
          if (i > 0) const SizedBox(width: 4),
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(3),
              child: Container(
                height: 6,
                color: Jy.line,
                alignment: AlignmentDirectional.centerStart,
                child: FractionallySizedBox(widthFactor: (v - i).clamp(0.0, 1.0), heightFactor: 1, child: ColoredBox(color: color)),
              ),
            ),
          ),
        ],
      ],
    ),
  );
}

/// Under the bars: each step's name and when it happened.
class StepLabels extends StatelessWidget {
  const StepLabels({super.key, required this.items, required this.current});
  final List<(String, String)> items;
  final int current;
  @override
  Widget build(BuildContext context) => Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      for (var i = 0; i < items.length; i++) ...[
        if (i > 0) const SizedBox(width: 4),
        Expanded(
          child: Text(
            items[i].$2.isEmpty ? items[i].$1 : '${items[i].$1}\n${items[i].$2}',
            style: TextStyle(
              fontSize: 11,
              height: 1.4,
              color: i == current ? Jy.red : Jy.g1,
              fontWeight: i == current ? FontWeight.w600 : FontWeight.w400,
              fontFeatures: tabular,
            ),
          ),
        ),
      ],
    ],
  );
}

/// The row of choices above a list: "Asked 3", "Approved 2", "Sent"... The
/// brand's filter chips: the open one Sanad red, the others light grey.
class Pills extends StatelessWidget {
  const Pills({super.key, required this.items, required this.active, required this.onTap});
  final List<String> items;
  final int active;
  final ValueChanged<int> onTap;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    scrollDirection: Axis.horizontal,
    clipBehavior: Clip.none,
    child: Row(
      children: [
        for (var i = 0; i < items.length; i++) ...[
          if (i > 0) const SizedBox(width: 8),
          Semantics(
            selected: i == active,
            button: true,
            child: PressScale(
              child: AnimatedContainer(
                duration: Motion.of(Motion.tab),
                curve: Motion.easeOut,
                decoration: ShapeDecoration(
                  color: i == active ? Jy.red : Jy.warm,
                  shape: StadiumBorder(side: BorderSide(color: i == active ? Jy.red : Jy.line)),
                ),
                child: Material(
                  type: MaterialType.transparency,
                  child: InkWell(
                    customBorder: const StadiumBorder(),
                    onTap: () => onTap(i),
                    child: Container(
                      height: 38,
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      alignment: Alignment.center,
                      child: Text(
                        items[i],
                        style: TextStyle(
                          fontSize: 14,
                          color: i == active ? Colors.white : Jy.ink,
                          fontWeight: i == active ? FontWeight.w700 : FontWeight.w500,
                          fontFeatures: tabular,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ],
    ),
  );
}

class CountBadge extends StatelessWidget {
  const CountBadge(this.text, {super.key, this.small = false, this.onRed = false});
  final String text;
  final bool small;

  /// On the dark red bottom bar: white with a red figure.
  final bool onRed;
  @override
  Widget build(BuildContext context) => Container(
    constraints: BoxConstraints(minWidth: small ? 18 : 22),
    height: small ? 18 : 22,
    padding: EdgeInsets.symmetric(horizontal: small ? 5 : 7),
    alignment: Alignment.center,
    decoration: BoxDecoration(color: onRed ? Colors.white : Jy.red, borderRadius: BorderRadius.circular(11)),
    child: Text(
      text,
      style: TextStyle(
        fontSize: small ? 11 : 12,
        fontWeight: FontWeight.w700,
        color: onRed ? Jy.red : Colors.white,
        height: 1.1,
        fontFeatures: tabular,
      ),
    ),
  );
}

/// A row in a list card: a red icon on its light red tile, words, and what
/// it leads to.
class RowTile extends StatelessWidget {
  const RowTile({
    super.key,
    required this.icon,
    required this.title,
    this.sub,
    this.badge,
    this.right,
    this.trailing,
    this.chevron = true,
    this.color,
    this.last = false,
    this.onTap,
  });
  final IconData icon;
  final String title;
  final String? sub;
  final String? badge;
  final String? right;
  final Widget? trailing;
  final bool chevron;
  final Color? color;
  final bool last;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final ink = color ?? Jy.ink;
    return InkWell(
      onTap: onTap,
      child: Container(
        constraints: const BoxConstraints(minHeight: 60),
        padding: const EdgeInsets.symmetric(vertical: 10),
        decoration: BoxDecoration(
          border: last ? null : const Border(bottom: BorderSide(color: Jy.line)),
        ),
        child: Row(
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(color: Jy.soft, borderRadius: BorderRadius.circular(12)),
              child: Icon(icon, size: 21, color: Jy.red),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: ink),
                  ),
                  if (sub != null && sub!.isNotEmpty)
                    Text(
                      sub!,
                      style: const TextStyle(fontSize: 12.5, color: Jy.g1, height: 1.4, fontFeatures: tabular),
                    ),
                ],
              ),
            ),
            if (badge != null) ...[const SizedBox(width: 8), CountBadge(badge!)],
            if (right != null) ...[
              const SizedBox(width: 8),
              Text(right!, style: const TextStyle(fontSize: 14, color: Jy.g1)),
            ],
            if (trailing != null) ...[const SizedBox(width: 8), trailing!],
            if (chevron && onTap != null) Icon(forwardChevron(context), size: 20, color: Jy.faint),
          ],
        ),
      ),
    );
  }
}

/// A box with its label above, as drawn: "Batch number", "Amount sent".
class LabeledField extends StatelessWidget {
  const LabeledField({
    super.key,
    required this.label,
    required this.controller,
    this.hint,
    this.prefix,
    this.keyboard,
    this.latin = false,
    this.error,
    this.maxLength,
    this.maxLines = 1,
    this.onChanged,
    this.onSubmitted,
    this.action,
    this.autofocus = false,
    this.formatters,
  });
  final String label;
  final TextEditingController controller;
  final String? hint;
  final String? prefix;
  final TextInputType? keyboard;

  /// Typed left to right even in Arabic: batch numbers, references, amounts.
  final bool latin;
  final String? error;
  final int? maxLength;
  final int maxLines;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final TextInputAction? action;
  final bool autofocus;
  final List<TextInputFormatter>? formatters;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Text(
        label,
        style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Jy.g3),
      ),
      const SizedBox(height: 6),
      TextField(
        controller: controller,
        keyboardType: keyboard,
        textDirection: latin ? TextDirection.ltr : null,
        textAlign: latin && isRtl(context) ? TextAlign.right : TextAlign.start,
        maxLength: maxLength,
        maxLines: maxLines,
        minLines: 1,
        autofocus: autofocus,
        onChanged: onChanged,
        onSubmitted: onSubmitted,
        textInputAction: action,
        inputFormatters: formatters,
        style: const TextStyle(fontSize: 15, color: Jy.ink, fontFeatures: tabular),
        decoration: InputDecoration(
          hintText: hint,
          errorText: error,
          counterText: '',
          prefixIcon: prefix == null
              ? null
              : Padding(
                  padding: const EdgeInsetsDirectional.only(start: 12, end: 6),
                  child: Text(prefix!, style: const TextStyle(fontSize: 15, color: Jy.g1)),
                ),
          prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
        ),
      ),
    ],
  );
}

/// A box that opens a choice (the day sent): drawn like a field.
class PickerField extends StatelessWidget {
  const PickerField({super.key, required this.label, required this.value, required this.onTap, this.icon = Icons.event_outlined});
  final String label;
  final String value;
  final VoidCallback onTap;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Text(
        label,
        style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Jy.g3),
      ),
      const SizedBox(height: 6),
      Material(
        color: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Jy.fieldRadius), side: const BorderSide(color: Jy.field)),
        child: InkWell(
          customBorder: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Jy.fieldRadius)),
          onTap: onTap,
          child: Container(
            height: 50,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    value,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 15, color: Jy.ink),
                  ),
                ),
                Icon(icon, size: 20, color: Jy.g1),
              ],
            ),
          ),
        ),
      ),
    ],
  );
}

class Spinner extends StatelessWidget {
  const Spinner({super.key, this.color = Colors.white, this.size = 22});
  final Color color;
  final double size;
  @override
  Widget build(BuildContext context) => SizedBox(
    width: size,
    height: size,
    child: CircularProgressIndicator(strokeWidth: 2.4, color: color),
  );
}

class PrimaryButton extends StatelessWidget {
  const PrimaryButton(this.text, {super.key, required this.onPressed, this.busy = false, this.height = 52});
  final String text;
  final VoidCallback? onPressed;
  final bool busy;
  final double height;
  @override
  Widget build(BuildContext context) => PressScale(
    enabled: !busy && onPressed != null,
    child: FilledButton(
      style: FilledButton.styleFrom(minimumSize: Size.fromHeight(height)),
      onPressed: busy ? null : onPressed,
      child: busy ? const Spinner() : Text(text, textAlign: TextAlign.center),
    ),
  );
}

/// "Reject" and "Approve refund" side by side, the second the wider. Neither
/// label wraps: a long one ("Not received") gets a little smaller instead.
class ButtonPair extends StatelessWidget {
  const ButtonPair({
    super.key,
    required this.secondary,
    required this.onSecondary,
    required this.primary,
    required this.onPrimary,
    this.busy = false,
  });
  final String secondary;
  final VoidCallback? onSecondary;
  final String primary;
  final VoidCallback? onPrimary;
  final bool busy;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(
        flex: 2,
        child: OutlinedButton(
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), padding: const EdgeInsets.symmetric(horizontal: 12)),
          onPressed: busy ? null : onSecondary,
          child: FittedBox(fit: BoxFit.scaleDown, child: Text(secondary, maxLines: 1)),
        ),
      ),
      const SizedBox(width: 10),
      Expanded(
        flex: 3,
        child: FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
          onPressed: busy ? null : onPrimary,
          child: busy
              ? const Spinner()
              : FittedBox(fit: BoxFit.scaleDown, child: Text(primary, maxLines: 1)),
        ),
      ),
    ],
  );
}

/// One of a few ways, as buttons: Fawran, Bank transfer, Cash.
class MethodButtons extends StatelessWidget {
  const MethodButtons({super.key, required this.options, required this.value, required this.onChanged});
  final List<(String, String)> options;
  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      for (var i = 0; i < options.length; i++) ...[
        if (i > 0) const SizedBox(width: 8),
        Expanded(
          child: Semantics(
            selected: options[i].$1 == value,
            button: true,
            child: Material(
              color: options[i].$1 == value ? Jy.soft : Colors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
                side: options[i].$1 == value ? const BorderSide(color: Jy.red, width: 1.5) : const BorderSide(color: Jy.pill),
              ),
              child: InkWell(
                customBorder: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                onTap: () => onChanged(options[i].$1),
                child: Container(
                  height: 44,
                  alignment: Alignment.center,
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      options[i].$2,
                      style: TextStyle(
                        fontSize: 14,
                        color: options[i].$1 == value ? Jy.red : Jy.g3,
                        fontWeight: options[i].$1 == value ? FontWeight.w600 : FontWeight.w500,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    ],
  );
}

enum Tone { warm, amber, bad, good }

/// A tinted box of words: a hint, a warning, a refusal.
class NoteBox extends StatelessWidget {
  const NoteBox(this.text, {super.key, this.tone = Tone.warm, this.icon, this.action});
  final String text;
  final Tone tone;
  final IconData? icon;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final (bg, fg, ic) = switch (tone) {
      Tone.warm => (Jy.track, Jy.g2, Jy.red),
      Tone.amber => (Jy.amberTint, Jy.amberInk, Jy.amber),
      Tone.bad => (Jy.badTint, Jy.bad, Jy.bad),
      Tone.good => (Jy.greenTint, Jy.green, Jy.green),
    };
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (icon != null) ...[
            Padding(
              padding: const EdgeInsets.only(top: 1),
              child: Icon(icon, size: 20, color: ic),
            ),
            const SizedBox(width: 10),
          ],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  text,
                  style: TextStyle(fontSize: 13, height: 1.5, color: fg),
                ),
                ?action,
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class Loading extends StatelessWidget {
  const Loading({super.key});
  @override
  Widget build(BuildContext context) => const Padding(
    padding: EdgeInsets.symmetric(vertical: 48),
    child: Center(child: Spinner(color: Jy.red, size: 28)),
  );
}

class ErrorBlock extends StatelessWidget {
  const ErrorBlock(this.message, {super.key, this.onRetry});
  final String message;
  final VoidCallback? onRetry;
  @override
  Widget build(BuildContext context) => NoteBox(
    message,
    tone: Tone.bad,
    icon: Icons.error_outline_rounded,
    action: onRetry == null
        ? null
        : Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton(
              style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: const Size(0, 36), foregroundColor: Jy.bad),
              onPressed: onRetry,
              child: Text(context.w.retry),
            ),
          ),
  );
}

class EmptyBlock extends StatelessWidget {
  const EmptyBlock({super.key, required this.icon, required this.title, this.text});
  final IconData icon;
  final String title;
  final String? text;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 40, horizontal: 12),
    child: Column(
      children: [
        Container(
          width: 64,
          height: 64,
          decoration: const BoxDecoration(color: Jy.soft, shape: BoxShape.circle),
          child: Icon(icon, color: Jy.red, size: 28),
        ),
        const SizedBox(height: 14),
        Text(
          title,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: Jy.ink),
        ),
        if (text != null) ...[
          const SizedBox(height: 6),
          Text(
            text!,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 13, height: 1.5, color: Jy.g1),
          ),
        ],
      ],
    ),
  );
}

/// The app's mark: a white "S" on the Sanad red tile.
class SMark extends StatelessWidget {
  const SMark({super.key, this.size = 56});
  final double size;
  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: BoxDecoration(color: Jy.red, borderRadius: BorderRadius.circular(size * 0.29)),
    child: Text(
      'S',
      style: TextStyle(fontFamily: Jy.font, fontSize: size * 0.46, fontWeight: FontWeight.w700, color: Colors.white, height: 1.1),
    ),
  );
}

/// The "Sanad RSA" logo, in one colour: white on photos and on red.
class SanadLogo extends StatelessWidget {
  const SanadLogo({super.key, this.height = 34, this.color = Colors.white});
  final double height;
  final Color color;
  @override
  Widget build(BuildContext context) => Image.asset(
    'assets/images/sanad_rsa_logo_header.png',
    height: height,
    color: color,
    colorBlendMode: BlendMode.srcIn,
    semanticLabel: 'Sanad RSA',
    filterQuality: FilterQuality.medium,
  );
}

/// An amount of money the way a bank app writes it: the figure large and
/// bold, the currency beside it smaller and lighter. Takes the amount as it
/// is written out ("QAR 1,550", "١٬٥٥٠ ر.ق") and keeps its order.
class Money extends StatelessWidget {
  const Money(this.text, {super.key, this.size = 16, this.color = Jy.ink, this.struck = false, this.weight = FontWeight.w700});
  final String text;
  final double size;
  final Color color;
  final bool struck;
  final FontWeight weight;

  static final _digit = RegExp(r'[0-9٠-٩]');

  @override
  Widget build(BuildContext context) {
    final parts = text.split(' ');
    final line = struck ? TextDecoration.lineThrough : null;
    return Text.rich(
      TextSpan(
        children: [
          for (var i = 0; i < parts.length; i++) ...[
            if (i > 0) const TextSpan(text: ' '),
            _digit.hasMatch(parts[i])
                ? TextSpan(
                    text: parts[i],
                    style: TextStyle(decoration: line, decorationColor: color),
                  )
                : TextSpan(
                    text: parts[i],
                    style: TextStyle(fontSize: size * 0.62 < 10 ? 10 : size * 0.62, fontWeight: FontWeight.w600, color: color.withValues(alpha: 0.72)),
                  ),
          ],
        ],
      ),
      maxLines: 1,
      semanticsLabel: text,
      style: TextStyle(fontSize: size, fontWeight: weight, color: color, height: 1.25, fontFeatures: tabular),
    );
  }
}

/// The dashed rule of a receipt, between its parts.
class DashedRule extends StatelessWidget {
  const DashedRule({super.key});
  @override
  Widget build(BuildContext context) => const SizedBox(height: 1, width: double.infinity, child: CustomPaint(painter: _DashPainter()));
}

class _DashPainter extends CustomPainter {
  const _DashPainter();
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = Jy.pill
      ..strokeWidth = 1;
    for (double x = 0; x < size.width; x += 7) {
      canvas.drawLine(Offset(x, 0.5), Offset((x + 4).clamp(0, size.width), 0.5), paint);
    }
  }

  @override
  bool shouldRepaint(_DashPainter old) => false;
}

enum PillTone { neutral, green, amber, blue, bad, brand }

/// A short word on a light fill of its own colour, as in the technician and
/// business apps: Asked in amber, Approved in blue, Settled in green.
class StatusPill extends StatelessWidget {
  const StatusPill(this.label, {super.key, this.tone = PillTone.neutral});
  final String label;
  final PillTone tone;

  /// The tone of a money request's status.
  static PillTone ofRequest(String status, {bool settled = false}) => switch (status) {
    'waiting' => PillTone.amber,
    'approved' => PillTone.blue,
    'sent' => settled ? PillTone.green : PillTone.brand,
    'refused' || 'cancelled' => PillTone.bad,
    _ => PillTone.neutral,
  };

  @override
  Widget build(BuildContext context) {
    final (fg, bg) = switch (tone) {
      PillTone.green => (Jy.green, Jy.greenTint),
      PillTone.amber => (Jy.amber, Jy.amberTint),
      PillTone.blue => (Jy.blue, Jy.blueTint),
      PillTone.bad => (Jy.bad, Jy.badTint),
      PillTone.brand => (Jy.red, Jy.soft),
      PillTone.neutral => (Jy.g1, const Color(0xFFF2F4F7)),
    };
    return Container(
      height: 26,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(Jy.pillRadius)),
      child: Center(
        widthFactor: 1,
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(
            label,
            maxLines: 1,
            softWrap: false,
            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, height: 1.2, color: fg, fontFeatures: tabular),
          ),
        ),
      ),
    );
  }
}

/// Round header button, 48 px: white with a hairline edge, or [glass] on the
/// red header (see-through white).
class RoundIconButton extends StatelessWidget {
  const RoundIconButton({super.key, required this.icon, required this.tooltip, this.onTap, this.glass = false, this.size = 48});
  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;
  final bool glass;
  final double size;

  @override
  Widget build(BuildContext context) {
    final fill = glass ? Colors.white.withValues(alpha: 0.16) : Colors.white;
    final edge = glass ? Colors.white.withValues(alpha: 0.32) : Jy.line;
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
                decoration: BoxDecoration(color: fill, shape: BoxShape.circle, border: Border.all(color: edge)),
                child: Icon(icon, size: 22, color: glass ? Colors.white : Jy.ink),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The red welcome header across the top of a tab, as on the technician and
/// business apps: bold white words, a line under them, a glass button.
class RedHeader extends StatelessWidget {
  const RedHeader({super.key, required this.title, this.sub, this.action});
  final String title;
  final String? sub;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    return Container(
      padding: EdgeInsetsDirectional.fromSTEB(18, top + 18, 16, 24),
      decoration: const BoxDecoration(
        gradient: Jy.headerGradient,
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(28)),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Semantics(
                  header: true,
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700, height: 1.25, color: Colors.white),
                  ),
                ),
                if (sub != null)
                  Text(
                    sub!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 14, height: 1.4, color: Colors.white.withValues(alpha: 0.86)),
                  ),
              ],
            ),
          ),
          if (action != null) ...[const SizedBox(width: 12), action!],
        ],
      ),
    );
  }
}

/// The red money card: one big figure, what it is, and a line about it,
/// with the round white icon the earnings card of the other apps has.
/// [parts] adds a row of smaller figures along the bottom, as a bank
/// balance card does ("Approved, to send", "With technicians").
class HeroCard extends StatelessWidget {
  const HeroCard({super.key, required this.label, required this.figure, required this.caption, required this.icon, this.parts = const [], this.onTap});
  final String label;
  final String figure;
  final String caption;
  final IconData icon;
  final List<(String, String)> parts;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final soft = Colors.white.withValues(alpha: 0.86);
    return PressScale(
      enabled: onTap != null,
      scale: 0.985,
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(Jy.radius),
        clipBehavior: Clip.antiAlias,
        child: Ink(
          decoration: const BoxDecoration(gradient: Jy.heroGradient),
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(20),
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
                              label,
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: soft),
                            ),
                            const SizedBox(height: 2),
                            ContentSwitcher(
                              child: FittedBox(
                                key: ValueKey(figure),
                                fit: BoxFit.scaleDown,
                                alignment: AlignmentDirectional.centerStart,
                                child: Money(figure, size: 34, color: Colors.white),
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              caption,
                              style: TextStyle(fontSize: 13, height: 1.45, color: soft, fontFeatures: tabular),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 14),
                      Container(
                        width: 64,
                        height: 64,
                        decoration: const BoxDecoration(color: Color(0xFFF7F1F1), shape: BoxShape.circle),
                        child: Icon(icon, color: Jy.red, size: 28),
                      ),
                    ],
                  ),
                  if (parts.isNotEmpty) ...[
                    const SizedBox(height: 16),
                    Container(height: 1, color: Colors.white.withValues(alpha: 0.22)),
                    const SizedBox(height: 12),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        for (var i = 0; i < parts.length; i++) ...[
                          if (i > 0) const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  parts[i].$1,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(fontSize: 12, color: soft),
                                ),
                                FittedBox(
                                  fit: BoxFit.scaleDown,
                                  alignment: AlignmentDirectional.centerStart,
                                  child: Money(parts[i].$2, size: 16, color: Colors.white, weight: FontWeight.w600),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A person's initials on the light red disc.
class Initials extends StatelessWidget {
  const Initials(this.name, {super.key, this.size = 44});
  final String name;
  final double size;

  static String of(String name) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '';
    final first = parts.first.characters.first;
    return parts.length == 1 ? first : first + parts.last.characters.first;
  }

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: const BoxDecoration(color: Jy.soft, shape: BoxShape.circle),
    child: ExcludeSemantics(
      child: Text(
        of(name).toUpperCase(),
        style: TextStyle(fontSize: size * 0.34, fontWeight: FontWeight.w700, color: Jy.red, height: 1.1),
      ),
    ),
  );
}

/// A thin bar: how much of something is done. It fills when first shown and
/// moves to the new share when the figure changes.
class ProgressLine extends StatelessWidget {
  const ProgressLine(this.share, {super.key});
  final double share;
  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(5),
    child: Container(
      height: 10,
      color: Jy.track,
      alignment: AlignmentDirectional.centerStart,
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: share.clamp(0.0, 1.0)),
        duration: Motion.of(Motion.fill),
        curve: Motion.easeOut,
        builder: (context, v, _) => FractionallySizedBox(
          widthFactor: v,
          child: Container(
            decoration: BoxDecoration(color: Jy.red, borderRadius: BorderRadius.circular(5)),
          ),
        ),
      ),
    ),
  );
}

/// A ring that fills to a share, with the percentage inside: the audit
/// gauge on Home.
class Ring extends StatelessWidget {
  const Ring(this.share, {super.key, required this.label, this.size = 64});
  final double share;

  /// What is written inside ("61%").
  final String label;
  final double size;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: size,
    height: size,
    child: TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: share.clamp(0.0, 1.0)),
      duration: Motion.of(Motion.fill),
      curve: Motion.easeOut,
      builder: (context, v, child) => CustomPaint(painter: _RingPainter(v), child: child),
      child: Center(
        child: Text(
          label,
          style: TextStyle(fontSize: size * 0.24, fontWeight: FontWeight.w700, color: Jy.ink, fontFeatures: tabular),
        ),
      ),
    ),
  );
}

class _RingPainter extends CustomPainter {
  _RingPainter(this.share);
  final double share;

  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 7.0;
    final rect = Offset.zero & size;
    final arc = rect.deflate(stroke / 2);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(arc, 0, 6.2832, false, paint..color = Jy.track);
    if (share > 0) canvas.drawArc(arc, -1.5708, 6.2832 * share, false, paint..color = Jy.red);
  }

  @override
  bool shouldRepaint(_RingPainter old) => old.share != share;
}

/// A sheet that asks for a few words before an action ("Refuse request").
/// Returns what was typed, or null when closed.
Future<String?> askForWords(
  BuildContext context, {
  required String title,
  required String label,
  required String hint,
  required String button,
  int minLength = 3,
  int maxLength = 300,
}) => showModalBottomSheet<String>(
  context: context,
  isScrollControlled: true,
  builder: (_) => _WordsSheet(title: title, label: label, hint: hint, button: button, minLength: minLength, maxLength: maxLength),
);

class _WordsSheet extends StatefulWidget {
  const _WordsSheet({
    required this.title,
    required this.label,
    required this.hint,
    required this.button,
    required this.minLength,
    required this.maxLength,
  });
  final String title;
  final String label;
  final String hint;
  final String button;
  final int minLength;
  final int maxLength;

  @override
  State<_WordsSheet> createState() => _WordsSheetState();
}

class _WordsSheetState extends State<_WordsSheet> {
  final _text = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _done() {
    final text = _text.text.trim();
    if (text.length < widget.minLength) {
      setState(() => _error = context.w.reasonTooShort);
      return;
    }
    Navigator.of(context).pop(text);
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.viewInsetsOf(context).bottom + 20),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          widget.title,
          style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 16),
        LabeledField(
          label: widget.label,
          controller: _text,
          hint: widget.hint,
          autofocus: true,
          maxLines: 3,
          maxLength: widget.maxLength,
          error: _error,
          onChanged: (_) {
            if (_error != null) setState(() => _error = null);
          },
        ),
        const SizedBox(height: 16),
        PrimaryButton(widget.button, onPressed: _done),
      ],
    ),
  );
}
