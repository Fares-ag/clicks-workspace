import 'package:clicks_user/core/components/ltr.dart';
import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/components/otp_resend_row.dart';
import '../../../../../../core/components/phone_number_field.dart';
import '../../../../../../core/helper/input_formatters.dart';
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
    if (context.read<ForgetPasswordCubit>().showOTPView) {
      return SizedBox(
        width: MediaQuery.sizeOf(context).width,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(height: 32.h),
            Text(
              'auth.enter_otp'.tr(),
              style: TextStyles.font16RegularBlack.copyWith(
                fontWeight: FontWeight.bold,
                color: Colors.black,
                fontSize: 20.sp,
              ),
            ),
            SizedBox(height: 8.h),
            Text(
              'auth.otp_sent_to'.tr(),
              style: TextStyles.font16RegularBlack.copyWith(
                color: Color(0xff797979),
                fontSize: 15.sp,
              ),
            ),
            SizedBox(height: 4.h),
            Text(
              context.read<ForgetPasswordCubit>().phoneController.text,
              style: TextStyles.font16RegularBlack.copyWith(
                color: Color(0xff252525),
                fontSize: 15.sp,
              ),
            ),
            SizedBox(height: 24.h),

            CustomOTPField(),
            SizedBox(height: 8.h),

            // A real countdown and a "Send again" that sends. This was a
            // fixed "55 seconds remaining" label over a text with no action.
            OtpResendRow(
              onResend: () => context.read<ForgetPasswordCubit>().resendResetOtp(),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(height: 32.h),
        Text(
          'auth.forgot_your_password'.tr(),
          style: TextStyles.font16RegularBlack.copyWith(
            fontWeight: FontWeight.bold,
            color: Colors.black,
            fontSize: 20.sp,
          ),
        ),
        SizedBox(height: 8.h),
        Text(
          'auth.enter_phone_reset'.tr(),
          style: TextStyles.font16RegularBlack.copyWith(
            color: Color(0xff797979),
            fontSize: 15.sp,
          ),
        ),
        SizedBox(height: 16.h),

        PhoneNumberField(
          isDefaultValidation: false,
          maxChar: 16,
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
            style: TextStyles.font14Regular.copyWith(color: Color(0xFFD92D20)),
          ),
          secondChild: SizedBox(),
          crossFadeState:
              (context
                          .read<ForgetPasswordCubit>()
                          .phoneController
                          .text
                          .isNotEmpty &&
                      !context.read<ForgetPasswordCubit>().stepOneValid)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: Duration(milliseconds: 300),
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
      textStyle: TextStyle(
        fontSize: 24,
        fontWeight: FontWeight.w600,
        color: Color(0xFF2C3E50),
      ),
      decoration: BoxDecoration(
        // color: Color(0xFFF8F9FA),
        border: Border.all(color: Color(0xFF494949), width: 1),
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
