import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/assets_manager.dart';
import 'package:clicks_technician/core/helper/extensions.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/auth/register/logic/services/document_photo.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:image_picker/image_picker.dart';

import '../../../../../../core/theme/text_styles.dart';

class RegisterChooseFileView extends StatefulWidget {
  const RegisterChooseFileView({
    super.key,
    required this.label,
    required this.chooseFile,
    this.chosenFile,
  });
  final String label;
  final Function(XFile? fileChosen) chooseFile;
  final XFile? chosenFile;

  @override
  State<RegisterChooseFileView> createState() => _RegisterChooseFileViewState();
}

class _RegisterChooseFileViewState extends State<RegisterChooseFileView> {
  XFile? file;

  @override
  void initState() {
    if (widget.chosenFile != null) {
      file = widget.chosenFile;
    }
    super.initState();
  }

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(SanadRadius.field.r);
    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: radius,
        side: const BorderSide(color: SanadColors.fieldLine),
      ),
      child: InkWell(
        borderRadius: radius,
        onTap: () {
          _showSelectDialog();
        },
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 10.h),
          child:
              file == null
                  ? Row(
                    children: [
                      Expanded(
                        child: Text(
                          widget.label,
                          style: TextStyle(
                            fontFamily: 'Poppins',
                            fontSize: 14.sp,
                            fontWeight: FontWeight.w500,
                            color: SanadColors.muted,
                          ),
                        ),
                      ),
                      SizedBox(width: 12.w),
                      Container(
                        width: 34.r,
                        height: 34.r,
                        alignment: Alignment.center,
                        decoration: const BoxDecoration(
                          color: SanadColors.redWash,
                          shape: BoxShape.circle,
                        ),
                        child: SvgPicture.asset(
                          AssetsManager.uploadSvg,
                          width: 18.r,
                          height: 18.r,
                          colorFilter: const ColorFilter.mode(
                            SanadColors.red,
                            BlendMode.srcIn,
                          ),
                        ),
                      ),
                    ],
                  )
                  : Row(
                    children: [
                      Expanded(
                        child: Text(
                          file?.name ?? "",
                          style: TextStyle(
                            fontFamily: 'Poppins',
                            fontSize: 14.sp,
                            fontWeight: FontWeight.w500,
                            color: SanadColors.ink,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      SizedBox(width: 12.w),
                      Icon(
                        Icons.visibility_outlined,
                        size: 22.r,
                        color: SanadColors.muted,
                      ),
                      InkWell(
                        onTap: () {
                          file = null;
                          widget.chooseFile(null);
                          setState(() {});
                        },
                        child: Padding(
                          padding: EdgeInsets.all(6.r),
                          child: Icon(
                            Icons.delete_outline,
                            size: 22.r,
                            color: SanadColors.red,
                          ),
                        ),
                      ),
                    ],
                  ),
        ),
      ),
    );
  }

  /// Picks one photo, scaled down so a phone photo of several megabytes
  /// uploads as a few hundred kilobytes, and keeps it only if the server
  /// will take it.
  Future<void> _pick(ImageSource source) async {
    final image = await ImagePicker().pickImage(
      source: source,
      maxWidth: DocumentPhoto.maxSide,
      maxHeight: DocumentPhoto.maxSide,
      imageQuality: DocumentPhoto.quality,
    );
    if (image == null) return;
    final problem = DocumentPhoto.problem(
      name: image.name,
      bytes: await image.length(),
    );
    if (problem != null) {
      AppSnackBars.errorSnackBar(problem);
      return;
    }
    file = image;
  }

  void _showSelectDialog() async {
    await showGeneralDialog(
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
                InkWell(
                  onTap: () async {
                    await _pick(ImageSource.gallery);

                    setState(() {});

                    if (context.mounted) context.pop();
                  },
                  child: Container(
                    padding: EdgeInsets.all(15),
                    decoration: BoxDecoration(
                      color: SanadColors.redWash,
                      shape: BoxShape.circle,
                      border: Border.all(color: SanadColors.redLine),
                    ),
                    child: SvgPicture.asset(
                      AssetsManager.uploadSvg,
                      colorFilter: const ColorFilter.mode(
                        SanadColors.red,
                        BlendMode.srcIn,
                      ),
                    ),
                  ),
                ),
                SizedBox(height: 15.h),
                Text(
                  t('Upload File'),
                  style: TextStyles.font14Medium.copyWith(
                    color: SanadColors.ink,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                SizedBox(height: 7.h),
                Text(
                  t('Take a photo or browse file'),
                  style: TextStyles.font12RegularBlack.copyWith(
                    color: SanadColors.muted,
                  ),
                ),
                SizedBox(height: 12.h),
                InkWell(
                  onTap: () async {
                    await _pick(ImageSource.camera);
                    setState(() {});
                    if (context.mounted) context.pop();
                  },
                  child: Container(
                    padding: EdgeInsets.only(bottom: 2.h),
                    decoration: BoxDecoration(
                      border: Border(
                        bottom: BorderSide(
                          color: SanadColors.red,
                          width: 1.0,
                        ),
                      ),
                    ),
                    child: Text(
                      t('Take Photo'),
                      style: TextStyles.font12SemiBoldMainColor.copyWith(
                        color: SanadColors.red,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );

    widget.chooseFile(file);
  }
}
