import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_technician/features/auth/widgets/auth_photo_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class RegisterStepTwoView extends StatelessWidget {
  const RegisterStepTwoView({super.key});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(t("Please Enter Your Email"), style: AuthText.heading()),
        SizedBox(height: 14.h),

        AppTextFormField(
          hintText: t("email address"),
          hintStyle: AuthText.fieldHint,
          inputTextStyle: AuthText.field,
          contentPadding: AuthText.fieldPadding,
          backgroundColor: Colors.white,
          type: AppTextFieldType.email,
          isDefaultValidation: false,
          controller: context.read<RegisterCubit>().emailController,
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepTwo();
          },
        ),
        SizedBox(height: 8.h),

        AnimatedCrossFade(
          firstChild: Text(
            t("*Please enter valid Email Address"),
            style: AuthText.error,
          ),
          secondChild: SizedBox(),
          crossFadeState:
              (context.read<RegisterCubit>().emailController.text.isNotEmpty &&
                      !context.read<RegisterCubit>().stepTwoValid)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: Duration(milliseconds: 300),
        ),
      ],
    );
  }
}
