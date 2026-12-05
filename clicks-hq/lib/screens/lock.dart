import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:local_auth/local_auth.dart';

import '../core/scope.dart';
import '../widgets/pin_pad.dart';
import '../widgets/ui.dart';

final _bio = LocalAuthentication();

Future<bool> _bioAvailable() async {
  try {
    return await _bio.canCheckBiometrics && (await _bio.getAvailableBiometrics()).isNotEmpty;
  } catch (_) {
    return false;
  }
}

/// After sign-in, once: a six-digit PIN that opens the app (fingerprint or
/// face too, where the phone has them).
class SetPinScreen extends StatefulWidget {
  const SetPinScreen({super.key, this.change = false});

  /// From Settings: a new PIN for a phone that already has one.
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
    await context.session.setPin(pin);
    if (widget.change && mounted) {
      toast(context, 'New PIN saved.');
      Navigator.of(context).pop(true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return PinPad(
      key: _boxes,
      title: _first == null ? 'Choose a PIN for this phone' : 'Type it once more',
      text: 'QTree HQ locks after 5 minutes away. The PIN, or your fingerprint, opens it again.',
      error: _mismatch ? 'The two PINs were not the same. Choose one again.' : null,
      onDone: _done,
      footer: widget.change
          ? TextButton(onPressed: () => Navigator.of(context).pop(false), child: const Text('Keep the old PIN'))
          : TextButton(
              onPressed: () => context.session.signOut(beforeWipe: context.push.forget),
              child: const Text('Sign out'),
            ),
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
    final session = context.session;
    if (!session.biometrics) return;
    final ok = await _bioAvailable();
    if (!mounted) return;
    setState(() => _bioReady = ok);
    if (!ok) return;
    try {
      final passed = await _bio.authenticate(
        localizedReason: 'Open QTree HQ',
        options: const AuthenticationOptions(biometricOnly: true, stickyAuth: true),
      );
      if (passed) session.unlock();
    } catch (_) {
      /* the PIN still works */
    }
  }

  Future<void> _pin(String pin) async {
    final session = context.session;
    final ok = await session.checkPin(pin);
    if (ok || !mounted) return;
    HapticFeedback.heavyImpact();
    _tries++;
    if (_tries >= 5) {
      // Five wrong PINs: the phone is signed out and the saved figures wiped.
      await session.signOut(beforeWipe: context.push.forget);
      return;
    }
    setState(() {
      _wrong = true;
      _boxes = UniqueKey();
    });
  }

  @override
  Widget build(BuildContext context) {
    final name = AppScope.of(context).session.user?.name ?? 'Head Office';
    return PinPad(
      key: _boxes,
      title: 'QTree HQ is locked',
      text: 'Signed in as $name.',
      error: _wrong ? 'That PIN is not right. ${5 - _tries} ${5 - _tries == 1 ? 'try' : 'tries'} left before this phone is signed out.' : null,
      onDone: _pin,
      onFingerprint: _bioReady ? _tryBio : null,
      footer: TextButton(
        onPressed: () => context.session.signOut(beforeWipe: context.push.forget),
        child: const Text('Sign out of this phone'),
      ),
    );
  }
}
