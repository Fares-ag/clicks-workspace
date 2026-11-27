import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_technician/features/auth/widgets/auth_photo_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class RegisterStepThreeView extends StatelessWidget {
  const RegisterStepThreeView({super.key});

  @override
  Widget build(BuildContext context) {
    // The sign-up screen scrolls the step when it is taller than the space.
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          t("Please enter the information below"),
          style: AuthText.heading(size: 20),
        ),
        SizedBox(height: 14.h),

        AppTextFormField(
          hintText: t("First Name"),
          hintStyle: AuthText.fieldHint,
          inputTextStyle: AuthText.field,
          contentPadding: AuthText.fieldPadding,
          backgroundColor: Colors.white,
          type: AppTextFieldType.name,
          isDefaultValidation: false,
          controller: context.read<RegisterCubit>().firstNameController,
          onChanged: (_) => context.read<RegisterCubit>().validateStepThree(),
        ),
        SizedBox(height: 12.h),

        AppTextFormField(
          hintText: t("Last Name"),
          hintStyle: AuthText.fieldHint,
          inputTextStyle: AuthText.field,
          contentPadding: AuthText.fieldPadding,
          backgroundColor: Colors.white,
          type: AppTextFieldType.name,
          isDefaultValidation: false,
          controller: context.read<RegisterCubit>().lastNameController,
          onChanged: (_) => context.read<RegisterCubit>().validateStepThree(),
        ),
        SizedBox(height: 12.h),

        AppTextFormField(
          hintText: t("Password"),
          hintStyle: AuthText.fieldHint,
          inputTextStyle: AuthText.field,
          contentPadding: AuthText.fieldPadding,
          backgroundColor: Colors.white,
          type: AppTextFieldType.password,
          isDefaultValidation: false,
          controller: context.read<RegisterCubit>().passwordController,
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepThree();
          },
        ),
        if (context.read<RegisterCubit>().errorStepThree != null) ...[
          SizedBox(height: 8.h),
          Text(
            // One rule a line, each ending its line as before.
            [
              t('*Minimum 8 characters.'),
              t('*At least one uppercase letter.'),
              t('*At least one lowercase letter.'),
              t('*At least one number.'),
              t(
                '*At least one special character ({symbols}).',
                {'symbols': ltrText('!@#\$%^&*')},
              ),
              '',
            ].join('\n'),
            style: AuthText.small,
          ),
        ],

        SizedBox(height: 12.h),

        AppTextFormField(
          hintText: t("Confirm Password"),
          hintStyle: AuthText.fieldHint,
          inputTextStyle: AuthText.field,
          contentPadding: AuthText.fieldPadding,
          backgroundColor: Colors.white,
          type: AppTextFieldType.password,
          isDefaultValidation: false,
          controller: context.read<RegisterCubit>().confirmPasswordController,
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepThree();
          },
        ),

        AnimatedCrossFade(
          firstChild: Padding(
            padding: EdgeInsets.only(top: 12.h),
            child: Text(
              context.read<RegisterCubit>().errorStepThree ?? "",
              style: AuthText.error,
            ),
          ),
          secondChild: SizedBox(),
          crossFadeState:
              (context.read<RegisterCubit>().errorStepThree != null)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: Duration(milliseconds: 300),
        ),
      ],
    );
  }
}
