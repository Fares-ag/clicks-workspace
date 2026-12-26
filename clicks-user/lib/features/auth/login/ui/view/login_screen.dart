import 'dart:math' as math;

import '../../../../../core/components/app_button.dart';
import '../../../../../core/components/app_text_field.dart';
import '../../../../../core/components/auth/auth_login_signup_tabs.dart';
import '../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../core/components/clicks_logo.dart';
import '../../../../../core/components/ltr.dart';
import '../../../../../core/components/otp_resend_row.dart';
import '../../../../../core/helper/app_snack_bars.dart';
import '../../../../../core/helper/extensions.dart';
import '../../../../../core/helper/input_formatters.dart';
import '../../../../../core/routing/routes.dart';
import '../../../../../core/theme/colors_manager.dart';
import '../../../../../core/theme/text_styles.dart';
import '../../../../../core/sos_services/sos_cubit.dart';
import '../../../../../features/auth/login/ui/cubit/login_cubit.dart';
import '../../../../../features/membership/membership_cubit.dart';
import '../../../../../features/settings/ui/cubit/settings_cubit.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:pinput/pinput.dart';

import '../../../../../core/components/phone_number_field.dart';
import '../../../../../core/config/public_config.dart';

/// What the sign-in screen is showing.
enum _Step {
  /// The phone number, and "Send code".
  number,

  /// The six boxes for the code that was sent.
  code,

  /// Phone number and password (the fallback).
  password,
}

