import 'package:clicks_user/core/components/ltr.dart';
import 'dart:ui' as ui;

import '../../../../../../core/components/otp_resend_row.dart';
import '../../../../../../core/helper/input_formatters.dart';
import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/components/phone_number_field.dart';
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
    if (context.read<RegisterCubit>().showOTPView) {
      return _OTPView();
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(height: 32.h),
        Text(
          'auth.enter_phone_verify'.tr(),
          style: TextStyles.font16RegularBlack.copyWith(
            fontWeight: FontWeight.bold,
            color: Colors.black,
            fontSize: 20.sp,
          ),
        ),
        SizedBox(height: 16.h),

        PhoneNumberField(
          isDefaultValidation: false,
          maxChar: 16,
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
            style: TextStyles.font14Regular.copyWith(color: Color(0xFFD92D20)),
          ),
          secondChild: SizedBox(),
          crossFadeState:
              (context.read<RegisterCubit>().phoneController.text.isNotEmpty &&
                      !context.read<RegisterCubit>().stepOneValid)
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
      width: 46.w,
      height: 54.h,
      textStyle: TextStyle(
        fontSize: 22,
        fontWeight: FontWeight.w600,
        color: Color(0xFF2C3E50),
      ),
      decoration: BoxDecoration(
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
  @override
  Widget build(BuildContext context) {
    final cubit = context.read<RegisterCubit>();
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
          // The full number with its country code, always left to right.
          Directionality(
            textDirection: ui.TextDirection.ltr,
            child: Text(
              cubit.fullPhone,
              style: TextStyles.font16RegularBlack.copyWith(
                color: Color(0xff252525),
                fontSize: 15.sp,
              ),
            ),
          ),
          SizedBox(height: 24.h),
          CustomOTPField(),
          SizedBox(height: 8.h),
          // Stays on this screen: a new code is sent and the wait restarts.
          OtpResendRow(onResend: () => cubit.sendOtpToPhone(resend: true)),
        ],
      ),
    );
  }
}
