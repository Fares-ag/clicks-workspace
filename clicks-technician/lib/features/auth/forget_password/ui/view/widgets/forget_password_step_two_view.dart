import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/features/auth/forget_password/ui/cubit/forget_password_cubit.dart';
import 'package:clicks_technician/features/auth/widgets/auth_photo_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class ForgetPasswordStepTwoView extends StatelessWidget {
  const ForgetPasswordStepTwoView({super.key});

  @override
  Widget build(BuildContext context) {
    // The reset screen scrolls the step when it is taller than the space.
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text("Reset your password", style: AuthText.heading()),
        SizedBox(height: 6.h),
        Text("Please enter a new password.", style: AuthText.note),
        SizedBox(height: 14.h),

        AppTextFormField(
          hintText: "Enter new Password",
          hintStyle: AuthText.fieldHint,
          inputTextStyle: AuthText.field,
          contentPadding: AuthText.fieldPadding,
          backgroundColor: Colors.white,
          type: AppTextFieldType.password,
          isDefaultValidation: false,
          controller: context.read<ForgetPasswordCubit>().passwordController,
          onChanged: (value) {
            context.read<ForgetPasswordCubit>().validateStepTwo();
          },
        ),
        if (context.read<ForgetPasswordCubit>().errorStepTwo != null) ...[
          SizedBox(height: 8.h),
          Text(
            """
*Minimum 8 characters.
*At least one uppercase letter.
*At least one lowercase letter.
*At least one number.
*At least one special character (!@#\$%^&*).
""",
            style: AuthText.small,
          ),
        ],

        SizedBox(height: 12.h),

        AppTextFormField(
          hintText: "Confirm new password",
          hintStyle: AuthText.fieldHint,
          inputTextStyle: AuthText.field,
          contentPadding: AuthText.fieldPadding,
          backgroundColor: Colors.white,
          type: AppTextFieldType.password,
          isDefaultValidation: false,
          controller:
              context.read<ForgetPasswordCubit>().confirmPasswordController,
          onChanged: (value) {
            context.read<ForgetPasswordCubit>().validateStepTwo();
          },
        ),

        AnimatedCrossFade(
          firstChild: Padding(
            padding: EdgeInsets.only(top: 12.h),
            child: Text(
              context.read<ForgetPasswordCubit>().errorStepTwo ?? "",
              style: AuthText.error,
            ),
          ),
          secondChild: SizedBox(),
          crossFadeState:
              (context.read<ForgetPasswordCubit>().errorStepTwo != null)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: Duration(milliseconds: 300),
        ),
      ],
    );
  }
}
