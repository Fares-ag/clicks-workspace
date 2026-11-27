import 'package:clicks_technician/core/helper/extensions.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/auth/widgets/auth_photo_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../../cubit/register_cubit.dart';

class RegisterStepsView extends StatelessWidget {
  const RegisterStepsView({super.key});

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        LinearProgressIndicator(
          value: context.read<RegisterCubit>().step / 5,
          borderRadius: BorderRadius.circular(99),
          minHeight: 6.h,
          color: SanadColors.red,
          backgroundColor: Colors.white.withValues(alpha: 0.4),
        ),
        SizedBox(height: 14.h),
        AuthTopBar(title: t("Sign Up"), onBack: () => goBack(context)),
      ],
    );
  }

  /// What Back does at each step, for the arrow on screen and the phone's
  /// Back button alike: one step back, and on the first step leave sign-up,
  /// asking first if a phone number has been typed.
  static void goBack(BuildContext context) {
    final cubit = context.read<RegisterCubit>();
    if (cubit.step != 1) {
      cubit.previousStep();
    } else if (cubit.showOTPView) {
      cubit.changeOTPview();
    } else if (cubit.phoneController.text.trim().isEmpty) {
      context.pop();
    } else {
      _showExitDialog(context);
    }
  }

  static void _showExitDialog(BuildContext context) async {
    var exit = await showGeneralDialog<bool>(
      context: context,
      barrierDismissible: false,
      barrierLabel: '',
      barrierColor: Colors.black54,
      transitionDuration: Duration(milliseconds: 300),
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
              borderRadius: BorderRadius.circular(SanadRadius.dialog),
            ),
            elevation: 0,
            backgroundColor: SanadColors.ground,
            contentPadding: EdgeInsets.all(22),
            title: Column(
              children: [
                Container(
                  padding: EdgeInsets.all(15),
                  decoration: BoxDecoration(
                    color: SanadColors.redWash,
                    shape: BoxShape.circle,
                    border: Border.all(color: SanadColors.redLine),
                  ),
                  child: Icon(
                    Icons.exit_to_app_rounded,
                    color: SanadColors.red,
                    size: 35,
                  ),
                ),
                SizedBox(height: 15),
                Text(
                  t('Close Registeration Process'),
                  style: TextStyle(
                    fontFamily: 'Poppins',
                    fontWeight: FontWeight.w700,
                    fontSize: 19,
                    color: SanadColors.ink,
                  ),
                ),
              ],
            ),
            content: Text(
              t('Are you sure you want to leave?\nYour progress won\'t be saved.'),
              textAlign: TextAlign.center,
              style: TextStyle(
                fontFamily: 'Poppins',
                fontSize: 14,
                color: SanadColors.muted,
                height: 1.4,
              ),
            ),
            actions: [
              Row(
                children: [
                  Expanded(
                    child: TextButton(
                      style: TextButton.styleFrom(
                        minimumSize: Size.fromHeight(SanadSizes.buttonHeight),
                        shape: RoundedRectangleBorder(
                          borderRadius:
                              BorderRadius.circular(SanadRadius.button),
                          side: BorderSide(color: SanadColors.red),
                        ),
                      ),
                      onPressed: () {
                        Navigator.of(context).pop(false);
                      },
                      child: Text(
                        t('No, Stay'),
                        style: TextStyle(
                          fontFamily: 'Poppins',
                          color: SanadColors.red,
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
                  SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: SanadColors.red,
                        foregroundColor: Colors.white,
                        minimumSize: Size.fromHeight(SanadSizes.buttonHeight),
                        shape: RoundedRectangleBorder(
                          borderRadius:
                              BorderRadius.circular(SanadRadius.button),
                        ),
                        elevation: 0,
                      ),
                      onPressed: () {
                        Navigator.of(context).pop(true);
                      },
                      child: Text(
                        t('Sure, Exit'),
                        style: TextStyle(
                          fontFamily: 'Poppins',
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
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
