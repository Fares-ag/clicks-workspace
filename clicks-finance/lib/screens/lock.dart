import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:local_auth/local_auth.dart';

import '../core/config.dart';
import '../core/scope.dart';
import '../widgets/pin_pad.dart';
import '../widgets/ui.dart';

final _bio = LocalAuthentication();

Future<bool> bioAvailable() async {
  try {
    return await _bio.canCheckBiometrics && (await _bio.getAvailableBiometrics()).isNotEmpty;
  } catch (_) {
    return false;
  }
}

/// Signs out of this phone: alerts stop first, then everything is wiped.
Future<void> signOutHere(BuildContext context) async {
  final push = context.push;
  final desk = context.desk;
  await context.session.signOut(beforeWipe: push.forget);
  desk.clear();
}

/// After sign-in, once: a 4-digit PIN that opens the app (fingerprint or
/// face too, where the phone has them).
class SetPinScreen extends StatefulWidget {
  const SetPinScreen({super.key, this.change = false});

  /// From More: a new PIN for a phone that already has one.
  final bool change;
  @override
  State<SetPinScreen> createState() => _SetPinScreenState();
}

class _SetPinScreenState extends State<SetPinScreen> {
  String? _first;
  bool _mismatch = false;
  Key _boxes = UniqueKey();

  Future<void> _done(String pin) async {
    if (_first == null) {
      setState(() {
        _first = pin;
        _mismatch = false;
        _boxes = UniqueKey();
      });
      return;
    }
    if (pin != _first) {
      HapticFeedback.heavyImpact();
      setState(() {
        _first = null;
        _mismatch = true;
        _boxes = UniqueKey();
      });
      return;
    }
    final w = context.w;
    await context.session.setPin(pin);
    if (widget.change && mounted) {
      toast(context, w.newPinSaved);
      Navigator.of(context).pop(true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return PinPad(
      key: _boxes,
      title: _first == null ? w.choosePin : w.againPin,
      text: w.pinText,
      error: _mismatch ? w.pinMismatch : null,
      onDone: _done,
      footer: widget.change
          ? TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(w.keepOldPin))
          : TextButton(onPressed: () => signOutHere(context), child: Text(w.signOut)),
    );
  }
}

class LockScreen extends StatefulWidget {
  const LockScreen({super.key});
  @override
  State<LockScreen> createState() => _LockScreenState();
}

class _LockScreenState extends State<LockScreen> {
  bool _wrong = false;
  bool _bioReady = false;
  int _tries = 0;
  Key _boxes = UniqueKey();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _tryBio());
  }

  Future<void> _tryBio() async {
    if (!mounted) return;
    final session = context.session;
    final reason = context.w.bioReason;
    if (!session.biometrics) return;
    final ok = await bioAvailable();
    if (!mounted) return;
    setState(() => _bioReady = ok);
    if (!ok) return;
    try {
      final passed = await _bio.authenticate(
        localizedReason: reason,
        options: const AuthenticationOptions(biometricOnly: true, stickyAuth: true),
      );
      if (passed) session.unlock();
    } catch (_) {
      /* the PIN still works */
    }
  }

  Future<void> _pin(String pin) async {
    final ok = await context.session.checkPin(pin);
    if (ok || !mounted) return;
    HapticFeedback.heavyImpact();
    _tries++;
    if (_tries >= Config.pinTries) {
      // Five wrong PINs: the phone is signed out and everything wiped.
      await signOutHere(context);
      return;
    }
    setState(() {
      _wrong = true;
      _boxes = UniqueKey();
    });
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final name = AppScope.of(context).session.user?.name ?? '';
    return PinPad(
      key: _boxes,
      title: w.locked,
      text: w.signedInAs(name),
      error: _wrong ? w.wrongPin(Config.pinTries - _tries) : null,
      onDone: _pin,
      onFingerprint: _bioReady ? _tryBio : null,
      footer: TextButton(onPressed: () => signOutHere(context), child: Text(w.signOutPhone)),
    );
  }
}