/// Sign in.
///
/// A code by text message is the first way in (owner's decision,
/// 24 Nov 2026): the number, then the code. The password stays one tap away
/// ("Use password instead") for a text that does not arrive and for store
/// reviewers, and it is what the screen opens on when the server has codes
/// switched off.
///
/// [signUp]: the same number and code, reached from the "Sign up" tab. The
/// account is made by the code; the name is asked for later, on Home.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, this.signUp = false});

  final bool signUp;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  final _codeFocus = FocusNode();
  final _dialCode = ValueNotifier<String>(PublicConfig.defaultDialCode);

  late _Step _step =
      PublicConfig.codeSignIn ? _Step.number : _Step.password;

  @override
  void dispose() {
    _phone.dispose();
    _password.dispose();
    _code.dispose();
    _codeFocus.dispose();
    _dialCode.dispose();
    super.dispose();
  }

  void _show(_Step step) {
    if (_step == step) return;
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() => _step = step);
  }

  Future<bool> _sendCode({bool force = false}) {
    return context.read<LoginCubit>().sendCode(
          _phone.text,
          dialCode: _dialCode.value,
          force: force,
        );
  }

  void _onState(BuildContext context, LoginState state) {
    if (state is LoginError) {
      // A refused code is cleared and the keyboard comes back, ready for
      // the next try (the boxes close it when the sixth digit is typed).
      if (_step == _Step.code) {
        _code.clear();
        _codeFocus.requestFocus();
      }
      AppSnackBars.errorSnackBar(state.message);
    } else if (state is LoginCodeSent) {
      _code.clear();
      _show(_Step.code);
    } else if (state is LoginUsePassword) {
      AppSnackBars.errorSnackBar('auth.code_unavailable'.tr());
      _show(_Step.password);
    } else if (state is LoginNeedsDetails) {
      context.offNamed(Routes.register);
    } else if (state is LoginSuccess) {
      AppSnackBars.successSnackBar(
        (state.newAccount ? 'auth.account_ready' : 'auth.login_success').tr(),
      );

      // Start this account clean. A sign-out forced by an expired or
      // blocked session only cleared the token, so the next account to
      // log in on the phone saw the previous one's name, phone and email.
      try {
        context.read<SettingsCubit>().clearProfile();
        context.read<SosCubit>().reset();
        context.read<MembershipCubit>().reset();
      } catch (_) {}

      // Through splash, not Home: a customer who was signed out
      // mid-job is resumed onto that job (scenario 12).
      context.offAllNamed(Routes.splash);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      resizeToAvoidBottomInset: true,
      body: Container(
        width: MediaQuery.sizeOf(context).width,
        height: MediaQuery.sizeOf(context).height,
        decoration: authMarketingDecoration(),
        // Dark behind the text, which sits in the lower half on this screen.
        child: DecoratedBox(
          decoration: authScrim(textAtTop: false),
          // The room that is left above the keyboard, not the whole screen:
          // "Send code" used to sit behind the keyboard, and closing it was
          // the only way to find the button.
          child: LayoutBuilder(
            builder: (context, room) => SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: ConstrainedBox(
              constraints: BoxConstraints(
                minHeight: math.max(0, room.maxHeight - 32),
              ),
              child: BlocConsumer<LoginCubit, LoginState>(
                listener: _onState,
                builder: (context, state) {
                  final loading = state is LoginLoading;
                  final typing = MediaQuery.viewInsetsOf(context).bottom > 0;
                  return Column(
                    mainAxisAlignment: MainAxisAlignment.end,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const ClicksLogo(height: 20, color: Colors.white),
                      SizedBox(height: 24.h),
                      ...switch (_step) {
                        _Step.number => _numberStep(loading),
                        _Step.code => _codeStep(loading),
                        _Step.password => _passwordStep(loading),
                      },
                      SizedBox(height: typing ? 8.h : 55.h),
                    ],
                  );
                },
              ),
            ),
          ),
          ),
        ),
      ),
    );
  }

  // ─── The number, then "Send code" ───

  List<Widget> _numberStep(bool loading) {
    return [
      AuthLoginSignupTabs(loginActive: !widget.signUp),
      SizedBox(height: 24.h),
      Form(key: _formKey, child: _phoneField()),
      SizedBox(height: 10.h),
      Text(
        (widget.signUp ? 'auth.sign_up_hint' : 'auth.code_hint').tr(),
        style: authHeroSubtitleStyle(),
      ),
      SizedBox(height: 24.h),
      Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          _primaryButton(
            key: const ValueKey('login-send-code'),
            label: 'auth.send_code'.tr(),
            loading: loading,
            onPressed: () {
              if (_formKey.currentState?.validate() ?? false) _sendCode();
            },
          ),
          // A new customer has no password to use instead.
          if (!widget.signUp)
            _link(
              key: const ValueKey('login-use-password'),
              label: 'auth.use_password'.tr(),
              onTap: () => _show(_Step.password),
            ),
        ],
      ),
    ];
  }

  // ─── The six boxes ───

  List<Widget> _codeStep(bool loading) {
    final cubit = context.read<LoginCubit>();
    return [
      Text('auth.enter_otp'.tr(), style: authHeroTitleStyle()),
      SizedBox(height: 8.h),
      Text('auth.otp_sent_to'.tr(), style: authHeroSubtitleStyle()),
      SizedBox(height: 4.h),
      // The full number with its country code, always left to right.
      Ltr(
        child: Text(
          localDigits(cubit.codePhone ?? ''),
          style: authHeroBodyStyle(),
        ),
      ),
      SizedBox(height: 24.h),
      _codeBoxes(),
      SizedBox(height: 8.h),
      OtpResendRow(
        // A new row (and a new countdown) for every code that is sent.
        key: ValueKey('login-resend-${cubit.sentCode.sentAt}'),
        onDark: true,
        // Coming back to these boxes continues the wait, not restarts it.
        startAt: cubit.sentCode.secondsLeftOf(60),
        onResend: () => _sendCode(force: true),
      ),
      SizedBox(height: 24.h),
      Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          _primaryButton(
            key: const ValueKey('login-verify-code'),
            label: (widget.signUp ? 'common.continue' : 'auth.sign_in').tr(),
            loading: loading,
            onPressed: () => cubit.verifyCode(_code.text),
          ),
          _link(
            key: const ValueKey('login-change-number'),
            label: 'auth.change_number'.tr(),
            onTap: () => _show(_Step.number),
          ),
        ],
      ),
      if (!widget.signUp) ...[
        SizedBox(height: 18.h),
        _link(
          key: const ValueKey('login-use-password'),
          label: 'auth.use_password'.tr(),
          onTap: () => _show(_Step.password),
        ),
      ],
    ];
  }

  Widget _codeBoxes() {
    final theme = PinTheme(
      width: 50.w,
      height: 54.h,
      textStyle: const TextStyle(
        fontSize: 24,
        fontWeight: FontWeight.w600,
        color: Colors.white,
      ),
      decoration: BoxDecoration(
        border: Border.all(color: Colors.white, width: 1),
        borderRadius: BorderRadius.circular(8.r),
      ),
    );
    // A code is read left to right in every language.
    return Ltr(
      child: Pinput(
        key: const ValueKey('login-code-boxes'),
        length: 6,
        controller: _code,
        focusNode: _codeFocus,
        defaultPinTheme: theme,
        // Keep the boxes, the countdown and the button clear of the
        // keyboard: with the default the boxes sat half under it.
        scrollPadding: EdgeInsets.only(top: 40.h, bottom: 190.h),
        showCursor: true,
        autofocus: true,
        // The keyboard offers the code from the text message.
        autofillHints: const [AutofillHints.oneTimeCode],
        // Arabic-keyboard digits become 0-9, which is what the server checks.
        inputFormatters: const [AsciiDigitsFormatter()],
        // The sixth digit signs in: no extra tap.
        onCompleted: (pin) => context.read<LoginCubit>().verifyCode(pin),
      ),
    );
  }

  // ─── Phone number and password (the fallback) ───

  List<Widget> _passwordStep(bool loading) {
    final hint = TextStyles.font16RegularBlack.copyWith(
      color: Colors.black26,
      fontWeight: FontWeight.normal,
    );
    final fieldBorder = authFieldBorder();
    return [
      const AuthLoginSignupTabs(loginActive: true),
      SizedBox(height: 24.h),
      Form(
        key: _formKey,
        child: Column(
          spacing: 14.h,
          children: [
            _phoneField(),
            AppTextFormField(
              controller: _password,
              hintText: 'auth.password'.tr(),
              hintStyle: hint,
              errorStyle: authFieldErrorStyle(),
              type: AppTextFieldType.password,
              backgroundColor: Colors.white,
              enabledBorder: fieldBorder,
              focusedBorder: fieldBorder,
              isObscureText: true,
              isDefaultValidation: false,
              validator: (value) {
                if (value == null || value.trim().isEmpty) {
                  return 'auth.please_enter_password'.tr();
                }
                return null;
              },
            ),
          ],
        ),
      ),
      SizedBox(height: 24.h),
      Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          _primaryButton(
            key: const ValueKey('login-sign-in'),
            label: 'auth.sign_in'.tr(),
            loading: loading,
            onPressed: () {
              if (_formKey.currentState?.validate() ?? false) {
                context.read<LoginCubit>().login(
                      _phone.text,
                      _password.text,
                      dialCode: _dialCode.value,
                    );
              }
            },
          ),
          _link(
            label: 'auth.forgot_password'.tr(),
            onTap: () => context.toNamed(Routes.forgetPassword),
          ),
        ],
      ),
      if (PublicConfig.codeSignIn) ...[
        SizedBox(height: 18.h),
        _link(
          key: const ValueKey('login-use-code'),
          label: 'auth.use_code'.tr(),
          onTap: () => _show(_Step.number),
        ),
      ],
    ];
  }

  // ─── Shared pieces ───

  Widget _phoneField() {
    final fieldBorder = authFieldBorder();
    return PhoneNumberField(
      controller: _phone,
      dialCode: _dialCode,
      hintStyle: TextStyles.font16RegularBlack.copyWith(
        color: Colors.black26,
        fontWeight: FontWeight.normal,
      ),
      backgroundColor: Colors.white,
      enabledBorder: fieldBorder,
      focusedBorder: fieldBorder,
      errorStyle: authFieldErrorStyle(),
    );
  }

  Widget _primaryButton({
    required String label,
    required bool loading,
    required VoidCallback onPressed,
    Key? key,
  }) {
    return AppButton(
      key: key,
      isLoading: loading,
      onPressed: onPressed,
      label: label,
      margin: 0,
      bgColor: ColorsManager.mainColor,
      width: 110.w,
      height: 44.h,
      radius: 12.r,
      textColor: Colors.white,
      fontSize: 14.sp,
      fontWeight: FontWeight.bold,
    );
  }

  Widget _link({
    required String label,
    required VoidCallback onTap,
    Key? key,
  }) {
    return InkWell(
      key: key,
      onTap: onTap,
      child: Padding(
        // A comfortable target for a thumb.
        padding: EdgeInsets.symmetric(vertical: 8.h),
        child: Text(
          label,
          style: TextStyles.font16RegularBlack.copyWith(
            color: Colors.white,
            fontSize: 14.sp,
            fontWeight: FontWeight.bold,
          ),
        ),
      ),
    );
  }
}
