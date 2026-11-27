import 'package:clicks_technician/core/helper/extensions.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/features/auth/forget_password/ui/view/widgets/forget_password_step_one_view.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../../../../../core/l10n/tr.dart';
import '../../../../../core/theme/sanad_tokens.dart';
import '../../../widgets/auth_photo_page.dart';
import '../../../../../core/helper/app_snack_bars.dart';
import '../cubit/forget_password_cubit.dart';
import 'widgets/forget_password_step_two_view.dart';
import 'widgets/forget_password_steps_view.dart';

class ForgetPasswordScreen extends StatelessWidget {
  const ForgetPasswordScreen({super.key});

  @override
  Widget build(BuildContext context) {
    // The phone's Back button does what the arrow on screen does. Left alone
    // it closed the reset from any step and what was typed was lost.
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) ForgetPasswordStepsView.goBack(context);
      },
      child: _buildScreen(context),
    );
  }

  /// The code ran out while the new password was being typed. Offers a new
  /// one; the password stays typed, so only the code is entered again.
  Future<void> _offerNewCode(BuildContext context) async {
    final cubit = context.read<ForgetPasswordCubit>();
    final send = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(t('Code expired')),
        content: Text(
          t('Your code has expired. Send a new code to your phone?'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(t('Cancel'),
                style: TextStyle(color: SanadColors.muted)),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(t('Send new code'),
                style: TextStyle(color: SanadColors.red)),
          ),
        ],
      ),
    );
    if (send != true) return;
    if (await cubit.sendResetOtp()) {
      AppSnackBars.successSnackBar(t("A new code was sent"));
    }
  }

  Widget _buildScreen(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: AuthPhotoBackdrop(
        child: BlocConsumer<ForgetPasswordCubit, ForgetPasswordState>(
          listener: (context, state) {
            if (state is ForgetPasswordError) {
              AppSnackBars.errorSnackBar(state.message);
            }
            if (state is ForgetPasswordCodeExpired) {
              _offerNewCode(context);
            }
            if (state is ForgetPasswordSuccess) {
              AppSnackBars.successSnackBar(t("Password reset successfully"));
              context.offAllNamed(Routes.login);
            }
          },
          builder: (context, state) {
            return Column(
              children: [
                SafeArea(
                  bottom: false,
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(16.w, 6.h, 16.w, 0),
                    child: ForgetPasswordStepsView(),
                  ),
                ),
                Expanded(child: AuthStepBody(child: _buildForm(context))),
                Padding(
                  padding: EdgeInsets.fromLTRB(
                    16.w,
                    16.h,
                    16.w,
                    34.h + MediaQuery.paddingOf(context).bottom,
                  ),
                  child: _buildForgetPasswordButtons(context),
                ),
              ],
            );
          },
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
          return AuthStepButton(
            label: t("Submit"),
            valid: valid,
            isLoading: loading,
            onPressed: () {
              if (valid) {
                cubit.verifyResetOtp();
              } else {
                AppSnackBars.errorSnackBar(t("Please Enter Valid OTP"));
              }
            },
          );
        } else {
          final valid = cubit.stepOneValid;
          return AuthStepButton(
            label: t("Next"),
            valid: valid,
            isLoading: loading,
            onPressed: () {
              if (valid) {
                cubit.sendResetOtp();
              } else {
                AppSnackBars.errorSnackBar(
                  t("Please Enter Valid Phone Number"),
                );
              }
            },
          );
        }

      case 2:
      case 3:
        final valid = cubit.stepTwoValid;
        return AuthStepButton(
          label: t("Reset Password"),
          valid: valid,
          isLoading: loading,
          onPressed: () {
            if (valid) {
              cubit.resetPassword();
            } else {
              AppSnackBars.errorSnackBar(
                cubit.errorStepTwo ?? t("Please Enter all data required"),
              );
            }
          },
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
        return ForgetPasswordStepOneView();
      case 2:
      case 3:
        return ForgetPasswordStepTwoView();
      default:
        return ForgetPasswordStepOneView();
    }
  }
}
