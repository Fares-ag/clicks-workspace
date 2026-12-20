import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../core/auth/staff_countries.dart';
import '../../core/components/primary_button.dart';
import '../../core/helper/assets_manager.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../country/country_session.dart';
import 'login_cubit.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  final _newPassword = TextEditingController();
  final _confirm = TextEditingController();
  bool _hide = true;
  String? _localError;

  @override
  void dispose() {
    for (final c in [_email, _password, _code, _newPassword, _confirm]) {
      c.dispose();
    }
    super.dispose();
  }

  /// The server's rule (10+ characters, letters and a digit), checked here
  /// first so the dispatcher sees it at once.
  static String? passwordProblem(String p) {
    if (p.length < 10) return 'Use at least 10 characters';
    if (!RegExp(r'[A-Za-z]').hasMatch(p) || !RegExp(r'\d').hasMatch(p)) {
      return 'Use letters and at least one digit';
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (_) => LoginCubit(),
      child: BlocConsumer<LoginCubit, LoginState>(
        listener: (context, state) async {
          if (state is LoginSuccess) {
            // Several countries: "Which country?" first. One: straight in,
            // with the role there (and the live session for dispatch roles).
            if (StaffCountries.needsPick()) {
              Navigator.of(
                context,
              ).pushNamedAndRemoveUntil(Routes.chooseCountry, (_) => false);
              return;
            }
            await CountrySession.instance.enterApp();
          }
        },
        builder: (context, state) {
          final cubit = context.read<LoginCubit>();
          final loading = state is LoginLoading;
          final step = switch (state) {
            LoginNeedsStep(:final step) => step,
            LoginLoading(:final step) => step,
            LoginError(:final step) => step,
            _ => LoginStep.password,
          };
          final serverError = switch (state) {
            LoginError(:final message) => message,
            LoginNeedsStep(:final message) => message,
            _ => null,
          };
          final error = _localError ?? serverError;

          return Scaffold(
            backgroundColor: AppColors.surface,
            body: SafeArea(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.lg,
                  vertical: AppSpacing.xl,
                ),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 440),
                    child: AutofillGroup(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Align(
                            alignment: Alignment.centerLeft,
                            child: Image.asset(
                              AssetsManager.brandLogo,
                              height: 30,
                              fit: BoxFit.contain,
                            ),
                          ),
                          const SizedBox(height: 44),
                          Text(
                            switch (step) {
                              LoginStep.password => 'Sign in',
                              LoginStep.twoStep => 'Two-step sign-in',
                              LoginStep.newPassword => 'Choose a new password',
                            },
                            style: AdminTypography.pageTitle.copyWith(
                              fontSize: 30,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            switch (step) {
                              LoginStep.password =>
                                'Sanad Admin: dispatch, customers, team and finance.',
                              LoginStep.twoStep =>
                                'Enter the 6-digit code from your authenticator app.',
                              LoginStep.newPassword =>
                                'Your account needs a new password before you continue. '
                                    'At least 10 characters, with letters and a digit.',
                            },
                            style: AdminTypography.body.copyWith(
                              color: AppColors.muted,
                            ),
                          ),
                          const SizedBox(height: 28),
                          ..._fields(context, cubit, step, loading),
                          if (error != null) ...[
                            const SizedBox(height: 12),
                            Text(
                              error,
                              style: AdminTypography.body.copyWith(
                                color: AppColors.danger,
                              ),
                            ),
                          ],
                          const SizedBox(height: 24),
                          PrimaryButton(
                            label:
                                step == LoginStep.newPassword
                                    ? 'Save and sign in'
                                    : 'Continue',
                            loading: loading,
                            onPressed:
                                loading ? null : () => _submit(cubit, step),
                          ),
                          if (step != LoginStep.password) ...[
                            const SizedBox(height: 8),
                            TextButton(
                              onPressed:
                                  loading
                                      ? null
                                      : () {
                                        _code.clear();
                                        _newPassword.clear();
                                        _confirm.clear();
                                        setState(() => _localError = null);
                                        cubit.restart();
                                      },
                              child: const Text('Use another account'),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  List<Widget> _fields(
    BuildContext context,
    LoginCubit cubit,
    LoginStep step,
    bool loading,
  ) {
    switch (step) {
      case LoginStep.password:
        return [
          Text('Email', style: AdminTypography.label),
          const SizedBox(height: 6),
          TextField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            autofillHints: const [AutofillHints.username, AutofillHints.email],
            textInputAction: TextInputAction.next,
            decoration: const InputDecoration(hintText: 'you@company.com'),
          ),
          const SizedBox(height: 18),
          Text('Password', style: AdminTypography.label),
          const SizedBox(height: 6),
          TextField(
            controller: _password,
            obscureText: _hide,
            autofillHints: const [AutofillHints.password],
            decoration: InputDecoration(
              suffixIcon: IconButton(
                tooltip: _hide ? 'Show password' : 'Hide password',
                icon: Icon(
                  _hide
                      ? Icons.visibility_outlined
                      : Icons.visibility_off_outlined,
                ),
                onPressed: () => setState(() => _hide = !_hide),
              ),
            ),
            onSubmitted: (_) => loading ? null : _submit(cubit, step),
          ),
        ];
      case LoginStep.twoStep:
        return [
          Text('Code', style: AdminTypography.label),
          const SizedBox(height: 6),
          TextField(
            controller: _code,
            autofocus: true,
            keyboardType: TextInputType.number,
            autofillHints: const [AutofillHints.oneTimeCode],
            maxLength: 8,
            style: AdminTypography.heading.copyWith(letterSpacing: 6),
            decoration: const InputDecoration(
              counterText: '',
              hintText: '123456',
            ),
            onSubmitted: (_) => loading ? null : _submit(cubit, step),
          ),
        ];
      case LoginStep.newPassword:
        return [
          Text('New password', style: AdminTypography.label),
          const SizedBox(height: 6),
          TextField(
            controller: _newPassword,
            autofocus: true,
            obscureText: _hide,
            autofillHints: const [AutofillHints.newPassword],
            decoration: InputDecoration(
              suffixIcon: IconButton(
                icon: Icon(
                  _hide
                      ? Icons.visibility_outlined
                      : Icons.visibility_off_outlined,
                ),
                onPressed: () => setState(() => _hide = !_hide),
              ),
            ),
          ),
          const SizedBox(height: 18),
          Text('Type it again', style: AdminTypography.label),
          const SizedBox(height: 6),
          TextField(
            controller: _confirm,
            obscureText: _hide,
            onSubmitted: (_) => loading ? null : _submit(cubit, step),
          ),
        ];
    }
  }

  void _submit(LoginCubit cubit, LoginStep step) {
    setState(() => _localError = null);
    switch (step) {
      case LoginStep.password:
        if (_email.text.trim().isEmpty || _password.text.isEmpty) {
          setState(() => _localError = 'Enter your email and password');
          return;
        }
        cubit.submitPassword(_email.text, _password.text);
      case LoginStep.twoStep:
        if (_code.text.trim().length < 6) {
          setState(() => _localError = 'Enter the 6-digit code');
          return;
        }
        cubit.submitCode(_code.text);
      case LoginStep.newPassword:
        final p = _newPassword.text;
        final problem = passwordProblem(p);
        if (problem != null) {
          setState(() => _localError = problem);
          return;
        }
        if (p != _confirm.text) {
          setState(() => _localError = 'The two passwords are not the same');
          return;
        }
        cubit.submitNewPassword(p);
    }
  }
}
