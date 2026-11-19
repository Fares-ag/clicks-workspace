import 'package:clicks_user/core/components/ltr.dart';
import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/components/otp_resend_row.dart';
import '../../../../../../core/components/phone_number_field.dart';
import '../../../../../../core/helper/input_formatters.dart';
import '../../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../../core/theme/text_styles.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:pinput/pinput.dart';

import '../../cubit/forget_password_cubit.dart';

class ForgetPasswordStepOneView extends StatelessWidget {
  const ForgetPasswordStepOneView({super.key});

  @override
  Widget build(BuildContext context) {
    // Rebuild whenever the cubit changes. The parent creates this view as a
    // const, and a const widget that only reads the cubit is never built
    // again: the code boxes did not appear after the code was sent.
    context.watch<ForgetPasswordCubit>();
    final fieldBorder = authFieldBorder();
    final hint = TextStyles.font16RegularBlack.copyWith(
      color: Colors.black26,
      fontWeight: FontWeight.normal,
    );

    if (context.read<ForgetPasswordCubit>().showOTPView) {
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
            Ltr(
              child: Text(
                context.read<ForgetPasswordCubit>().fullPhone,
                style: authHeroBodyStyle(),
              ),
            ),
            SizedBox(height: 24.h),
            const CustomOTPField(),
            SizedBox(height: 8.h),

            // A real countdown and a "Send again" that sends. This was a
            // fixed "55 seconds remaining" label over a text with no action.
            OtpResendRow(
              onDark: true,
              // Coming back to these boxes continues the wait, not restarts it.
              startAt: context
                  .read<ForgetPasswordCubit>()
                  .sentCode
                  .secondsLeftOf(60),
              onResend: () => context.read<ForgetPasswordCubit>().resendResetOtp(),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'auth.forgot_your_password'.tr(),
          style: authHeroTitleStyle(),
        ),
        SizedBox(height: 8.h),
        Text(
          'auth.enter_phone_reset'.tr(),
          style: authHeroSubtitleStyle(),
        ),
        SizedBox(height: 16.h),
        PhoneNumberField(
          hintStyle: hint,
          isDefaultValidation: false,
          maxChar: 16,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<ForgetPasswordCubit>().phoneController,
          dialCode: context.read<ForgetPasswordCubit>().dialCode,
          onChanged: (value) {
            context.read<ForgetPasswordCubit>().validateStepOne();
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
              (context
                          .read<ForgetPasswordCubit>()
                          .phoneController
                          .text
                          .isNotEmpty &&
                      !context.read<ForgetPasswordCubit>().stepOneValid)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: const Duration(milliseconds: 300),
        ),
      ],
    );
  }
}

class CustomOTPField extends StatelessWidget {
  const CustomOTPField({super.key});

  @override
  Widget build(BuildContext context) {
    final defaultPinTheme = PinTheme(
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

    // A code is read left to right in every language. Mirrored, the
    // first digit sat on the far right and "123456" was laid out as
    // "654321" next to the SMS it came from.
    return Ltr(
      child: Pinput(
      length: 6,
      defaultPinTheme: defaultPinTheme,
      pinputAutovalidateMode: PinputAutovalidateMode.onSubmit,
      showCursor: true,
      controller: context.read<ForgetPasswordCubit>().otpController,
      // Arabic-keyboard digits become 0-9, which is what the server checks.
      inputFormatters: const [AsciiDigitsFormatter()],
      onCompleted: (pin) {
        assert(() {
          // ignore: avoid_print
          print("OTP Completed: $pin");
          return true;
        }());
      },
      onChanged: (value) {
        context.read<ForgetPasswordCubit>().validateOTP();
      },
    ),
    );
  }
}