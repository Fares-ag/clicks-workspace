import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/phone_input.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/auth/widgets/auth_photo_page.dart';
import 'package:clicks_technician/features/auth/widgets/resend_code_view.dart';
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
            Text(t("Enter OTP"), style: AuthText.heading()),
            SizedBox(height: 6.h),
            Text(t("Your OTP code was sent to:"), style: AuthText.note),
            SizedBox(height: 2.h),
            Text(
              ltrText(
                context.read<ForgetPasswordCubit>().phoneController.text,
              ),
              style: AuthText.note.copyWith(
                color: Colors.white,
                fontWeight: FontWeight.w700,
              ),
            ),
            SizedBox(height: 16.h),

            CustomOTPField(),
            SizedBox(height: 12.h),

            ResendCodeView(
              onResend: () async {
                // A refusal is shown by the screen, from the error the
                // cubit emits.
                final sent =
                    await context.read<ForgetPasswordCubit>().sendResetOtp();
                if (sent) {
                  AppSnackBars.successSnackBar(t("A new code was sent"));
                }
                return sent;
              },
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(t("Forgot your password?"), style: AuthText.heading()),
        SizedBox(height: 6.h),
        Text(
          t("Please enter your phone number to reset a new password."),
          style: AuthText.note,
        ),
        SizedBox(height: 14.h),

        // A phone number is typed and read left to right in Arabic too.
        Directionality(
          textDirection: TextDirection.ltr,
          child: AppTextFormField(
            hintText: t('Mobile number'),
            hintStyle: AuthText.fieldHint,
            inputTextStyle: AuthText.field,
            contentPadding: AuthText.fieldPadding,
            backgroundColor: Colors.white,
            type: AppTextFieldType.phone,
            isDefaultValidation: false,
            maxChar: 12,
            controller: context.read<ForgetPasswordCubit>().phoneController,
            onChanged: (value) {
              context.read<ForgetPasswordCubit>().validateStepOne();
            },
          ),
        ),
        SizedBox(height: 8.h),

        AnimatedCrossFade(
          firstChild: Text(
            t("*Please enter valid phone number"),
            style: AuthText.error,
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
    final defaultPinTheme = AuthPinTheme.normal;

    // The code boxes fill from the left in Arabic too: a code is a number.
    return Center(
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: Pinput(
          length: 6,
          separatorBuilder: (_) => SizedBox(width: 10.w),
          inputFormatters: const [CodeInputFormatter()],
          defaultPinTheme: defaultPinTheme,
          focusedPinTheme: AuthPinTheme.focused,
          pinputAutovalidateMode: PinputAutovalidateMode.onSubmit,
          showCursor: true,
          controller: context.read<ForgetPasswordCubit>().otpController,
          onCompleted: (_) {
            context.read<ForgetPasswordCubit>().validateOTP();
          },
          onChanged: (value) {
            context.read<ForgetPasswordCubit>().validateOTP();
          },
        ),
      ),
    );
  }
}
