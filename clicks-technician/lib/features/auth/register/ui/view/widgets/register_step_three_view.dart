import 'package:clicks_technician/core/components/app_text_field.dart';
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
          "Please enter the information below",
          style: AuthText.heading(size: 20),
        ),
        SizedBox(height: 14.h),

        AppTextFormField(
          hintText: "First Name",
          hintStyle: AuthText.fieldHint,
          inputTextStyle: AuthText.field,
          contentPadding: AuthText.fieldPadding,
          backgroundColor: Colors.white,
          type: AppTextFieldType.name,
          isDefaultValidation: false,
          controller: context.read<RegisterCubit>().firstNameController,
        ),
        SizedBox(height: 12.h),

        AppTextFormField(
          hintText: "Last Name",
          hintStyle: AuthText.fieldHint,
          inputTextStyle: AuthText.field,
          contentPadding: AuthText.fieldPadding,
          backgroundColor: Colors.white,
          type: AppTextFieldType.name,
          isDefaultValidation: false,
          controller: context.read<RegisterCubit>().lastNameController,
        ),
        SizedBox(height: 12.h),

        AppTextFormField(
          hintText: "Password",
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
          hintText: "Confirm Password",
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
