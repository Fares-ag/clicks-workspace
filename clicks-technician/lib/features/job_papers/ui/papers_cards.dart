import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/paper_models.dart';
import '../logic/papers_center.dart';
import '../logic/papers_events.dart';
import 'papers_parts.dart';

String _jobsToSubmit(int count) => count == 1
    ? t('1 job to submit')
    : t('{count} jobs to submit', {'count': count});

/// Home: "4 jobs to submit". Not there when there is nothing to do.
class PapersHomeCard extends StatelessWidget {
  const PapersHomeCard({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: PapersCenter.instance,
      builder: (context, _) {
        final s = PapersCenter.instance.summary;
        if (!s.enabled) return const SizedBox.shrink();
        final String title;
        final String under;
        var tab = PapersTab.toSubmit;
        if (s.sentBack > 0) {
          title = s.sentBack == 1
              ? t('1 photo to take again')
              : t('{count} photos to take again', {'count': s.sentBack});
          under = s.toSubmit > 0
              ? _jobsToSubmit(s.toSubmit)
              : t('Finance sent it back');
          tab = PapersTab.sentBack;
        } else if (s.toSubmit > 0) {
          title = _jobsToSubmit(s.toSubmit);
          under = s.oldest == null
              ? t('Photos of the papers')
              : t('Oldest is from {day}', {'day': paperDay(s.oldest)});
        } else if (s.questions > 0) {
          title = t('Finance has a question');
          under = t('About your job card book');
        } else {
          return const SizedBox.shrink();
        }
        return Padding(
          padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 12.h),
          child: Material(
            color: Colors.white,
            borderRadius: BorderRadius.circular(SanadRadius.card.r),
            child: InkWell(
              borderRadius: BorderRadius.circular(SanadRadius.card.r),
              onTap: () => PapersEvents.openList?.call(tab),
              child: Padding(
                padding: EdgeInsets.all(13.w),
                child: Row(
                  children: [
                    Container(
                      width: 44.r,
                      height: 44.r,
                      decoration: BoxDecoration(
                        color: SanadColors.amberBg,
                        borderRadius:
                            BorderRadius.circular(SanadRadius.button.r),
                      ),
                      child: Icon(Icons.receipt_long_outlined,
                          size: 23.r, color: SanadColors.amber),
                    ),
                    SizedBox(width: 12.w),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(title,
                              style: papersText(14.5, SanadColors.ink,
                                  weight: FontWeight.w600, height: 1.4)),
                          Text(under,
                              style: papersText(12.5, SanadColors.muted,
                                  height: 1.4)),
                        ],
                      ),
                    ),
                    Icon(Icons.chevron_right_rounded,
                        size: 24.r, color: SanadColors.ink),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Activity: the way to "Submit jobs", there also when nothing is due (for
/// a van receipt, or to look at what was sent).
class PapersActivityRow extends StatelessWidget {
  const PapersActivityRow({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: PapersCenter.instance,
      builder: (context, _) {
        final s = PapersCenter.instance.summary;
        if (!s.enabled) return const SizedBox.shrink();
        return Padding(
          padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 12.h),
          child: SanadCard(
            color: SanadColors.redWash,
            borderColor: SanadColors.redLine,
            onTap: () => PapersEvents.openList?.call(
                s.toSubmit == 0 && s.sentBack > 0
                    ? PapersTab.sentBack
                    : PapersTab.toSubmit),
            child: Row(
              children: [
                Icon(Icons.receipt_long_outlined,
                    size: 23.r, color: SanadColors.red),
                SizedBox(width: 12.w),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(t('Submit jobs'),
                          style: papersText(15, SanadColors.ink,
                              weight: FontWeight.w700, height: 1.4)),
                      Text(
                        s.toSubmit > 0
                            ? _jobsToSubmit(s.toSubmit)
                            : t('Photos of the papers, van receipts'),
                        style:
                            papersText(12.5, SanadColors.muted, height: 1.4),
                      ),
                    ],
                  ),
                ),
                if (s.sentBack > 0)
                  SanadPill(
                      t('Sent back {count}', {'count': s.sentBack}),
                      tone: SanadTone.danger),
                Icon(Icons.chevron_right_rounded,
                    size: 24.r, color: SanadColors.red),
              ],
            ),
          ),
        );
      },
    );
  }
}
