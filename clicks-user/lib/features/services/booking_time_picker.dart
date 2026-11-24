import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/services/service_request_api.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// The times a service can be booked for: every half hour from 07:00 to
/// 21:00, starting an hour from now.
class BookingSlots {
  static const slotMinutes = 30;
  static const dayStartHour = 7;
  static const dayEndHour = 21;

  static DateTime dateOnly(DateTime d) => DateTime(d.year, d.month, d.day);

  static bool sameDay(DateTime a, DateTime b) =>
      a.year == b.year && a.month == b.month && a.day == b.day;

  static bool sameSlot(DateTime a, DateTime b) =>
      sameDay(a, b) && a.hour == b.hour && a.minute == b.minute;

  /// [t] moved up to the next half hour.
  static DateTime snap(DateTime t) {
    var d = DateTime(t.year, t.month, t.day, t.hour, t.minute);
    final extra = d.minute % slotMinutes;
    if (extra != 0) d = d.add(Duration(minutes: slotMinutes - extra));
    return d;
  }

  static DateTime earliest(DateTime now) =>
      snap(now.add(const Duration(hours: 1)));

  /// The slots still bookable on [day], seen from [now].
  static List<DateTime> forDay(DateTime day, {DateTime? now}) {
    final first = earliest(now ?? DateTime.now());
    final end = DateTime(day.year, day.month, day.day, dayEndHour);
    final slots = <DateTime>[];
    var t = DateTime(day.year, day.month, day.day, dayStartHour);
    while (!t.isAfter(end)) {
      if (!t.isBefore(first)) slots.add(t);
      t = t.add(const Duration(minutes: slotMinutes));
    }
    return slots;
  }
}

/// Day chips (today, tomorrow, another date) and the half-hour times of the
/// chosen day. Times that are already full are shown but cannot be picked.
class BookingTimePicker extends StatefulWidget {
  /// The chosen time; null picks the first free time on the first open day.
  final DateTime? value;
  final ValueChanged<DateTime> onChanged;

  /// For screenshots and tests: the times that are full, instead of asking
  /// the server.
  final Set<DateTime>? fullSlots;

  const BookingTimePicker({
    super.key,
    required this.value,
    required this.onChanged,
    this.fullSlots,
  });

  @override
  State<BookingTimePicker> createState() => _BookingTimePickerState();
}

class _BookingTimePickerState extends State<BookingTimePicker> {
  late DateTime _day;

  /// Full times per day, in milliseconds since epoch.
  final Map<DateTime, Set<int>> _full = {};

