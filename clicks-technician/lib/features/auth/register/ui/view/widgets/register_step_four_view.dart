import 'dart:io';

import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/auth/widgets/auth_photo_page.dart';
import 'package:clicks_technician/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_technician/features/auth/register/ui/view/widgets/register_choose_file_view.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:image_picker/image_picker.dart';

class RegisterStepFourView extends StatelessWidget {
  const RegisterStepFourView({super.key});

  @override
  Widget build(BuildContext context) {
    if (context.read<RegisterCubit>().fileOrderNumber != 0) {
      late File f;

      switch (context.read<RegisterCubit>().fileOrderNumber) {
        case 1:
          f = File(context.read<RegisterCubit>().profilePicture!.path);
          break;
        case 2:
          f = File(context.read<RegisterCubit>().drivingLicenseFront!.path);
          break;
        case 3:
          f = File(context.read<RegisterCubit>().drivingLicenseBack!.path);
          break;
        case 4:
          f = File(context.read<RegisterCubit>().workPermitFront!.path);
          break;
        case 5:
          f = File(context.read<RegisterCubit>().workPermitBack!.path);
          break;
        default:
      }

      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            t("Check your uploaded documents"),
            style: AuthText.heading(size: 20),
          ),
          SizedBox(height: 14.h),

          Container(
            height: 300.h,
            decoration: BoxDecoration(
              color: SanadColors.card,
              border: Border.all(color: SanadColors.line),
              borderRadius: BorderRadius.circular(SanadRadius.card.r),
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                CircleAvatar(
                  radius: 60.r,
                  // Decoded at about the size it is drawn, not full size.
                  backgroundImage: ResizeImage(FileImage(f), width: 360),
                ),
                SizedBox(height: 16.h),
                Row(
                  children: [
                    SizedBox(width: 24.w),
                    Expanded(
                      child: AppButton(
                        onPressed: () {
                          switch (context
                              .read<RegisterCubit>()
                              .fileOrderNumber) {
                            case 1:
                              context.read<RegisterCubit>().profilePicture =
                                  null;
                              context.read<RegisterCubit>().validateStepFour();
                              context.read<RegisterCubit>().startChooseFile(0);
                              break;
                            case 2:
                              context
                                  .read<RegisterCubit>()
                                  .drivingLicenseFront = null;
                              context.read<RegisterCubit>().validateStepFour();
                              context.read<RegisterCubit>().startChooseFile(0);
                              break;
                            case 3:
                              context.read<RegisterCubit>().drivingLicenseBack =
                                  null;
                              context.read<RegisterCubit>().validateStepFour();
                              context.read<RegisterCubit>().startChooseFile(0);
                              break;
                            case 4:
                              context.read<RegisterCubit>().workPermitFront =
                                  null;
                              context.read<RegisterCubit>().validateStepFour();
                              context.read<RegisterCubit>().startChooseFile(0);
                              break;
                            case 5:
                              context.read<RegisterCubit>().workPermitBack =
                                  null;
                              context.read<RegisterCubit>().validateStepFour();
                              context.read<RegisterCubit>().startChooseFile(0);
                              break;
                            default:
                          }
                        },
                        label: t("Retake"),
                        bgColor: SanadColors.card,
                        margin: 0,
                        borderColor: SanadColors.red,
                        elevation: 0,
                        textColor: SanadColors.red,
                      ),
                    ),
                    SizedBox(width: 13.w),
                    Expanded(
                      child: AppButton(
                        onPressed: () {
                          context.read<RegisterCubit>().startChooseFile(0);
                        },
                        label: t("Confirm"),
                        bgColor: SanadColors.red,
                        textColor: Colors.white,
                        margin: 0,
                        elevation: 0,
                      ),
                    ),
                    SizedBox(width: 24.w),
                  ],
                ),
              ],
            ),
          ),
        ],
      );
    }

    // The sign-up screen scrolls the step when it is taller than the space.
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          t("Final Step! Upload your documents to complete your registration"),
          style: AuthText.heading(size: 20),
        ),
        SizedBox(height: 14.h),

        RegisterChooseFileView(
          label: t("Profile Picture"),
          chosenFile: context.read<RegisterCubit>().profilePicture,
          chooseFile: (XFile? fileChosen) {
            if (fileChosen != null) {
              context.read<RegisterCubit>().startChooseFile(1);
            }
            context.read<RegisterCubit>().profilePicture = fileChosen;
            context.read<RegisterCubit>().validateStepFour();
          },
        ),
        SizedBox(height: 10.h),
        RegisterChooseFileView(
          label: t("Driver License (Front)"),
          chosenFile: context.read<RegisterCubit>().drivingLicenseFront,

          chooseFile: (XFile? fileChosen) {
            if (fileChosen != null) {
              context.read<RegisterCubit>().startChooseFile(2);
            }
            context.read<RegisterCubit>().drivingLicenseFront = fileChosen;
            context.read<RegisterCubit>().validateStepFour();
          },
        ),
        SizedBox(height: 10.h),
        RegisterChooseFileView(
          label: t("Driver License (Back)"),
          chosenFile: context.read<RegisterCubit>().drivingLicenseBack,

          chooseFile: (XFile? fileChosen) {
            if (fileChosen != null) {
              context.read<RegisterCubit>().startChooseFile(3);
            }
            context.read<RegisterCubit>().drivingLicenseBack = fileChosen;
            context.read<RegisterCubit>().validateStepFour();
          },
        ),
        SizedBox(height: 10.h),
        RegisterChooseFileView(
          label: t("Work Permit (Front)"),
          chosenFile: context.read<RegisterCubit>().workPermitFront,

          chooseFile: (XFile? fileChosen) {
            if (fileChosen != null) {
              context.read<RegisterCubit>().startChooseFile(4);
            }
            context.read<RegisterCubit>().workPermitFront = fileChosen;
            context.read<RegisterCubit>().validateStepFour();
          },
        ),
        SizedBox(height: 10.h),
        RegisterChooseFileView(
          label: t("Work Permit (Back)"),
          chosenFile: context.read<RegisterCubit>().workPermitBack,

          chooseFile: (XFile? fileChosen) {
            if (fileChosen != null) {
              context.read<RegisterCubit>().startChooseFile(5);
            }
            context.read<RegisterCubit>().workPermitBack = fileChosen;
            context.read<RegisterCubit>().validateStepFour();
          },
        ),
      ],
    );
  }
}
