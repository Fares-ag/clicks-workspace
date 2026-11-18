import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/helper/extensions.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../../../../../../core/theme/text_styles.dart';
import '../../cubit/register_cubit.dart';

class RegisterStepsView extends StatelessWidget {
  const RegisterStepsView({super.key, this.darkHero = false});

  final bool darkHero;

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<RegisterCubit>();
    final showBack = cubit.step > 1 ||
        (cubit.step == 1 && cubit.showOTPView);

    return Column(
      children: [
        SizedBox(height: 8.h),
        LinearProgressIndicator(
          value: cubit.step / 5,
          borderRadius: BorderRadius.circular(4.r),
          minHeight: 6.h,
          backgroundColor: darkHero ? Colors.white24 : null,
          color: darkHero ? Colors.white : null,
        ),
        if (showBack) ...[
          SizedBox(height: 20.h),
          // A fixed height: on the dark background the title is left out,
          // and a Stack holding only the positioned arrow has no size of its
          // own. Inside a Column that is an unbounded height and the whole
          // step failed to lay out.
          SizedBox(
            height: 24.h,
            width: double.infinity,
            child: Stack(
            children: [
              Positioned.directional(
                textDirection: Directionality.of(context),
                start: 0,
                top: 0,
                bottom: 0,
                child: GestureDetector(
                  onTap: () => handleBack(context),
                  child: Icon(
                    Icons.arrow_back,
                    size: 18,
                    color: darkHero ? Colors.white : Colors.black,
                  ),
                ),
              ),
              if (!darkHero)
                Center(
                  child: Text(
                    'auth.sign_up'.tr(),
                    style: TextStyles.font16RegularBlack.copyWith(
                      fontWeight: FontWeight.bold,
                      color: Colors.black,
                    ),
                  ),
                ),
            ],
            ),
          ),
        ],
        SizedBox(height: 12.h),
      ],
    );
  }

  /// One step back, or the "leave sign-up?" question on the first step.
  /// Shared by the arrow and the phone's Back button, which used to close
  /// sign-up outright and throw away the entered details and the SMS code.
  static void handleBack(BuildContext context) {
    final cubit = context.read<RegisterCubit>();
    if (cubit.state is LoadingRegisterState) return;
    if (cubit.step == 1) {
      if (cubit.showOTPView) {
        cubit.changeOTPview();
      } else {
        _showExitDialog(context);
      }
    } else {
      cubit.previousStep();
    }
  }

  static void _showExitDialog(BuildContext context) async {
    var exit = await showGeneralDialog<bool>(
      context: context,
      barrierDismissible: false,
      barrierLabel: '',
      barrierColor: Colors.black54,
      transitionDuration: const Duration(milliseconds: 300),
      pageBuilder: (context, animation1, animation2) {
        return Container();
      },
      transitionBuilder: (context, animation1, animation2, widget) {
        return ScaleTransition(
          scale: Tween<double>(begin: 0.5, end: 1.0).animate(
            CurvedAnimation(parent: animation1, curve: Curves.elasticOut),
          ),
          child: AlertDialog(
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(25),
            ),
            elevation: 15,
            backgroundColor: Colors.white,
            contentPadding: const EdgeInsets.all(25),
            title: Column(
              children: [
                Container(
                  padding: const EdgeInsets.all(15),
                  decoration: BoxDecoration(
                    color: Colors.red.withValues(alpha: 0.1),
                    shape: BoxShape.circle,
                  ),
                  child: const Icon(
                    Icons.exit_to_app_rounded,
                    color: Colors.red,
                    size: 35,
                  ),
                ),
                const SizedBox(height: 15),
                Text(
                  'auth.close_registration'.tr(),
                  style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 22,
                    color: Colors.black87,
                  ),
                ),
              ],
            ),
            content: Text(
              'auth.leave_confirm'.tr(),
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 16,
                color: Colors.grey[600],
                height: 1.4,
              ),
            ),
            actions: [
              Row(
                children: [
                  Expanded(
                    child: TextButton(
                      style: TextButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 15),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(20),
                          side: BorderSide(color: Colors.grey[300]!),
                        ),
                      ),
                      onPressed: () {
                        Navigator.of(context).pop(false);
                      },
                      child: Text(
                        'auth.no_stay'.tr(),
                        style: TextStyle(
                          color: Colors.grey[700],
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 15),
                  Expanded(
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.red,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 15),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(20),
                        ),
                        elevation: 5,
                      ),
                      onPressed: () {
                        Navigator.of(context).pop(true);
                      },
                      child: Text(
                        'auth.sure_exit'.tr(),
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        );
      },
    );

    if (exit != null && exit == true) {
      if (context.mounted) context.pop();
    }
  }
}