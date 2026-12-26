import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/papers_api.dart';
import '../logic/papers_center.dart';
import 'papers_parts.dart';

/// A number in the job card book that never came in: finance asks what
/// happened to it, and the technician taps one answer.
class SkippedNumberScreen extends StatefulWidget {
  const SkippedNumberScreen({super.key, required this.number});

  final int number;

  static Route<void> route(int number) => MaterialPageRoute<void>(
        settings: RouteSettings(name: 'job-card-number/$number'),
        builder: (_) => SkippedNumberScreen(number: number),
      );

  @override
  State<SkippedNumberScreen> createState() => _SkippedNumberScreenState();
}

class _SkippedNumberScreenState extends State<SkippedNumberScreen> {
  bool _sending = false;

  Future<void> _answer(String answer) async {
    if (_sending) return;
    setState(() => _sending = true);
    final result = await PapersApi.answerQuestion(widget.number, answer);
    if (!mounted) return;
    setState(() => _sending = false);
    if (!result.ok && result.code != 'NOT_FOUND') {
      AppSnackBars.errorSnackBar(result.message);
      return;
    }
    AppSnackBars.successSnackBar(t('Thank you. Finance has your answer.'));
    // ignore: discarded_futures
    PapersCenter.instance.refresh();
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return PapersPageFrame(
      title: t('Job card {number}', {'number': widget.number}),
      children: [
        BigQuestion(
          t('What happened to job card {number}?', {'number': widget.number}),
          under: t('Finance never got this number.'),
        ),
        if (_sending)
          Padding(
            padding: EdgeInsets.only(bottom: 14.h),
            child: const LinearProgressIndicator(color: SanadColors.red),
          ),
        for (final (value, icon, label) in [
          ('spoiled', Icons.edit_off_outlined, t('I wrote it wrong')),
          ('free_inspection', Icons.search_rounded, t('Free inspection')),
          ('cancelled', Icons.close_rounded, t('The job was cancelled')),
          ('lost', Icons.help_outline_rounded, t('I lost it')),
          ('other_job', Icons.content_copy_rounded, t('I used it for another job')),
        ])
          BigChoice(
            icon: icon,
            label: label,
            height: 84,
            onTap: () => _answer(value),
          ),
      ],
    );
  }
}