  bool get _todayHasSlots => BookingSlots.forDay(DateTime.now()).isNotEmpty;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _day = BookingSlots.dateOnly(
      widget.value ?? (_todayHasSlots ? now : now.add(const Duration(days: 1))),
    );
    if (widget.value == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _pickFirstFree());
    }
    _loadFull(_day);
  }

  bool _isFull(DateTime slot) {
    final fixed = widget.fullSlots;
    if (fixed != null) {
      return fixed.any((f) => BookingSlots.sameSlot(f, slot));
    }
    return _full[_day]?.contains(slot.millisecondsSinceEpoch) ?? false;
  }

  Future<void> _loadFull(DateTime day) async {
    if (widget.fullSlots != null || PublicConfig.slotCapacity <= 0) return;
    final full = await ServiceRequestApi.fullSlots(day);
    if (!mounted) return;
    setState(() {
      _full[day] = full.map((d) => d.toLocal().millisecondsSinceEpoch).toSet();
    });
    // The time already chosen may have just turned out to be full.
    final chosen = widget.value;
    if (chosen != null &&
        BookingSlots.sameDay(chosen, _day) &&
        _isFull(chosen)) {
      _pickFirstFree();
    }
  }

  void _pickFirstFree() {
    if (!mounted) return;
    final free = BookingSlots.forDay(_day).where((s) => !_isFull(s)).toList();
    if (free.isNotEmpty) widget.onChanged(free.first);
  }

  void _setDay(DateTime day) {
    final slots = BookingSlots.forDay(day);
    if (slots.isEmpty) {
      AppSnackBars.errorSnackBar('services.no_slots_today'.tr());
      return;
    }
    setState(() => _day = BookingSlots.dateOnly(day));
    _loadFull(_day);
    // Keep the same time of day if it exists on the new day.
    final keep =
        widget.value == null
            ? null
            : DateTime(
              day.year,
              day.month,
              day.day,
              widget.value!.hour,
              widget.value!.minute,
            );
    final free = slots.where((s) => !_isFull(s)).toList();
    if (keep != null && free.any((s) => BookingSlots.sameSlot(s, keep))) {
      widget.onChanged(keep);
    } else if (free.isNotEmpty) {
      widget.onChanged(free.first);
    }
  }

  Future<void> _pickOtherDate() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate:
          _day.isBefore(BookingSlots.dateOnly(now))
              ? BookingSlots.dateOnly(now)
              : _day,
      firstDate: BookingSlots.dateOnly(now),
      lastDate: now.add(const Duration(days: 60)),
    );
    if (date == null || !mounted) return;
    _setDay(date);
  }

  String _format(String pattern, DateTime t) {
    try {
      return localDigits(DateFormat(pattern, context.locale.toString()).format(t));
    } catch (_) {
      return localDigits(DateFormat(pattern).format(t));
    }
  }

  @override
  Widget build(BuildContext context) {
    final today = BookingSlots.dateOnly(DateTime.now());
    final tomorrow = today.add(const Duration(days: 1));
    final isPreset =
        BookingSlots.sameDay(_day, today) ||
        BookingSlots.sameDay(_day, tomorrow);
    final slots = BookingSlots.forDay(_day);
    final chosen = widget.value;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _label('services.pick_date'.tr()),
        SizedBox(height: 8.h),
        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [
            if (_todayHasSlots)
              BookingChip(
                label: 'services.today'.tr(),
                selected: BookingSlots.sameDay(_day, today),
                onTap: () => _setDay(today),
              ),
            BookingChip(
              label: 'services.tomorrow'.tr(),
              selected: BookingSlots.sameDay(_day, tomorrow),
              onTap: () => _setDay(tomorrow),
            ),
            BookingChip(
              label:
                  isPreset
                      ? 'services.other_date'.tr()
                      : _format('EEE d MMM', _day),
              selected: !isPreset,
              onTap: _pickOtherDate,
            ),
          ],
        ),
        SizedBox(height: 16.h),
        _label('services.pick_time'.tr()),
        SizedBox(height: 8.h),
        if (slots.isEmpty)
          Text(
            'services.no_slots_today'.tr(),
            style: TextStyles.font12RegularGrey,
          )
        else
          LayoutBuilder(
            builder: (context, constraints) {
              const gap = 12.0;
              const columns = 3;
              final width =
                  (constraints.maxWidth - gap * (columns - 1)) / columns;
              return Wrap(
                spacing: gap,
                runSpacing: gap,
                children: [
                  for (final slot in slots)
                    SizedBox(
                      width: width,
                      child: BookingChip(
                        label: _format('jm', slot),
                        selected:
                            chosen != null &&
                            BookingSlots.sameSlot(chosen, slot),
                        fill: true,
                        // A full time stays visible so the gap is explained.
                        caption:
                            _isFull(slot) ? 'services.slot_full'.tr() : null,
                        onTap:
                            _isFull(slot) ? null : () => widget.onChanged(slot),
                      ),
                    ),
                ],
              );
            },
          ),
      ],
    );
  }

  Widget _label(String text) => Text(
    text,
    style: TextStyles.font14RegularGrey.copyWith(
      fontWeight: FontWeight.w600,
      color: Colors.black87,
    ),
  );
}

/// A choice in the booking sheet: now / schedule, a day, a time.
class BookingChip extends StatelessWidget {
  final String label;
  final bool selected;

  /// Null draws the chip as unavailable.
  final VoidCallback? onTap;
  final bool fill;

  /// A second, smaller line ("Full").
  final String? caption;

