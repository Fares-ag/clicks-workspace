import 'package:clicks_user/core/components/ltr.dart';
import 'dart:ui' as ui;

import '../../../../../../core/components/app_button.dart';
import '../../../../../../core/components/otp_resend_row.dart';
import '../../../../../../core/helper/input_formatters.dart';
import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/components/phone_number_field.dart';
import '../../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../../core/routing/routes.dart';
import '../../../../../../core/theme/colors_manager.dart';
import '../../../../../../core/theme/text_styles.dart';
import '../../../../../../features/auth/register/ui/cubit/register_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:pinput/pinput.dart';

class RegisterStepOneView extends StatelessWidget {
  const RegisterStepOneView({super.key});

  @override
  Widget build(BuildContext context) {
    // Rebuild whenever the cubit changes. The parent creates this view as a
    // const, and a const widget that only reads the cubit is never built
    // again: the code boxes did not appear after the code was sent.
    context.watch<RegisterCubit>();
    if (context.read<RegisterCubit>().showOTPView) {
      return const _OTPView();
    }

    final fieldBorder = authFieldBorder();
    final hint = TextStyles.font16RegularBlack.copyWith(
      color: Colors.black26,
      fontWeight: FontWeight.normal,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(height: 8.h),
        Text(
          'auth.enter_phone_verify'.tr(),
          style: authHeroTitleStyle(),
        ),
        SizedBox(height: 16.h),
        PhoneNumberField(
          hintStyle: hint,
          isDefaultValidation: false,
          maxChar: 16,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<RegisterCubit>().phoneController,
          dialCode: context.read<RegisterCubit>().dialCode,
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepOne();
          },
        ),
        SizedBox(height: 8.h),
        AnimatedCrossFade(
          firstChild: Text(
            "*${'errors.phone_invalid'.tr()}",
            style: TextStyles.font14Regular.copyWith(color: const Color(0xFFFFB4AB)),
          ),
          secondChild: const SizedBox(),
          crossFadeState:
              (context.read<RegisterCubit>().phoneController.text.isNotEmpty &&
                      !context.read<RegisterCubit>().stepOneValid)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: const Duration(milliseconds: 300),
        ),
        if (context.read<RegisterCubit>().accountExists) ...[
          SizedBox(height: 12.h),
          const _AccountExistsNotice(),
        ],
      ],
    );
  }
}

