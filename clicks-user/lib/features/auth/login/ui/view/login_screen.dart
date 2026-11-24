import '../../../../../core/components/app_button.dart';
import '../../../../../core/components/app_text_field.dart';
import '../../../../../core/components/auth/auth_login_signup_tabs.dart';
import '../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../core/components/clicks_logo.dart';
import '../../../../../core/helper/app_snack_bars.dart';
import '../../../../../core/helper/extensions.dart';
import '../../../../../core/routing/routes.dart';
import '../../../../../core/theme/colors_manager.dart';
import '../../../../../core/theme/text_styles.dart';
import '../../../../../core/sos_services/sos_cubit.dart';
import '../../../../../features/auth/login/ui/cubit/login_cubit.dart';
import '../../../../../features/membership/membership_cubit.dart';
import '../../../../../features/settings/ui/cubit/settings_cubit.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../../../../../core/components/phone_number_field.dart';
import '../../../../../core/config/public_config.dart';

class LoginScreen extends StatelessWidget {
  LoginScreen({super.key});
  final GlobalKey<FormState> _globalKey = GlobalKey<FormState>();

  final phoneController = TextEditingController();
  final passController = TextEditingController();
  final dialCode = ValueNotifier<String>(PublicConfig.defaultDialCode);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      resizeToAvoidBottomInset: true,
      body: Container(
        width: MediaQuery.sizeOf(context).width,
        height: MediaQuery.sizeOf(context).height,
        decoration: authMarketingDecoration(),
        // Dark behind the text, which sits in the lower half on this screen.
        child: DecoratedBox(
          decoration: authScrim(textAtTop: false),
          child: SingleChildScrollView(
          padding: EdgeInsets.all(16),
          child: SizedBox(
            height: MediaQuery.sizeOf(context).height - 32,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: ClicksLogo(height: 32, color: Colors.white),
                ),
                SizedBox(height: 24.h),
                const AuthLoginSignupTabs(loginActive: true),
                SizedBox(height: 24.h),
                _buildFormSignIn(),
                SizedBox(height: 24.h),
                _buildSignInButton(),
                SizedBox(height: 55.h),
              ],
            ),
          ),
          ),
        ),
      ),
    );
  }

  Widget _buildFormSignIn() {
    final hint = TextStyles.font16RegularBlack.copyWith(
      color: Colors.black26,
      fontWeight: FontWeight.normal,
    );
    final fieldBorder = authFieldBorder();

    return Form(
      key: _globalKey,
      child: Column(
        spacing: 14.h,
        children: [
          PhoneNumberField(
            controller: phoneController,
            dialCode: dialCode,
            hintStyle: TextStyles.font16RegularBlack.copyWith(
              color: Colors.black26,
              fontWeight: FontWeight.normal,
            ),
            backgroundColor: Colors.white,
            enabledBorder: fieldBorder,
            focusedBorder: fieldBorder,
            errorStyle: authFieldErrorStyle(),
          ),
          AppTextFormField(
            controller: passController,
            hintText: 'auth.password'.tr(),
            hintStyle: hint,
            errorStyle: authFieldErrorStyle(),
            type: AppTextFieldType.password,
            backgroundColor: Colors.white,
            enabledBorder: fieldBorder,
            focusedBorder: fieldBorder,
            isObscureText: true,
            isDefaultValidation: false,
            validator: (value) {
              if (value == null || value.trim().isEmpty) {
                return 'auth.please_enter_password'.tr();
              }
              return null;
            },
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
          AppSnackBars.successSnackBar('auth.login_success'.tr());

          // Start this account clean. A sign-out forced by an expired or
          // blocked session only cleared the token, so the next account to
          // log in on the phone saw the previous one's name, phone and email.
          try {
            context.read<SettingsCubit>().clearProfile();
            context.read<SosCubit>().reset();
            context.read<MembershipCubit>().reset();
          } catch (_) {}

          // Through splash, not Home: a customer who was signed out
          // mid-job is resumed onto that job (scenario 12).
          context.offAllNamed(Routes.splash);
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
                    phoneController.text,
                    passController.text,
                    dialCode: dialCode.value,
                  );
                }
              },
              label: 'auth.sign_in'.tr(),
              margin: 0,
              bgColor: ColorsManager.mainColor,
              width: 100.w,
              height: 44.h,
              radius: 12.r,
              textColor: Colors.white,
              fontSize: 14.sp,
              fontWeight: FontWeight.bold,
            ),
            InkWell(
              onTap: () => context.toNamed(Routes.forgetPassword),
              child: Text(
                'auth.forgot_password'.tr(),
                style: TextStyles.font16RegularBlack.copyWith(
                  color: Colors.white,
                  fontSize: 14.sp,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}