import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/extensions.dart';
import 'package:clicks_technician/core/helper/validation_helper.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/auth/login/ui/cubit/login_cubit.dart';
import 'package:clicks_technician/features/auth/widgets/auth_photo_page.dart';
import 'package:clicks_technician/features/status/ui/cubit/status_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../../../../../core/components/app_text_field.dart';

class LoginScreen extends StatelessWidget {
  LoginScreen({super.key});
  final GlobalKey<FormState> _globalKey = GlobalKey<FormState>();
  final TextEditingController _phoneController = TextEditingController();
  final TextEditingController _passwordController = TextEditingController();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: AuthPhotoBackdrop(
        child: SafeArea(
          child: CustomScrollView(
            slivers: [
              SliverFillRemaining(
                hasScrollBody: false,
                child: Padding(
                  padding: EdgeInsets.fromLTRB(16.w, 22.h, 16.w, 34.h),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const AuthLogo(),
                      const Spacer(),
                      SizedBox(height: 24.h),
                      _buildLoginSignupWords(context),
                      SizedBox(height: 18.h),
                      _buildFormSignIn(),
                      SizedBox(height: 16.h),
                      _buildSignInButton(),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildLoginSignupWords(BuildContext context) {
    final tab = AuthText.heading();
    return Row(
      spacing: 18.w,
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        Container(
          padding: EdgeInsets.only(bottom: 4.h),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: Colors.white, width: 2.0)),
          ),
          child: Text(t('Login'), style: tab),
        ),

        InkWell(
          onTap: () {
            context.toNamed(Routes.register);
          },
          child: Container(
            padding: EdgeInsets.only(bottom: 4.h),
            child: Text(
              t('Signup'),
              style: tab.copyWith(color: Colors.white.withValues(alpha: 0.6)),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildFormSignIn() {
    return Form(
      key: _globalKey,
      child: Column(
        spacing: 14.h,
        children: [
          // A phone number is typed and read left to right in Arabic too.
          Directionality(
            textDirection: TextDirection.ltr,
            child: AppTextFormField(
              controller: _phoneController,
              hintStyle: AuthText.fieldHint,
              inputTextStyle: AuthText.field,
              contentPadding: AuthText.fieldPadding,
              // A Qatar number or an Egyptian mobile: no example digits that
              // fit one country only. An empty box was once answered with
              // "Please enter 11111111", so the field is named on its own.
              hintText: t('Mobile number'),
              validationName: t('your mobile number'),
              type: AppTextFieldType.phone,
              backgroundColor: Colors.white,
            ),
          ),
          AppTextFormField(
            controller: _passwordController,
            hintText: t("Password"),
            hintStyle: AuthText.fieldHint,
            inputTextStyle: AuthText.field,
            contentPadding: AuthText.fieldPadding,
            type: AppTextFieldType.password,
            backgroundColor: Colors.white,
            isObscureText: true,
            // The strength rule is for choosing a new password. Applied here
            // it refused accounts whose existing password does not meet it,
            // before the request ever reached the server.
            isDefaultValidation: false,
            validator: ValidationHelper.signInPassword,
          ),
        ],
      ),
    );
  }

  Widget _buildSignInButton() {
    return BlocConsumer<LoginCubit, LoginState>(
      listener: (context, state) {
        if (state is LoginError) {
          AppSnackBars.errorSnackBar(state.message);
        } else if (state is LoginSuccess) {
          AppSnackBars.successSnackBar(t("Login Successfully"));

          switch (state.applicationStatus.toLowerCase()) {
            case 'approved':
              context.offAllNamed(Routes.home);
              break;
            case 'rejected':
              context.offAllNamed(
                Routes.status,
                arguments: StatusType.rejected,
              );
              break;
            default:
              context.offAllNamed(Routes.status, arguments: StatusType.pending);
          }
        }
      },
      builder: (context, state) {
        return Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            AppButton(
              isLoading: state is LoginLoading,
              onPressed: () {
                if (_globalKey.currentState?.validate() ?? false) {
                  context.read<LoginCubit>().login(
                    _phoneController.text.trim(),
                    _passwordController.text,
                  );
                }
              },
              label: t("Sign In"),
              margin: 0,
              bgColor: SanadColors.red,
              width: 132.w,
              textColor: Colors.white,
            ),
            SizedBox(width: 12.w),
            Flexible(
              child: InkWell(
                onTap: () {
                  context.toNamed(Routes.forgetPassword);
                },
                child: Text(
                  t("Forgot password?"),
                  textAlign: TextAlign.end,
                  style: TextStyle(
                    fontFamily: 'Poppins',
                    color: Colors.white,
                    fontSize: 15.sp,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}
