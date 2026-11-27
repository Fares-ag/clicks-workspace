import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:intl/intl.dart';

/// Month calendar filter — opened from the Activities header calendar button.
class ActivityCalendarSheet extends StatefulWidget {
  const ActivityCalendarSheet({
    super.key,
    required this.initialMonth,
    required this.markedDays,
    required this.selectedDay,
    required this.onMonthChanged,
    required this.onDaySelected,
    required this.onClear,
  });

  final DateTime initialMonth;
  final Set<int> markedDays;
  final DateTime? selectedDay;
  final ValueChanged<DateTime> onMonthChanged;
  final ValueChanged<DateTime?> onDaySelected;
  final VoidCallback onClear;

  @override
  State<ActivityCalendarSheet> createState() => _ActivityCalendarSheetState();
}

class _ActivityCalendarSheetState extends State<ActivityCalendarSheet> {
  // Sunday first. One letter a day, so two days share a letter and the
  // letters cannot be looked up one by one: each language has its row.
  static const _weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  static const _weekdaysArabic = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
  late DateTime _month;

  @override
  void initState() {
    super.initState();
    _month = widget.initialMonth;
  }

  bool _sameDay(DateTime a, DateTime b) =>
      a.year == b.year && a.month == b.month && a.day == b.day;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final firstWeekday = DateTime(_month.year, _month.month, 1).weekday % 7;
    final daysInMonth = DateTime(_month.year, _month.month + 1, 0).day;
    final monthLabel = localDigits(DateFormat('MMMM yyyy').format(_month));

    return Padding(
      padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 24.h),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const SanadSheetHandle(),
          SizedBox(height: 8.h),
          Row(
            children: [
              // In Arabic the row runs right to left and both arrows turn
              // round by themselves: "earlier" stays first, pointing back.
              SanadIconButton(
                icon: Icons.chevron_left,
                onPressed: () {
                  setState(() {
                    _month = DateTime(_month.year, _month.month - 1);
                  });
                  widget.onMonthChanged(_month);
                },
              ),
              Expanded(
                child: Text(
                  monthLabel,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontFamily: 'Poppins',
                    fontSize: 15.sp,
                    fontWeight: FontWeight.w700,
                    color: SanadColors.ink,
                  ),
                ),
              ),
              SanadIconButton(
                icon: Icons.chevron_right,
                onPressed: () {
                  setState(() {
                    _month = DateTime(_month.year, _month.month + 1);
                  });
                  widget.onMonthChanged(_month);
                },
              ),
              if (widget.selectedDay != null)
                TextButton(
                  onPressed: () {
                    widget.onClear();
                    Navigator.pop(context);
                  },
                  child: Text(t('Clear')),
                ),
            ],
          ),
          Padding(
            padding: EdgeInsets.symmetric(vertical: 8.h),
            child: Row(
              children: (appIsArabic ? _weekdaysArabic : _weekdays)
                  .map(
                    (d) => Expanded(
                      child: Text(
                        d,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontFamily: 'Poppins',
                          fontSize: 12.sp,
                          color: SanadColors.muted,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: firstWeekday + daysInMonth,
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 7,
              childAspectRatio: 1.05,
            ),
            itemBuilder: (context, index) {
              if (index < firstWeekday) return const SizedBox.shrink();
              final day = index - firstWeekday + 1;
              final date = DateTime(_month.year, _month.month, day);
              final has = widget.markedDays.contains(day);
              final selected = widget.selectedDay != null &&
                  _sameDay(widget.selectedDay!, date);
              final isToday = _sameDay(date, now);
              return InkWell(
                borderRadius: BorderRadius.circular(SanadRadius.button.r),
                onTap: () {
                  widget.onDaySelected(selected ? null : date);
                  Navigator.pop(context);
                },
                child: Container(
                  margin: EdgeInsets.all(2.w),
                  decoration: BoxDecoration(
                    color: selected ? SanadColors.redWash : null,
                    border: selected
                        ? Border.all(color: SanadColors.redLine)
                        : isToday
                            ? Border.all(color: SanadColors.red, width: 1.2)
                            : null,
                    borderRadius: BorderRadius.circular(SanadRadius.button.r),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        localDigits('$day'),

                        style: TextStyle(
                          fontFamily: 'Poppins',
                          fontSize: 12.sp,
                          color: selected ? SanadColors.red : SanadColors.ink,
                          fontWeight:
                              selected || isToday ? FontWeight.bold : FontWeight.w500,
                        ),
                      ),
                      SizedBox(height: 3.h),
                      SizedBox(
                        width: 5.w,
                        height: 5.w,
                        child: has
                            ? Container(
                                decoration: const BoxDecoration(
                                  color: SanadColors.red,
                                  shape: BoxShape.circle,
                                ),
                              )
                            : null,
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }
}