  const BookingChip({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
    this.fill = false,
    this.caption,
  });

  @override
  Widget build(BuildContext context) {
    final off = onTap == null;
    final color =
        off
            ? ColorsManager.hintColor
            : selected
            ? ColorsManager.mainColor
            : Colors.black87;
    return Semantics(
      button: true,
      selected: selected,
      enabled: !off,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10.r),
        child: Container(
          width: fill ? double.infinity : null,
          alignment: fill ? Alignment.center : null,
          padding: EdgeInsets.symmetric(
            vertical: caption == null ? 14 : 7,
            horizontal: 12,
          ),
          decoration: BoxDecoration(
            color:
                off
                    ? ColorsManager.canvas
                    : selected
                    ? ColorsManager.wash
                    : Colors.white,
            borderRadius: BorderRadius.circular(10.r),
            border: Border.all(
              color:
                  selected && !off
                      ? ColorsManager.mainColor
                      : ColorsManager.border,
              width: selected && !off ? 1.5 : 1,
            ),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                textAlign: TextAlign.center,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyles.font12RegularGrey.copyWith(
                  color: color,
                  fontWeight: FontWeight.w600,
                ),
              ),
              if (caption != null)
                Text(
                  caption!,
                  maxLines: 1,
                  style: TextStyles.font12RegularGrey.copyWith(
                    color: color,
                    fontSize: 10.sp,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A sheet with the day and time choices, for moving a booking. Returns the
/// chosen time, or null when dismissed.
///
/// [title] and [confirmLabel] are for a caller that does something else with
/// the time: asking our team for another free-inspection time is a request,
/// and its button must not say "Change time".
Future<DateTime?> showBookingTimeSheet(
  BuildContext context, {
  DateTime? initial,
  Set<DateTime>? fullSlots,
  String? title,
  String? confirmLabel,
}) {
  return showModalBottomSheet<DateTime>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
    ),
    builder: (_) => _BookingTimeSheet(
      initial: initial,
      fullSlots: fullSlots,
      title: title,
      confirmLabel: confirmLabel,
    ),
  );
}

class _BookingTimeSheet extends StatefulWidget {
  const _BookingTimeSheet({
    this.initial,
    this.fullSlots,
    this.title,
    this.confirmLabel,
  });
  final DateTime? initial;
  final Set<DateTime>? fullSlots;
  final String? title;
  final String? confirmLabel;

  @override
  State<_BookingTimeSheet> createState() => _BookingTimeSheetState();
}

class _BookingTimeSheetState extends State<_BookingTimeSheet> {
  late DateTime? _when = _stillBookable(widget.initial);

  /// A time that has already passed cannot be the starting choice.
  static DateTime? _stillBookable(DateTime? t) =>
      t != null && !t.isBefore(BookingSlots.earliest(DateTime.now()))
          ? t
          : null;

  @override
  Widget build(BuildContext context) {
    final unchanged =
        _when == null ||
        (widget.initial != null &&
            BookingSlots.sameSlot(_when!, widget.initial!));
    // The times scroll; the button stays in view under them.
    return Padding(
      padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 16.h),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  widget.title ?? 'services.change_time_title'.tr(),
                  style: TextStyles.font16RegularBlack.copyWith(
                    fontWeight: FontWeight.w700,
                    fontSize: 18.sp,
                  ),
                ),
              ),
              IconButton(
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.close),
              ),
            ],
          ),
          SizedBox(height: 8.h),
          Flexible(
            child: SingleChildScrollView(
              child: BookingTimePicker(
                value: _when,
                fullSlots: widget.fullSlots,
                onChanged: (when) => setState(() => _when = when),
              ),
            ),
          ),
          SizedBox(height: 14.h),
          SizedBox(
            height: 50.h,
            child: FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: ColorsManager.mainColor,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10.r),
                ),
              ),
              onPressed: unchanged ? null : () => Navigator.pop(context, _when),
              child: Text(
                widget.confirmLabel ?? 'services.change_time_confirm'.tr(),
                style: TextStyles.font14Medium.copyWith(color: Colors.white),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
