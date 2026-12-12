import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../core/helper/assets_manager.dart';
import '../../core/motion/press_scale.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/app_colors.dart';
import 'login_cubit.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _idCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _obscure = true;

  /// Set once the user types after a failed sign-in, so the old message goes.
  bool _errorDismissed = false;

  void _dismissError() {
    if (!_errorDismissed) setState(() => _errorDismissed = true);
  }

  @override
  void dispose() {
    _idCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (_) => LoginCubit(),
      child: Scaffold(
        body: BlocConsumer<LoginCubit, LoginState>(
          listener: (context, state) {
            // A failed sign-in is shown above the button (see _form), not
            // in a snack bar: one would sit on top of the Sign In button.
            if (state is LoginError) setState(() => _errorDismissed = false);
            if (state is LoginSuccess) {
              Navigator.of(
                context,
              ).pushNamedAndRemoveUntil(Routes.home, (_) => false);
            }
          },
          builder: (context, state) {
            final loading = state is LoginLoading;
            return AnnotatedRegion<SystemUiOverlayStyle>(
              value: SystemUiOverlayStyle.light,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  Image.asset(AssetsManager.loginBgImage, fit: BoxFit.cover),
                  // Dark at the top for the logo, clear over the technician,
                  // then deep red-black under the form.
                  const DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [
                          Color(0x59000000),
                          Color(0x0D000000),
                          Color(0x8C3C0A0A),
                          Color(0xF51E0505),
                          Color(0xFF1E0505),
                        ],
                        stops: [0, 0.25, 0.55, 0.82, 1],
                      ),
                    ),
                  ),
                  SafeArea(
                    child: LayoutBuilder(
                      builder:
                          (context, box) => SingleChildScrollView(
                            child: ConstrainedBox(
                              constraints: BoxConstraints(
                                minHeight: box.maxHeight,
                              ),
                              child: Form(
                                key: _formKey,
                                child: Column(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceBetween,
                                  crossAxisAlignment:
                                      CrossAxisAlignment.stretch,
                                  children: [
                                    _brand(),
                                    _form(
                                      context,
                                      loading,
                                      state is LoginError && !_errorDismissed
                                          ? state.message
                                          : null,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }

  /// White "Sanad RSA" logo and "Business Portal", top left.
  Widget _brand() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 26, 18, 32),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Image.asset(
            AssetsManager.logoHeader,
            height: 34,
            color: Colors.white,
            colorBlendMode: BlendMode.srcIn,
          ),
          const SizedBox(height: 6),
          const Text(
            'Business Portal',
            style: TextStyle(
              fontFamily: AppFonts.family,
              fontSize: 31,
              fontWeight: FontWeight.w600,
              height: 1.1,
              color: Colors.white,
            ),
          ),
        ],
      ),
    );
  }

  Widget _form(BuildContext context, bool loading, String? error) {
    void submit() {
      if (!_formKey.currentState!.validate()) return;
      context.read<LoginCubit>().login(
        identifier: _idCtrl.text,
        password: _passCtrl.text,
      );
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: Container(
              padding: const EdgeInsets.only(bottom: 6),
              decoration: const BoxDecoration(
                border: Border(
                  bottom: BorderSide(color: Colors.white, width: 2.5),
                ),
              ),
              child: const Text(
                'Sign in',
                style: TextStyle(
                  fontFamily: AppFonts.family,
                  fontSize: 26,
                  fontWeight: FontWeight.w700,
                  height: 1.2,
                  color: Colors.white,
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Text(
            'Create and track roadside jobs for your customers.',
            style: TextStyle(
              fontFamily: AppFonts.family,
              fontSize: 15,
              color: Colors.white.withValues(alpha: 0.8),
            ),
          ),
          const SizedBox(height: 22),
          TextFormField(
            controller: _idCtrl,
            style: _fieldText,
            decoration: _decoration(
              'Email or phone',
              Icons.person_outline_rounded,
            ),
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.next,
            onChanged: (_) => _dismissError(),
            validator:
                (v) => (v == null || v.trim().isEmpty) ? 'Required' : null,
          ),
          const SizedBox(height: 14),
          TextFormField(
            controller: _passCtrl,
            obscureText: _obscure,
            style: _fieldText,
            textInputAction: TextInputAction.done,
            onChanged: (_) => _dismissError(),
            onFieldSubmitted: (_) => loading ? null : submit(),
            decoration: _decoration('Password', Icons.key_outlined).copyWith(
              suffixIcon: IconButton(
                tooltip: _obscure ? 'Show password' : 'Hide password',
                icon: Icon(
                  _obscure
                      ? Icons.visibility_off_outlined
                      : Icons.visibility_outlined,
                  color: const Color(0xFF667085),
                ),
                onPressed: () => setState(() => _obscure = !_obscure),
              ),
            ),
            validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
          ),
          if (error != null) ...[
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: AppColors.danger.withValues(alpha: 0.9),
                borderRadius: BorderRadius.circular(AppShape.field),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(
                    Icons.error_outline_rounded,
                    size: 20,
                    color: Colors.white,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      error,
                      style: const TextStyle(
                        fontFamily: AppFonts.family,
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                        color: Colors.white,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 22),
          PressScale(
            enabled: !loading,
            child: FilledButton(
              onPressed: loading ? null : submit,
              child:
                  loading
                      ? const SizedBox(
                        height: 22,
                        width: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                      : const Text('Sign In'),
            ),
          ),
        ],
      ),
    );
  }

  static const _fieldText = TextStyle(
    fontFamily: AppFonts.family,
    fontSize: 16,
    color: AppColors.text,
  );

  InputDecoration _decoration(String hint, IconData icon) {
    OutlineInputBorder edge(Color color, [double width = 1]) =>
        OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: color, width: width),
        );
    return InputDecoration(
      hintText: hint,
      hintStyle: const TextStyle(
        fontFamily: AppFonts.family,
        fontSize: 16,
        color: Color(0x4D000000),
      ),
      filled: true,
      fillColor: Colors.white,
      prefixIcon: Icon(icon, size: 20, color: const Color(0xFF667085)),
      border: edge(AppColors.inputBorder),
      enabledBorder: edge(AppColors.inputBorder),
      focusedBorder: edge(AppColors.primary, 1.5),
      errorBorder: edge(AppColors.danger),
      focusedErrorBorder: edge(AppColors.danger, 1.5),
      // Light red, readable on the dark photo.
      errorStyle: const TextStyle(
        fontFamily: AppFonts.family,
        fontSize: 12,
        color: Color(0xFFFDA29B),
      ),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
    );
  }
}
