import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/scope.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/code.dart';
import '../widgets/ui.dart';

/// Email and password, then the authenticator code and, when the server asks
/// for it, a new password. The same steps as the head office website.
class SignInFlow extends StatefulWidget {
  const SignInFlow({super.key});
  @override
  State<SignInFlow> createState() => _SignInFlowState();
}

class _SignInFlowState extends State<SignInFlow> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _newPassword = TextEditingController();
  final _code = TextEditingController();
  SignInStep? _step; // null = email and password
  String? _error;
  bool _busy = false;
  bool _show = false;

  @override
  void dispose() {
    for (final c in [_email, _password, _newPassword, _code]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _go() async {
    if (_busy) return;
    final email = _email.text.trim();
    if (email.isEmpty || _password.text.isEmpty) {
      setState(() => _error = 'Type your email and password.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final next = await context.session.signIn(
        email,
        _password.text,
        code: _step == null ? null : _code.text,
        newPassword: _step == SignInStep.newPassword ? _newPassword.text : null,
      );
      if (!mounted) return;
      if (next != SignInStep.done) {
        setState(() => _step = next);
      }
    } on ApiError catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        if (e.step == 'two_step') {
          _step = SignInStep.code;
          _code.clear();
        } else if (e.step == 'new_password') {
          _step = SignInStep.newPassword;
        }
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        top: _step != null,
        child: AnimatedSwitcher(
          duration: const Duration(milliseconds: 280),
          child: switch (_step) {
            null => _credentials(t),
            SignInStep.code => _codeStep(t),
            _ => _newPasswordStep(t),
          },
        ),
      ),
    );
  }

  Widget _errorLine() => _error == null
      ? const SizedBox.shrink()
      : Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Note(_error!, tone: Tone.bad, icon: Icons.error_outline_rounded),
        );

  Widget _credentials(TextTheme t) {
    final top = MediaQuery.paddingOf(context).top;
    return ListView(
      key: const ValueKey('cred'),
      padding: EdgeInsets.zero,
      children: [
        Container(
          decoration: const BoxDecoration(gradient: Hq.headerGradient),
          clipBehavior: Clip.hardEdge,
          child: Stack(
            children: [
              Positioned(
                right: -70,
                top: top + 26,
                child: Transform.rotate(angle: 0.62, child: Image.asset('assets/images/tape.png', width: 300, height: 13, fit: BoxFit.cover)),
              ),
              Positioned(
                left: -90,
                bottom: 30,
                child: Transform.rotate(angle: 0.62, child: Image.asset('assets/images/tape.png', width: 220, height: 13, fit: BoxFit.cover)),
              ),
              Column(
                children: [
                  SizedBox(height: top + 52),
                  Image.asset('assets/images/qtree-white.png', height: 104, filterQuality: FilterQuality.high),
                  const SizedBox(height: 18),
                  Text(Config.appName, textAlign: TextAlign.center, style: t.headlineMedium?.copyWith(fontSize: 32, color: Colors.white, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 4),
                  Text(
                    'Sanad RSA head office.\nEvery country, in your pocket.',
                    textAlign: TextAlign.center,
                    style: t.bodyMedium?.copyWith(color: const Color(0xFFCFC7B0), fontSize: 16),
                  ),
                  const SizedBox(height: 40),
                  Container(
                    height: 28,
                    decoration: const BoxDecoration(color: Colors.white, borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
                  ),
                ],
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(28, 6, 28, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
        AutofillGroup(
          child: Column(
            children: [
              TextField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.username, AutofillHints.email],
                textInputAction: TextInputAction.next,
                decoration: const InputDecoration(labelText: 'Email', prefixIcon: Icon(Icons.mail_outline_rounded)),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _password,
                obscureText: !_show,
                autofillHints: const [AutofillHints.password],
                onSubmitted: (_) => _go(),
                decoration: InputDecoration(
                  labelText: 'Password',
                  prefixIcon: const Icon(Icons.lock_outline_rounded),
                  suffixIcon: IconButton(
                    tooltip: _show ? 'Hide password' : 'Show password',
                    icon: Icon(_show ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                    onPressed: () => setState(() => _show = !_show),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        _errorLine(),
        const SizedBox(height: 14),
        FilledButton(onPressed: _busy ? null : _go, child: _busy ? const _Spinner() : const Text('Sign in')),
        const SizedBox(height: 12),
        Center(
          child: TextButton(
            onPressed: () => openOutside(context, '${Config.headOfficeWebsite}/login'),
            child: const Text('Forgot your password? Reset it on the website'),
          ),
        ),
        const SizedBox(height: 30),
        Center(child: Image.asset('assets/images/sanad-qatar-navy.png', height: 40, filterQuality: FilterQuality.high)),
        const SizedBox(height: 12),
        Text('For Super Admins only. Other accounts work in their own country\'s admin website.', textAlign: TextAlign.center, style: t.bodySmall),
            ],
          ),
        ),
      ],
    );
  }

  Widget _back() => Align(
    alignment: Alignment.centerLeft,
    child: IconBox(
      icon: Icons.arrow_back_rounded,
      label: 'Back',
      onTap: () => setState(() {
        _step = null;
        _error = null;
        _code.clear();
      }),
    ),
  );

  Widget _codeStep(TextTheme t) {
    return ListView(
      key: const ValueKey('code'),
      padding: const EdgeInsets.fromLTRB(24, 16, 24, 28),
      children: [
        _back(),
        const SizedBox(height: 22),
        _StepIcon(icon: Icons.phonelink_lock_rounded),
        const SizedBox(height: 14),
        Text('Enter your code', style: t.headlineSmall),
        const SizedBox(height: 6),
        Text(
          'Open your authenticator app and type the six-digit code for Sanad RSA head office.',
          style: t.bodyMedium?.copyWith(color: Hq.dim, fontSize: 15),
        ),
        const SizedBox(height: 24),
        CodeBoxes(controller: _code, error: _error != null, onDone: (_) => _go()),
        const SizedBox(height: 12),
        _errorLine(),
        const SizedBox(height: 16),
        FilledButton(onPressed: _busy ? null : _go, child: _busy ? const _Spinner() : const Text('Continue')),
        const SizedBox(height: 16),
        Text(
          'Lost the phone with your authenticator? Another Super Admin can reset your two-step from People.',
          textAlign: TextAlign.center,
          style: t.bodySmall,
        ),
      ],
    );
  }

  Widget _newPasswordStep(TextTheme t) {
    return ListView(
      key: const ValueKey('newpw'),
      padding: const EdgeInsets.fromLTRB(24, 16, 24, 28),
      children: [
        _back(),
        const SizedBox(height: 22),
        _StepIcon(icon: Icons.password_rounded),
        const SizedBox(height: 14),
        Text('Choose a new password', style: t.headlineSmall),
        const SizedBox(height: 6),
        Text(
          'Head office asked for a new password on this account before it is used again.',
          style: t.bodyMedium?.copyWith(color: Hq.dim, fontSize: 15),
        ),
        const SizedBox(height: 22),
        TextField(
          controller: _newPassword,
          obscureText: true,
          autofillHints: const [AutofillHints.newPassword],
          onSubmitted: (_) => _go(),
          decoration: const InputDecoration(labelText: 'New password', helperText: 'At least 10 characters, letters and a number, not the old one.'),
        ),
        const SizedBox(height: 12),
        _errorLine(),
        const SizedBox(height: 16),
        FilledButton(onPressed: _busy ? null : _go, child: _busy ? const _Spinner() : const Text('Save and sign in')),
      ],
    );
  }
}

class _StepIcon extends StatelessWidget {
  const _StepIcon({required this.icon});
  final IconData icon;
  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.centerLeft,
    child: Container(
      width: 56,
      height: 56,
      decoration: BoxDecoration(color: Hq.redTint, borderRadius: BorderRadius.circular(16)),
      child: Icon(icon, color: Hq.red, size: 28),
    ),
  );
}

class _Spinner extends StatelessWidget {
  const _Spinner();
  @override
  Widget build(BuildContext context) =>
      const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.6, color: Colors.white));
}
