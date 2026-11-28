import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/components/app_text_field.dart';
import '../../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../../core/helper/password_validator.dart';
import '../../../../../../core/theme/text_styles.dart';
import '../../../../../../features/auth/forget_password/ui/cubit/forget_password_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class ForgetPasswordStepTwoView extends StatelessWidget {
  const ForgetPasswordStepTwoView({super.key});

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

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'auth.reset_your_password'.tr(),
          style: authHeroTitleStyle(),
        ),
        SizedBox(height: 8.h),
        Text(
          'auth.enter_new_pass'.tr(),
          style: authHeroSubtitleStyle(),
        ),
        SizedBox(height: 16.h),
        AppTextFormField(
          hintText: 'auth.enter_new_password_hint'.tr(),
          hintStyle: hint,
          type: AppTextFieldType.password,
          isDefaultValidation: false,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<ForgetPasswordCubit>().passwordController,
          onChanged: (value) {
            context.read<ForgetPasswordCubit>().validateStepTwo();
          },
        ),
        // Only while the password itself does not meet the rules.
        if (context
                .read<ForgetPasswordCubit>()
                .passwordController
                .text
                .isNotEmpty &&
            !PasswordValidator.isValid(
              context.read<ForgetPasswordCubit>().passwordController.text,
            )) ...[
          SizedBox(height: 8.h),
          Text(
            'auth.password_rules'.tr(),
            style: TextStyles.font12RegularGrey.copyWith(
              color: Colors.white70,
            ),
          ),
        ],
        SizedBox(height: 14.h),
        AppTextFormField(
          hintText: 'auth.confirm_new_password_hint'.tr(),
          hintStyle: hint,
          type: AppTextFieldType.password,
          isDefaultValidation: false,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller:
              context.read<ForgetPasswordCubit>().confirmPasswordController,
          onChanged: (value) {
            context.read<ForgetPasswordCubit>().validateStepTwo();
          },
        ),
        SizedBox(height: 14.h),
        AnimatedCrossFade(
          firstChild: Text(
            context.read<ForgetPasswordCubit>().errorStepTwo ?? "",
            style: TextStyles.font14Regular.copyWith(
              color: const Color(0xFFFFB4AB),
            ),
          ),
          secondChild: const SizedBox(),
          crossFadeState:
              (context.read<ForgetPasswordCubit>().errorStepTwo != null)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: const Duration(milliseconds: 300),
        ),
      ],
    );
  }
}