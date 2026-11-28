import 'package:easy_localization/easy_localization.dart';
import '../../../../../core/components/app_button.dart';
import '../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../core/helper/app_snack_bars.dart';
import '../../../../../core/helper/extensions.dart';
import '../../../../../core/routing/routes.dart';
import '../../../../../core/theme/colors_manager.dart';
import '../../../../../features/auth/forget_password/ui/view/widgets/forget_password_step_one_view.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../cubit/forget_password_cubit.dart';
import 'widgets/forget_password_step_two_view.dart';
import 'widgets/forget_password_steps_view.dart';

class ForgetPasswordScreen extends StatelessWidget {
  const ForgetPasswordScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) ForgetPasswordStepsView.handleBack(context);
      },
      child: _buildScaffold(context),
    );
  }

  Widget _buildScaffold(BuildContext context) {
    return Scaffold(
      resizeToAvoidBottomInset: true,
      body: Container(
        width: MediaQuery.sizeOf(context).width,
        height: MediaQuery.sizeOf(context).height,
        decoration: authMarketingDecoration(),
        // Dark behind the text, which starts at the top on this screen.
        child: DecoratedBox(
          decoration: authScrim(textAtTop: true),
          child: SafeArea(
          child: Padding(
            padding: EdgeInsets.all(16),
            child: BlocConsumer<ForgetPasswordCubit, ForgetPasswordState>(
              listener: (context, state) {
                if (state is ForgetPasswordError) {
                  AppSnackBars.errorSnackBar(state.message);
                }
                if (state is ForgetPasswordSuccess) {
                  AppSnackBars.successSnackBar('auth.password_reset_success'.tr());
                  context.offAllNamed(Routes.login);
                }
              },
              builder: (context, state) {
                return Column(
                  children: [
                    const ForgetPasswordStepsView(darkHero: true),
                    Expanded(
                      child: SingleChildScrollView(
                        child: _buildForm(context),
                      ),
                    ),
                    SizedBox(height: 12.h),
                    _buildForgetPasswordButtons(context),
                  ],
                );
              },
            ),
          ),
          ),
        ),
      ),
    );
  }

  Widget _buildForgetPasswordButtons(BuildContext context) {
    final cubit = context.read<ForgetPasswordCubit>();
    final loading = cubit.isLoading || stateIsLoading(context);

    switch (cubit.step) {
      case 1:
        if (cubit.showOTPView) {
          final valid = cubit.stepOTPValid;
          return AppButton(
            label: 'common.submit'.tr(),
            isLoading: loading,
            onPressed: () {
              if (valid) {
                cubit.verifyResetOtp();
              } else {
                AppSnackBars.errorSnackBar('auth.invalid_otp'.tr());
              }
            },
            width: double.infinity,
            borderColor: valid ? null : Colors.white38,
            bgColor: !valid ? Colors.transparent : ColorsManager.mainColor,
            textColor: !valid ? Colors.white70 : Colors.white,
            margin: 0,
            fontWeight: FontWeight.w400,
            elevation: 0,
            radius: 12.r,
          );
        } else {
          final valid = cubit.stepOneValid;
          return AppButton(
            label: 'common.next'.tr(),
            isLoading: loading,
            onPressed: () {
              if (valid) {
                cubit.sendResetOtp();
              } else {
                AppSnackBars.errorSnackBar('auth.invalid_phone'.tr());
              }
            },
            width: double.infinity,
            borderColor: valid ? null : Colors.white38,
            bgColor: !valid ? Colors.transparent : ColorsManager.mainColor,
            textColor: !valid ? Colors.white70 : Colors.white,
            margin: 0,
            fontWeight: FontWeight.w400,
            elevation: 0,
            radius: 12.r,
          );
        }

      case 2:
      case 3:
        final valid = cubit.stepTwoValid;
        return AppButton(
          isLoading: loading,
          label: 'common.next'.tr(),
          onPressed: () {
            if (valid) {
              cubit.resetPassword();
            } else {
              AppSnackBars.errorSnackBar(
                cubit.errorStepTwo ?? 'auth.enter_all_data'.tr(),
              );
            }
          },
          width: double.infinity,
          borderColor: valid ? null : Colors.white38,
          bgColor: !valid ? Colors.transparent : ColorsManager.mainColor,
          textColor: !valid ? Colors.white70 : Colors.white,
          margin: 0,
          fontWeight: FontWeight.w400,
          elevation: 0,
          radius: 12.r,
        );

      default:
        return const SizedBox();
    }
  }

  bool stateIsLoading(BuildContext context) =>
      context.watch<ForgetPasswordCubit>().state is ForgetPasswordLoading;

  Widget _buildForm(BuildContext context) {
    switch (context.read<ForgetPasswordCubit>().step) {
      case 1:
        return const ForgetPasswordStepOneView();
      case 2:
      case 3:
        return const ForgetPasswordStepTwoView();
      default:
        return const ForgetPasswordStepOneView();
    }
  }
}