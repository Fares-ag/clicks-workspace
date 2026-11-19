import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/components/app_text_field.dart';
import '../../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../../core/helper/password_validator.dart';
import '../../../../../../core/theme/text_styles.dart';
import '../../../../../../features/auth/register/ui/cubit/register_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class RegisterStepThreeView extends StatelessWidget {
  const RegisterStepThreeView({super.key});

  @override
  Widget build(BuildContext context) {
    // Rebuild whenever the cubit changes. The parent creates this view as a
    // const, and a const widget that only reads the cubit is never built
    // again: the code boxes did not appear after the code was sent.
    context.watch<RegisterCubit>();
    final fieldBorder = authFieldBorder();
    final hint = TextStyles.font16RegularBlack.copyWith(
      color: Colors.black26,
      fontWeight: FontWeight.normal,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'auth.enter_info_below'.tr(),
          style: authHeroTitleStyle(),
        ),
        SizedBox(height: 16.h),
        AppTextFormField(
          hintText: 'auth.first_name'.tr(),
          hintStyle: hint,
          type: AppTextFieldType.name,
          isDefaultValidation: false,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<RegisterCubit>().firstNameController,
          // Re-check as the name is typed: a corrected name used to keep
          // its error and a grey button until a password field was touched.
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepThree();
          },
        ),
        SizedBox(height: 14.h),
        AppTextFormField(
          hintText: 'auth.last_name'.tr(),
          hintStyle: hint,
          type: AppTextFieldType.name,
          isDefaultValidation: false,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<RegisterCubit>().lastNameController,
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepThree();
          },
        ),
        SizedBox(height: 14.h),
        AppTextFormField(
          hintText: 'auth.password'.tr(),
          hintStyle: hint,
          type: AppTextFieldType.password,
          isDefaultValidation: false,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<RegisterCubit>().passwordController,
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepThree();
          },
        ),
        // Only while the password itself does not meet the rules.
        if (context.read<RegisterCubit>().passwordController.text.isNotEmpty &&
            !PasswordValidator.isValid(
              context.read<RegisterCubit>().passwordController.text,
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
          hintText: 'auth.confirm_password'.tr(),
          hintStyle: hint,
          type: AppTextFieldType.password,
          isDefaultValidation: false,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<RegisterCubit>().confirmPasswordController,
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepThree();
          },
        ),
        SizedBox(height: 14.h),
        AnimatedCrossFade(
          firstChild: Text(
            context.read<RegisterCubit>().errorStepThree ?? "",
            style: TextStyles.font14Regular.copyWith(
              color: const Color(0xFFFFB4AB),
            ),
          ),
          secondChild: const SizedBox(),
          crossFadeState:
              (context.read<RegisterCubit>().errorStepThree != null)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: const Duration(milliseconds: 300),
        ),
      ],
    );
  }
}