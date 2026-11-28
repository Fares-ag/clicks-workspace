import 'package:easy_localization/easy_localization.dart';
import '../../../../../core/components/app_button.dart';
import '../../../../../core/components/auth/auth_login_signup_tabs.dart';
import '../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../core/components/clicks_logo.dart';
import '../../../../../core/helper/app_snack_bars.dart';
import '../../../../../core/helper/extensions.dart';
import '../../../../../core/routing/routes.dart';
import '../../../../../core/theme/colors_manager.dart';
import '../../../../../features/auth/register/ui/cubit/register_cubit.dart';
import '../../../../../features/auth/register/ui/view/widgets/register_step_one_view.dart';
import '../../../../../features/auth/register/ui/view/widgets/register_step_three_view.dart';
import '../../../../../features/auth/register/ui/view/widgets/register_step_two_view.dart';
import '../../../../../features/auth/register/ui/view/widgets/register_steps_view.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class RegisterScreen extends StatelessWidget {
  const RegisterScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) RegisterStepsView.handleBack(context);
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
            child: BlocConsumer<RegisterCubit, RegisterState>(
              listener: (context, state) {
                if (state is ErrorRegisterState) {
                  AppSnackBars.errorSnackBar(state.message);
                } else if (state is SuccessRegisterState) {
                  AppSnackBars.successSnackBar(
                    context.read<RegisterCubit>().restoredAccount
                        ? 'errors.ACCOUNT_RESTORED'.tr()
                        : 'auth.account_created'.tr(),
                  );
                  context.offAllNamed(Routes.registerSuccess);
                } else if (context.read<RegisterCubit>().step == 4 &&
                    state is ChangeProgressRegister) {
                  context.read<RegisterCubit>().createAccount();
                }
              },
              builder: (context, state) {
                if (state is LoadingRegisterState) {
                  return const Center(
                    child: CircularProgressIndicator(color: Colors.white),
                  );
                }

                final cubit = context.read<RegisterCubit>();
                final showMarketingChrome =
                    cubit.step == 1 && !cubit.showOTPView;

                return Column(
                  children: [
                    if (!showMarketingChrome)
                      RegisterStepsView(darkHero: true),
                    if (showMarketingChrome) ...[
                      Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: ClicksLogo(height: 20, color: Colors.white),
                      ),
                      SizedBox(height: 24.h),
                      const AuthLoginSignupTabs(loginActive: false),
                      SizedBox(height: 16.h),
                    ],
                    Expanded(
                      child: SingleChildScrollView(
                        child: _buildRegisterSteps(context),
                      ),
                    ),
                    SizedBox(height: 12.h),
                    _buildRegisterButtons(context),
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

  Widget _buildRegisterButtons(BuildContext context) {
    switch (context.read<RegisterCubit>().step) {
      case 1:
        if (context.read<RegisterCubit>().showOTPView) {
          bool valid = context.read<RegisterCubit>().stepOTPValid;

          return AppButton(
            label: 'auth.confirm_otp'.tr(),
            onPressed: () {
              if (valid) {
                context.read<RegisterCubit>().verifyOtpCode();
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
          bool valid = context.read<RegisterCubit>().stepOneValid;
          return AppButton(
            label: 'common.next'.tr(),
            onPressed: () {
              if (valid) {
                context.read<RegisterCubit>().sendOtpToPhone();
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
        bool valid = context.read<RegisterCubit>().stepTwoValid;

        return AppButton(
          label: 'common.next'.tr(),
          onPressed: () {
            if (valid) {
              // Only from this step: a double tap must not skip the next one.
              final cubit = context.read<RegisterCubit>();
              if (cubit.step == 2) cubit.nextStep();
            } else {
              AppSnackBars.errorSnackBar('auth.invalid_email'.tr());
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
      case 3:
        bool valid = context.read<RegisterCubit>().stepThreeValid;

        return AppButton(
          label: 'common.submit'.tr(),
          onPressed: () {
            if (valid) {
              final cubit = context.read<RegisterCubit>();
              if (cubit.step == 3) cubit.nextStep();
            } else {
              AppSnackBars.errorSnackBar(
                context.read<RegisterCubit>().errorStepThree ??
                    'auth.enter_all_data'.tr(),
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

  Widget _buildRegisterSteps(BuildContext context) {
    switch (context.read<RegisterCubit>().step) {
      case 1:
        return const RegisterStepOneView();
      case 2:
        return const RegisterStepTwoView();
      case 3:
        return const RegisterStepThreeView();

      default:
        return const RegisterStepThreeView();
    }
  }
}