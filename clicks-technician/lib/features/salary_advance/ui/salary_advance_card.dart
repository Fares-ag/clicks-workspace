import 'dart:async';

import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_events.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_parts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/salary_advance.dart';
import 'salary_advance_screen.dart';

/// Earnings, right under Money requests. Not there where the office has not
/// switched salary advances on.
class SalaryAdvanceCard extends StatefulWidget {
  const SalaryAdvanceCard({
    super.key,
    this.visible = true,
    this.refreshTick = 0,
  });

  final bool visible;
  final int refreshTick;

  @override
  State<SalaryAdvanceCard> createState() => _SalaryAdvanceCardState();
}

class _SalaryAdvanceCardState extends State<SalaryAdvanceCard> {
  SalaryAdvanceState? _state;
  StreamSubscription<void>? _news;

  @override
  void initState() {
    super.initState();
    _news = PapersEvents.advanceUpdates.listen((_) => _load());
    if (widget.visible) _load();
  }

  @override
  void didUpdateWidget(covariant SalaryAdvanceCard old) {
    super.didUpdateWidget(old);
    if ((widget.visible && !old.visible) ||
        widget.refreshTick != old.refreshTick) {
      _load();
    }
  }

  @override
  void dispose() {
    unawaited(_news?.cancel());
    super.dispose();
  }

  Future<void> _load() async {
    final answer = await SalaryAdvanceApi.load();
    if (!mounted) return;
    if (answer.ok) {
      setState(() => _state = answer.value);
    } else if (!answer.offline) {
      setState(() => _state = null);
    }
  }

  Future<void> _go({bool ask = false}) async {
    await Navigator.of(context).push(SalaryAdvanceScreen.route(ask: ask));
    if (mounted) unawaited(_load());
  }

  @override
  Widget build(BuildContext context) {
    final state = _state;
    if (state == null || !state.enabled) return const SizedBox.shrink();
    final shown = state.shown;
    final String under;
    Widget? pill;
    switch (shown?.phase) {
      case AdvancePhase.waiting:
        under = moneyAmount(shown!.amount, state.currency);
        pill = SanadPill(t('Waiting'), tone: SanadTone.amber);
      case AdvancePhase.approved:
        under = moneyAmount(shown!.approvedAmount, state.currency);
        pill = SanadPill(t('Approved'), tone: SanadTone.green);
      case AdvancePhase.sent:
        under = moneyAmount(shown!.approvedAmount, state.currency);
        pill = SanadPill(t('Money sent'), tone: SanadTone.green);
      case AdvancePhase.payingBack:
        under = t('{amount} left to pay back',
            {'amount': moneyAmount(shown!.left, state.currency)});
      case AdvancePhase.refused:
        under = moneyAmount(shown!.amount, state.currency);
        pill = SanadPill(t('Not approved'), tone: SanadTone.danger);
      case AdvancePhase.over || null:
        under = t('Part of your own salary, early');
    }
    final asking = shown == null;
    return Padding(
      padding: EdgeInsets.only(top: 12.h),
      child: SanadCard(
        color: SanadColors.redWash,
        borderColor: SanadColors.redLine,
        onTap: () => unawaited(_go()),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 40.r,
                  height: 40.r,
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(SanadRadius.button.r),
                  ),
                  child: Icon(Icons.description_outlined,
                      color: SanadColors.red, size: 20.r),
                ),
                SizedBox(width: 12.w),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(t('Salary advance'),
                          style: moneyText(15, SanadColors.ink,
                              weight: FontWeight.w700)),
                      Text(under, style: moneyText(12, SanadColors.muted)),
                    ],
                  ),
                ),
                if (pill != null) ...[SizedBox(width: 8.w), pill],
                if (!asking)
                  Icon(Icons.chevron_right_rounded,
                      size: 22.r, color: SanadColors.red),
              ],
            ),
            if (asking) ...[
              SizedBox(height: 12.h),
              SizedBox(
                height: 40.h,
                child: ElevatedButton.icon(
                  onPressed: () => unawaited(_go(ask: true)),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: SanadColors.red,
                    foregroundColor: Colors.white,
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius:
                          BorderRadius.circular(SanadRadius.button.r),
                    ),
                  ),
                  icon: Icon(Icons.add_rounded, size: 18.r),
                  label: Text(t('Ask for an advance'),
                      style: moneyText(14, Colors.white,
                          weight: FontWeight.w600)),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
