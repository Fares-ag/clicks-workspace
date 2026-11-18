import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/components/app_text_field.dart';
import '../../../../../../core/components/ltr.dart';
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
            Text(
              context.read<ForgetPasswordCubit>().phoneController.text,
              style: authHeroBodyStyle(),
            ),
            SizedBox(height: 24.h),
            const CustomOTPField(),
            SizedBox(height: 8.h),
            Text(
              "55 seconds remaining..",
              style: TextStyles.font14Regular.copyWith(color: Colors.white70),
            ),
            SizedBox(height: 16.h),
            Row(
              children: [
                Text(
                  'auth.didnt_receive'.tr(),
                  style: TextStyles.font14Regular.copyWith(
                    color: Colors.white70,
                  ),
                ),
                Text(
                  'auth.send_again'.tr(),
                  style: TextStyles.font14Regular.copyWith(
                    color: const Color(0xffFFB4AB),
                  ),
                ),
              ],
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
        AppTextFormField(
          hintText: 'auth.phone_prefix'.tr(),
          hintStyle: hint,
          type: AppTextFieldType.phone,
          isDefaultValidation: false,
          maxChar: 16,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<ForgetPasswordCubit>().phoneController,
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

    return Ltr(
      child: Pinput(
      length: 6,
      defaultPinTheme: defaultPinTheme,
      pinputAutovalidateMode: PinputAutovalidateMode.onSubmit,
      showCursor: true,
      controller: context.read<ForgetPasswordCubit>().otpController,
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