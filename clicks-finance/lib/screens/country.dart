import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/motion.dart';
import '../core/scope.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'lock.dart';

/// Works on another of the person's countries: whatever is open closes, the
/// figures of the last country are cleared, and the tabs open again for the
/// new one (the gate gives each country its own tabs).
Future<void> switchCountry(BuildContext context, String code) async {
  final session = context.session;
  final desk = context.desk;
  if (code == session.chosen) return;
  Navigator.of(context).popUntil((r) => r.isFirst);
  desk.clear();
  await session.chooseCountry(code);
}

/// A country's two letters in a circle: Sanad red on its light tint, or
/// [onRed] red on white.
class CountryMark extends StatelessWidget {
  const CountryMark(this.code, {super.key, this.onRed = false, this.size = 40});
  final String code;
  final bool onRed;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: BoxDecoration(color: onRed ? Colors.white : Jy.soft, shape: BoxShape.circle),
    child: ExcludeSemantics(
      child: Text(
        code,
        textDirection: TextDirection.ltr,
        style: TextStyle(fontSize: size * 0.34, fontWeight: FontWeight.w700, color: Jy.red, height: 1.1),
      ),
    ),
  );
}

/// After sign-in, for a login that keeps the books of several countries:
/// which one to work on (each with the person's role there). Asked again
/// when head office takes the chosen country off the login. Drawn like the
/// PIN screens that follow it.
class CountryScreen extends StatefulWidget {
  const CountryScreen({super.key});
  @override
  State<CountryScreen> createState() => _CountryScreenState();
}

class _CountryScreenState extends State<CountryScreen> {
  String? _busy;

  Future<void> _pick(String code) async {
    if (_busy != null) return;
    HapticFeedback.selectionClick();
    setState(() => _busy = code);
    final desk = context.desk;
    desk.clear();
    await context.session.chooseCountry(code);
    if (mounted) setState(() => _busy = null);
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final session = AppScope.of(context).session;
    final pad = MediaQuery.paddingOf(context);
    final gone = session.refused;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: Scaffold(
        backgroundColor: Jy.redDark,
        body: DecoratedBox(
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [Color(0xFF981F1F), Color(0xFF741818), Color(0xFF5C1515)],
            ),
          ),
          child: ListView(
            padding: EdgeInsets.fromLTRB(24, pad.top + 40, 24, pad.bottom + 16),
            children: [
              const Center(child: SanadLogo(height: 30)),
              const SizedBox(height: 26),
              Semantics(
                header: true,
                child: Text(
                  w.whichCountry,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700, height: 1.3, color: Colors.white),
                ),
              ),
              const SizedBox(height: 8),
              Text(
                w.whichCountryText,
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 14, height: 1.5, color: Colors.white.withValues(alpha: 0.86)),
              ),
              if (gone != null) ...[
                const SizedBox(height: 18),
                NoteBox(w.countryGone(gone.name(w.ar)), tone: Tone.amber, icon: Icons.info_outline_rounded),
              ],
              const SizedBox(height: 26),
              for (final m in session.markets) ...[
                _CountryButton(market: m, busy: _busy == m.code, onTap: _busy == null ? () => _pick(m.code) : null),
                const SizedBox(height: 10),
              ],
              const SizedBox(height: 8),
              Center(
                child: TextButton(
                  style: TextButton.styleFrom(foregroundColor: Colors.white, minimumSize: const Size(48, 44)),
                  onPressed: () => signOutHere(context),
                  child: Text(w.signOut),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// One country on the red: its letters, its name, and the person's role and
/// the currency there.
class _CountryButton extends StatelessWidget {
  const _CountryButton({required this.market, required this.busy, required this.onTap});
  final Market market;
  final bool busy;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final radius = BorderRadius.circular(Jy.radius);
    return Semantics(
      button: true,
      label: '${market.name(w.ar)}, ${w.role(market.role)}',
      excludeSemantics: true,
      child: PressScale(
        enabled: onTap != null,
        child: Material(
          color: Colors.white.withValues(alpha: 0.14),
          shape: RoundedRectangleBorder(
            borderRadius: radius,
            side: BorderSide(color: Colors.white.withValues(alpha: 0.28)),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            key: ValueKey('country-${market.code}'),
            onTap: onTap,
            splashColor: Colors.white24,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Row(
                children: [
                  CountryMark(market.code, onRed: true, size: 44),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          market.name(w.ar),
                          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Colors.white),
                        ),
                        Text(
                          w.roleThere(market.role, market.currency),
                          style: TextStyle(fontSize: 13, height: 1.4, color: Colors.white.withValues(alpha: 0.82)),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  busy ? const Spinner(size: 20) : Icon(forwardChevron(context), color: Colors.white.withValues(alpha: 0.8)),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
