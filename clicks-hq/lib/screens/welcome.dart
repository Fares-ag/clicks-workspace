import 'package:flutter/material.dart';

import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';

/// First run: what pushes are for, then the phone's own question.
class WelcomeScreen extends StatefulWidget {
  const WelcomeScreen({super.key});
  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen> {
  bool _busy = false;

  Future<void> _allow() async {
    setState(() => _busy = true);
    final push = context.push;
    final session = context.session;
    final ok = await push.enable();
    if (!mounted) return;
    if (!ok) {
      toast(
        context,
        push.available
            ? 'Notifications stay off. You can switch them on in Settings.'
            : 'This build has no push settings yet. Alerts still show in the app.',
      );
    }
    await session.setWelcomed();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(22, 40, 22, 16),
                children: [
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Container(
                      width: 58,
                      height: 58,
                      decoration: BoxDecoration(color: Hq.redTint, borderRadius: BorderRadius.circular(18)),
                      child: const Icon(Icons.notifications_active_outlined, color: Hq.red, size: 30),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text('Know the moment something needs you', style: t.headlineMedium?.copyWith(height: 1.15)),
                  const SizedBox(height: 8),
                  Text(
                    'QTree HQ can tap you on the shoulder. Choose what reaches you in Settings at any time.',
                    style: t.bodyMedium?.copyWith(color: Hq.dim, fontSize: 15),
                  ),
                  const SizedBox(height: 20),
                  const _Item(
                    Icons.warning_amber_rounded,
                    Tone.bad,
                    'Urgent, straight away',
                    'An SOS waiting, no technician online, a country far below its usual day.',
                  ),
                  const SizedBox(height: 10),
                  const _Item(
                    Icons.schedule_rounded,
                    Tone.warn,
                    'Things to look at, every 30 minutes',
                    'Slow to assign or arrive, prices outside their limits, complaints waiting.',
                  ),
                  const SizedBox(height: 10),
                  const _Item(Icons.wb_twilight_rounded, Tone.info, 'Morning summary at 08:00', 'Yesterday in every country, in one notice.'),
                  const SizedBox(height: 16),
                  Text(
                    'Notices name the country and what happened. They never show customer names, phone numbers or places on your lock screen.',
                    style: t.bodySmall,
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 8, 22, 18),
              child: Column(
                children: [
                  FilledButton(onPressed: _busy ? null : _allow, child: const Text('Allow notifications')),
                  const SizedBox(height: 10),
                  OutlinedButton(onPressed: _busy ? null : () => context.session.setWelcomed(), child: const Text('Not now')),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Item extends StatelessWidget {
  const _Item(this.icon, this.tone, this.title, this.text);
  final IconData icon;
  final Tone tone;
  final String title, text;

  @override
  Widget build(BuildContext context) => Box(
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 42,
          height: 42,
          decoration: BoxDecoration(color: toneTint(tone), borderRadius: BorderRadius.circular(13)),
          child: Icon(icon, color: toneInk(tone), size: 22),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
              const SizedBox(height: 3),
              Text(text, style: const TextStyle(fontSize: 13.5, color: Hq.dim, height: 1.4)),
            ],
          ),
        ),
      ],
    ),
  );
}
