import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Contact form (soft launch — submissions not sent yet).
class ContactUsScreen extends StatefulWidget {
  const ContactUsScreen({super.key});

  @override
  State<ContactUsScreen> createState() => _ContactUsScreenState();
}

class _ContactUsScreenState extends State<ContactUsScreen> {
  final _formKey = GlobalKey<FormState>();
  final _subjectCtrl = TextEditingController();
  final _messageCtrl = TextEditingController();

  @override
  void dispose() {
    _subjectCtrl.dispose();
    _messageCtrl.dispose();
    super.dispose();
  }

  void _submit() {
    if (!_formKey.currentState!.validate()) return;
    AppSnackBars.errorSnackBar(
      t('Contact form is not available yet. Please call support.'),
    );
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
      appBar: SanadAppBar(title: t('Contact Us')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 24.h),
          children: [
            AppTextFormField(
              nameText: t('Subject'),
              nameTextStyle: label,
              inputTextStyle: input,
              hintText: t('Subject'),
              type: AppTextFieldType.text,
              controller: _subjectCtrl,
            ),
            SizedBox(height: 4.h),
            AppTextFormField(
              nameText: t('Message'),
              nameTextStyle: label,
              inputTextStyle: input,
              hintText: t('Message'),
              type: AppTextFieldType.any,
              maxLines: 5,
              controller: _messageCtrl,
            ),
            SizedBox(height: 16.h),
            AppButton(
              onPressed: _submit,
              label: t('Coming soon'),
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