/// "This number already has an account", with the two ways forward.
///
/// The server used to answer "code sent" for such a number and send
/// nothing, and the customer waited for an SMS that never came.
class _AccountExistsNotice extends StatelessWidget {
  const _AccountExistsNotice();

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<RegisterCubit>();
    return Container(
      width: double.infinity,
      padding: EdgeInsets.all(14.w),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(12.r),
        border: Border.all(color: Colors.white38),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'auth.number_has_account'.tr(),
            style: authHeroBodyStyle().copyWith(fontWeight: FontWeight.bold),
          ),
          SizedBox(height: 4.h),
          Text(
            'auth.number_has_account_body'.tr(),
            style: TextStyles.font14Regular.copyWith(color: Colors.white),
          ),
          SizedBox(height: 12.h),
          Row(
            children: [
              Expanded(
                child: AppButton(
                  label: 'auth.sign_in'.tr(),
                  onPressed: () {
                    final nav = Navigator.of(context);
                    // Sign-up is normally opened from sign-in: go back to it.
                    if (nav.canPop()) {
                      nav.pop();
                    } else {
                      nav.pushReplacementNamed(Routes.login);
                    }
                  },
                  width: double.infinity,
                  height: 44.h,
                  margin: 0,
                  radius: 12.r,
                  elevation: 0,
                  bgColor: ColorsManager.mainColor,
                  textColor: Colors.white,
                  fontSize: 14.sp,
                  fontWeight: FontWeight.bold,
                ),
              ),
              SizedBox(width: 10.w),
              Expanded(
                child: AppButton(
                  label: 'auth.reset_password'.tr(),
                  onPressed: () => Navigator.of(context).pushReplacementNamed(
                    Routes.forgetPassword,
                    // The number just typed, so it is not typed again.
                    arguments: {
                      'phone': cubit.phoneController.text,
                      'dialCode': cubit.dialCode.value,
                    },
                  ),
                  width: double.infinity,
                  height: 44.h,
                  margin: 0,
                  radius: 12.r,
                  elevation: 0,
                  bgColor: Colors.transparent,
                  borderColor: Colors.white,
                  textColor: Colors.white,
                  fontSize: 14.sp,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class CustomOTPField extends StatelessWidget {
  const CustomOTPField({super.key});

  @override
  Widget build(BuildContext context) {
    final defaultPinTheme = PinTheme(
      width: 46.w,
      height: 54.h,
      textStyle: TextStyle(
        fontSize: 22,
        fontWeight: FontWeight.w600,
        color: Colors.white,
      ),
      decoration: BoxDecoration(
        border: Border.all(color: Colors.white, width: 1),
        borderRadius: BorderRadius.circular(8.r),
      ),
    );

    // A code is read left to right in every language. Mirrored, the
    // first digit sat on the far right and "123456" was laid out as
    // "654321" next to the SMS it came from.
    return Ltr(
      child: Pinput(
      length: 6,
      defaultPinTheme: defaultPinTheme,
      pinputAutovalidateMode: PinputAutovalidateMode.onSubmit,
      showCursor: true,
      cursor: const Column(
        mainAxisAlignment: MainAxisAlignment.end,
        children: [
          Padding(
            padding: EdgeInsets.only(bottom: 8),
            child: VerticalDivider(width: 2, color: Colors.white),
          ),
        ],
      ),
      controller: context.read<RegisterCubit>().otpController,
      // Arabic-keyboard digits become 0-9, which is what the server checks.
      inputFormatters: const [AsciiDigitsFormatter()],
      onChanged: (value) {
        context.read<RegisterCubit>().validateOTP();
      },
    ),
    );
  }
}

class _OTPView extends StatelessWidget {
  const _OTPView();

  @override
  Widget build(BuildContext context) {
    // Rebuild whenever the cubit changes. The parent creates this view as a
    // const, and a const widget that only reads the cubit is never built
    // again: the code boxes did not appear after the code was sent.
    context.watch<RegisterCubit>();
    final cubit = context.read<RegisterCubit>();
    return SizedBox(
      width: MediaQuery.sizeOf(context).width,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'auth.enter_otp'.tr(),
            style: authHeroTitleStyle(),
          ),
          SizedBox(height: 8.h),
          Text(
            'auth.otp_sent_to'.tr(),
            style: authHeroSubtitleStyle(),
          ),
          SizedBox(height: 4.h),
          // The full number with its country code, always left to right.
          Directionality(
            textDirection: ui.TextDirection.ltr,
            child: Text(
              cubit.fullPhone,
              style: authHeroBodyStyle(),
            ),
          ),
          SizedBox(height: 24.h),
          const CustomOTPField(),
          SizedBox(height: 8.h),
          // Stays on this screen: a new code is sent and the wait restarts.
          OtpResendRow(
            onDark: true,
            // Coming back to these boxes continues the wait, not restarts it.
            startAt: cubit.sentCode.secondsLeftOf(60),
            onResend: () => cubit.sendOtpToPhone(resend: true),
          ),
          SizedBox(height: 20.h),
          // For a server from before 19 Nov 2026, which answers "code sent"
          // for a number that already has an account and sends nothing. The
          // current server says so on the phone step instead; this line can
          // go once every server is on that version.
          Text(
            'auth.no_code_existing_account'.tr(),
            style: TextStyles.font14Regular.copyWith(color: Colors.white70),
          ),
          InkWell(
            onTap: () {
              final nav = Navigator.of(context);
              // Sign-up is normally opened from sign-in: go back to it.
              if (nav.canPop()) {
                nav.pop();
              } else {
                nav.pushReplacementNamed(Routes.login);
              }
            },
            child: Padding(
              padding: EdgeInsets.symmetric(vertical: 8.h),
              child: Text(
                'auth.go_to_sign_in'.tr(),
                style: TextStyles.font14Regular.copyWith(
                  color: const Color(0xffFFB4AB),
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}