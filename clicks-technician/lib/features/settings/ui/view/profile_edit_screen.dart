import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/extensions.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Edit technician profile (firstName, lastName, email). The phone number is
/// shown but only the office can change it.
class ProfileEditScreen extends StatefulWidget {
  const ProfileEditScreen({super.key, required this.profile});

  final Map<String, dynamic> profile;

  @override
  State<ProfileEditScreen> createState() => _ProfileEditScreenState();
}

class _ProfileEditScreenState extends State<ProfileEditScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _firstNameCtrl;
  late final TextEditingController _lastNameCtrl;
  late final TextEditingController _emailCtrl;
  late final TextEditingController _phoneCtrl;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _firstNameCtrl =
        TextEditingController(text: widget.profile['firstName']?.toString() ?? '');
    _lastNameCtrl =
        TextEditingController(text: widget.profile['lastName']?.toString() ?? '');
    _emailCtrl =
        TextEditingController(text: widget.profile['email']?.toString() ?? '');
    // Shown as the account holds it; it cannot be edited here and is never
    // sent, so it is written for reading: left to right in Arabic too.
    _phoneCtrl = TextEditingController(
      text: ltrText(widget.profile['phone']?.toString() ?? ''),
    );
  }

  @override
  void dispose() {
    _firstNameCtrl.dispose();
    _lastNameCtrl.dispose();
    _emailCtrl.dispose();
    _phoneCtrl.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _saving = true);
    try {
      final res = await DioHelper.putData(
        url: EndPoints.profile,
        data: {
          'firstName': _firstNameCtrl.text.trim(),
          'lastName': _lastNameCtrl.text.trim(),
          'email': _emailCtrl.text.trim(),
        },
      );
      if (res.statusCode == 200) {
        AppSnackBars.successSnackBar(t('Profile updated'));
        if (mounted) context.pop(true);
      } else {
        AppSnackBars.errorSnackBar(
          DioHelper.errorMessage(res) ?? t('Failed to update profile'),
        );
      }
    } catch (_) {
      AppSnackBars.errorSnackBar(t('Failed to update profile'));
    }
    if (mounted) setState(() => _saving = false);
  }

  @override
  Widget build(BuildContext context) {
    final label = TextStyle(
      fontFamily: 'Poppins',
      fontSize: 12.sp,
      fontWeight: FontWeight.w600,
      color: SanadColors.muted,
    );
    final input = TextStyle(
      fontFamily: 'Poppins',
      fontSize: 15.sp,
      color: SanadColors.ink,
    );
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: t('Edit Profile')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 24.h),
          children: [
            AppTextFormField(
              nameText: t('First name'),
              nameTextStyle: label,
              inputTextStyle: input,
              hintText: t('First name'),
              type: AppTextFieldType.name,
              controller: _firstNameCtrl,
            ),
            SizedBox(height: 4.h),
            AppTextFormField(
              nameText: t('Last name'),
              nameTextStyle: label,
              inputTextStyle: input,
              hintText: t('Last name'),
              type: AppTextFieldType.name,
              controller: _lastNameCtrl,
            ),
            SizedBox(height: 4.h),
            AppTextFormField(
              nameText: t('Email'),
              nameTextStyle: label,
              inputTextStyle: input,
              hintText: t('Email'),
              type: AppTextFieldType.email,
              controller: _emailCtrl,
            ),
            SizedBox(height: 4.h),
            // The phone number is the sign-in name and where reset codes go,
            // so the server does not let this screen change it. It used to
            // be editable here and "Profile updated" was shown regardless.
            AppTextFormField(
              nameText: t('Phone'),
              nameTextStyle: label,
              hintText: t('Phone'),
              type: AppTextFieldType.phone,
              controller: _phoneCtrl,
              enabled: false,
              isDefaultValidation: false,
              backgroundColor: SanadColors.ground,
              inputTextStyle: input.copyWith(color: SanadColors.faint),
            ),
            SizedBox(height: 6.h),
            Text(
              t('To change your phone number, contact the office.'),
              style: TextStyle(
                fontFamily: 'Poppins',
                fontSize: 12.sp,
                color: SanadColors.muted,
              ),
            ),
            SizedBox(height: 24.h),
            AppButton(
              onPressed: _saving ? null : _save,
              label: _saving ? t('Saving…') : t('Save'),
              isLoading: _saving,
              margin: 0,
              width: double.infinity,
              bgColor: SanadColors.red,
              textColor: Colors.white,
            ),
          ],
        ),
      ),
    );
  }
}
