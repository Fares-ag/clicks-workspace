import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';

import '../core/format.dart';
import '../core/live.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';

/// Yesterday in every country: the same text as the morning e-mail.
class SummaryScreen extends StatelessWidget {
  const SummaryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Morning summary',
      keepAs: 'digest',
      load: (api) => api.get('/super/insights/digest'),
      builder: (context, data, state) {
        final d = data.map;
        final total = d['total'].map;
        final alerts = d['alerts'].map;
        final text = d['text'].str();
        // The first line repeats the title; the rest are paragraphs.
        final paragraphs = text.split(RegExp(r'\n\s*\n')).map((p) => p.trim()).where((p) => p.isNotEmpty).skip(1).toList();
        return HqPage(
          kicker: F.day(d['day']),
          title: 'Morning summary',
          onRefresh: refreshOf(state),
          actions: [
            IconBox(
              icon: Icons.ios_share_rounded,
              label: 'Share as text',
              onTap: () => SharePlus.instance.share(ShareParams(text: text, subject: d['subject'].str())),
            ),
          ],
          children: [
            if (total.isNotEmpty)
              HeroTile(
                label: 'Yesterday, all countries',
                text: '${F.usd(total['revenue_usd'])} · ${F.num(total['jobs'])} jobs',
                sub: '${F.num(total['completed'])} completed',
              ),
            if (asInt(alerts['total']) > 0)
              Note(
                'Now: ${[if (asInt(alerts['urgent']) > 0) '${asInt(alerts['urgent'])} urgent', if (asInt(alerts['warning']) > 0) '${asInt(alerts['warning'])} to look at', if (asInt(alerts['note']) > 0) '${asInt(alerts['note'])} for information'].join(', ')}.',
                tone: asInt(alerts['urgent']) > 0 ? Tone.bad : Tone.warn,
                icon: Icons.warning_amber_rounded,
              ),
            for (final p in paragraphs)
              Box(
                child: Text(p, style: const TextStyle(fontSize: 14.5, height: 1.55, color: Hq.body)),
              ),
          ],
        );
      },
    );
  }
}
