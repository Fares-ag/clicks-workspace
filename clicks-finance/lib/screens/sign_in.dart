import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/api.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../core/words.dart';
import '../widgets/ui.dart';

/// Once per phone: the email or phone and the password of the finance
/// website. The app then asks the server to keep this phone signed in, and
/// the PIN or fingerprint opens it from then on.
class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key});
  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final _login = TextEditingController();
  final _password = TextEditingController();
  String? _error;
  bool _busy = false;
  bool _show = false;

  @override
  void dispose() {
    _login.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _go() async {
    if (_busy) return;
    final w = context.w;
    if (_login.text.trim().isEmpty || _password.text.isEmpty) {
      setState(() => _error = w.typeLogin);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await context.session.signIn(_login.text, _password.text);
      TextInput.finishAutofillContext();
    } on ApiError catch (e) {
      if (!mounted) return;
      setState(() => _error = e.status == 401 ? w.badLogin : (e.status == 400 ? w.typeLogin : w.error(e)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final session = context.session;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
      child: Scaffold(
        backgroundColor: const Color(0xFF1E0505),
        body: Stack(
          fit: StackFit.expand,
          children: [
            // The brand's sign-in photo, as on the technician and business
            // apps: dark at the top for the logo, clear over the picture,
            // then deep red-black under the form.
            Image.asset('assets/images/login_bg.png', fit: BoxFit.cover, excludeFromSemantics: true),
            const DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [Color(0x59000000), Color(0x0D000000), Color(0x8C3C0A0A), Color(0xF51E0505), Color(0xFF1E0505)],
                  stops: [0, 0.2, 0.42, 0.66, 1],
                ),
              ),
            ),
            SafeArea(
              child: LayoutBuilder(
                builder: (context, box) => SingleChildScrollView(
                  child: ConstrainedBox(
                    constraints: BoxConstraints(minHeight: box.maxHeight),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [_brand(w, session.setLanguage), _form(w)],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// The white "Sanad RSA" logo with "Finance" under it, and the language.
  Widget _brand(Words w, Future<void> Function(String) setLanguage) => Padding(
    padding: const EdgeInsetsDirectional.fromSTEB(18, 22, 12, 40),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Align(alignment: AlignmentDirectional.centerStart, child: SanadLogo(height: 34)),
              const SizedBox(height: 6),
              Text(
                w.signInTitle,
                style: const TextStyle(fontSize: 31, fontWeight: FontWeight.w600, height: 1.15, color: Colors.white),
              ),
            ],
          ),
        ),
        TextButton(
          style: TextButton.styleFrom(
            foregroundColor: Colors.white,
            backgroundColor: Colors.white.withValues(alpha: 0.16),
            side: BorderSide(color: Colors.white.withValues(alpha: 0.32)),
            shape: const StadiumBorder(),
            minimumSize: const Size(48, 40),
            padding: const EdgeInsets.symmetric(horizontal: 14),
          ),
          onPressed: () => setLanguage(w.ar ? 'en' : 'ar'),
          child: Text(w.ar ? w.english : w.arabic),
        ),
      ],
    ),
  );

  Widget _form(Words w) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: Container(
            padding: const EdgeInsets.only(bottom: 4),
            decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Colors.white, width: 2))),
            child: Text(
              w.signIn,
              style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700, height: 1.2, color: Colors.white),
            ),
          ),
        ),
        const SizedBox(height: 12),
        Text(
          w.signInLede,
          style: TextStyle(fontSize: 14, height: 1.5, color: Colors.white.withValues(alpha: 0.88)),
        ),
        const SizedBox(height: 18),
        AutofillGroup(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(
                label: w.loginLabel,
                child: TextField(
                  key: const ValueKey('login'),
                  controller: _login,
                  keyboardType: TextInputType.emailAddress,
                  textDirection: TextDirection.ltr,
                  autofillHints: const [AutofillHints.username, AutofillHints.email, AutofillHints.telephoneNumber],
                  textInputAction: TextInputAction.next,
                  autocorrect: false,
                  decoration: InputDecoration(
                    hintText: w.loginHint,
                    prefixIcon: const Icon(Icons.person_outline_rounded, size: 20, color: Jy.g1),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Semantics(
                label: w.password,
                child: TextField(
                  key: const ValueKey('password'),
                  controller: _password,
                  obscureText: !_show,
                  textDirection: TextDirection.ltr,
                  autofillHints: const [AutofillHints.password],
                  onSubmitted: (_) => _go(),
                  decoration: InputDecoration(
                    hintText: w.password,
                    prefixIcon: const Icon(Icons.key_rounded, size: 20, color: Jy.g1),
                    suffixIcon: IconButton(
                      tooltip: _show ? w.hidePassword : w.showPassword,
                      icon: Icon(_show ? Icons.visibility_off_outlined : Icons.visibility_outlined, color: Jy.g1),
                      onPressed: () => setState(() => _show = !_show),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        if (_error != null) ...[const SizedBox(height: 12), NoteBox(_error!, tone: Tone.bad, icon: Icons.error_outline_rounded)],
        const SizedBox(height: 16),
        PrimaryButton(w.signIn, busy: _busy, onPressed: _go),
        const SizedBox(height: 12),
        Text(
          w.forgot,
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 13, color: Colors.white.withValues(alpha: 0.8), height: 1.5),
        ),
        const SizedBox(height: 14),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.lock_outline_rounded, size: 18, color: Colors.white.withValues(alpha: 0.72)),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                w.signInNote,
                style: TextStyle(fontSize: 12, height: 1.5, color: Colors.white.withValues(alpha: 0.72)),
              ),
            ),
          ],
        ),
      ],
    ),
  );
}
