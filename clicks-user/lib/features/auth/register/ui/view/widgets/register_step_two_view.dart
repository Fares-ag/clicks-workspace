import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/components/app_text_field.dart';
import '../../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../../core/theme/text_styles.dart';
import '../../../../../../features/auth/register/ui/cubit/register_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class RegisterStepTwoView extends StatelessWidget {
  const RegisterStepTwoView({super.key});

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
          'auth.enter_email_title'.tr(),
          style: authHeroTitleStyle(),
        ),
        SizedBox(height: 16.h),
        AppTextFormField(
          hintText: 'auth.email_address'.tr(),
          hintStyle: hint,
          type: AppTextFieldType.email,
          isDefaultValidation: false,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<RegisterCubit>().emailController,
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepTwo();
          },
        ),
        SizedBox(height: 8.h),
        AnimatedCrossFade(
          firstChild: Text(
            "*${'errors.email_invalid'.tr()}",
            style: TextStyles.font14Regular.copyWith(color: const Color(0xFFFFB4AB)),
          ),
          secondChild: const SizedBox(),
          crossFadeState:
              (context.read<RegisterCubit>().emailController.text.isNotEmpty &&
                      !context.read<RegisterCubit>().stepTwoValid)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: const Duration(milliseconds: 300),
        ),
      ],
    );
  }
}