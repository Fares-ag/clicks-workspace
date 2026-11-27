import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/extensions.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/features/auth/widgets/auth_photo_page.dart';
import 'package:clicks_technician/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_technician/features/auth/register/ui/view/widgets/register_step_five_view.dart';
import 'package:clicks_technician/features/auth/register/ui/view/widgets/register_step_four_view.dart';
import 'package:clicks_technician/features/auth/register/ui/view/widgets/register_step_one_view.dart';
import 'package:clicks_technician/features/auth/register/ui/view/widgets/register_step_three_view.dart';
import 'package:clicks_technician/features/auth/register/ui/view/widgets/register_step_two_view.dart';
import 'package:clicks_technician/features/auth/register/ui/view/widgets/register_steps_view.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class RegisterScreen extends StatelessWidget {
  const RegisterScreen({super.key});

  @override
  Widget build(BuildContext context) {
    // The phone's Back button does what the arrow on screen does. Left alone
    // it closed sign-up from any step and what was typed was lost.
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) RegisterStepsView.goBack(context);
      },
      child: _buildScreen(context),
    );
  }

  Widget _buildScreen(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: AuthPhotoBackdrop(
        child: BlocConsumer<RegisterCubit, RegisterState>(
          listener: (context, state) {
            if (state is RegisterError) {
              AppSnackBars.errorSnackBar(state.message);
            }
            if (state is RegisterSuccess || context.read<RegisterCubit>().step == 5) {
              context.offAllNamed(Routes.registerSuccess);
            }
          },
          builder: (context, state) {
            // The longer steps carry their own shade over the photo.
            final step = context.read<RegisterCubit>().step;
            final shaded = step == 3 || step == 4;
            return Column(
              children: [
                SafeArea(
                  bottom: false,
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(16.w, 6.h, 16.w, 0),
                    child: RegisterStepsView(),
                  ),
                ),
                Expanded(
                  child: AuthStepBody(
                    shaded: shaded,
                    child: _buildRegisterSteps(context),
                  ),
                ),
                Container(
                  color: AuthFormShade.bottom(shaded),
                  padding: EdgeInsets.fromLTRB(
                    16.w,
                    16.h,
                    16.w,
                    34.h + MediaQuery.paddingOf(context).bottom,
                  ),
                  child: _buildRegisterButtons(context),
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _buildRegisterButtons(BuildContext context) {
    final cubit = context.read<RegisterCubit>();
    final loading = cubit.isLoading || context.watch<RegisterCubit>().state is RegisterLoading;

    switch (cubit.step) {
      case 1:
        if (cubit.showOTPView) {
          final valid = cubit.stepOTPValid;
          return AuthStepButton(
            label: t("Confirm"),
            valid: valid,
            isLoading: loading,
            onPressed: () {
              if (valid) {
                cubit.verifyOtp();
              } else {
                AppSnackBars.errorSnackBar(t("Please Enter Valid OTP"));
              }
            },
          );
        } else {
          final valid = cubit.stepOneValid;
          return AuthStepButton(
            label: t("Send OTP"),
            valid: valid,
            isLoading: loading,
            onPressed: () {
              if (valid) {
                cubit.sendOtp();
              } else {
                AppSnackBars.errorSnackBar(
                  t("Please Enter Valid Phone Number"),
                );
              }
            },
          );
        }

      case 2:
        final valid = cubit.stepTwoValid;
        return AuthStepButton(
          label: t("Next"),
          valid: valid,
          onPressed: () {
            if (valid) {
              cubit.nextStep();
            } else {
              AppSnackBars.errorSnackBar(
                t("Please Enter Valid Email Address"),
              );
            }
          },
        );
      case 3:
        final valid = cubit.stepThreeValid;
        return AuthStepButton(
          label: t("Next"),
          valid: valid,
          onPressed: () {
            if (valid) {
              cubit.nextStep();
            } else {
              AppSnackBars.errorSnackBar(
                cubit.errorStepThree ?? t("Please Enter all data required"),
              );
            }
          },
        );
      case 4:
        final valid = cubit.stepFourValid;
        return AuthStepButton(
          label: t("Submit"),
          valid: valid,
          isLoading: loading,
          onPressed: () {
            if (valid) {
              cubit.submitRegistration();
            } else {
              AppSnackBars.errorSnackBar(t("Upload All Images Required"));
            }
          },
        );

      default:
        return const SizedBox();
    }
  }

  Widget _buildRegisterSteps(BuildContext context) {
    switch (context.read<RegisterCubit>().step) {
      case 1:
        return RegisterStepOneView();
      case 2:
        return RegisterStepTwoView();
      case 3:
        return RegisterStepThreeView();
      case 4:
        return RegisterStepFourView();
      case 5:
        return RegisterStepFiveView();
      default:
        return RegisterStepOneView();
    }
  }
}
