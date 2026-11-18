import 'dart:async';
import 'package:easy_localization/easy_localization.dart';
import '../../../../../../core/components/app_text_field.dart';
import '../../../../../../core/components/ltr.dart';
import '../../../../../../core/components/auth/auth_screen_styles.dart';
import '../../../../../../core/theme/text_styles.dart';
import '../../../../../../features/auth/register/ui/cubit/register_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:pinput/pinput.dart';

class RegisterStepOneView extends StatelessWidget {
  const RegisterStepOneView({super.key});

  @override
  Widget build(BuildContext context) {
    if (context.read<RegisterCubit>().showOTPView) {
      return const _OTPView();
    }

    final fieldBorder = authFieldBorder();
    final hint = TextStyles.font16RegularBlack.copyWith(
      color: Colors.black26,
      fontWeight: FontWeight.normal,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(height: 8.h),
        Text(
          'auth.enter_phone_verify'.tr(),
          style: authHeroTitleStyle(),
        ),
        SizedBox(height: 16.h),
        AppTextFormField(
          hintText: 'auth.phone_prefix'.tr(),
          hintStyle: hint,
          type: AppTextFieldType.phone,
          isDefaultValidation: false,
          maxChar: 16,
          backgroundColor: Colors.white,
          enabledBorder: fieldBorder,
          focusedBorder: fieldBorder,
          controller: context.read<RegisterCubit>().phoneController,
          onChanged: (value) {
            context.read<RegisterCubit>().validateStepOne();
          },
        ),
        SizedBox(height: 8.h),
        AnimatedCrossFade(
          firstChild: Text(
            "*${'errors.phone_invalid'.tr()}",
            style: TextStyles.font14Regular.copyWith(color: const Color(0xFFFFB4AB)),
          ),
          secondChild: const SizedBox(),
          crossFadeState:
              (context.read<RegisterCubit>().phoneController.text.isNotEmpty &&
                      !context.read<RegisterCubit>().stepOneValid)
                  ? CrossFadeState.showFirst
                  : CrossFadeState.showSecond,
          duration: const Duration(milliseconds: 300),
        ),
      ],
    );
  }
}

class CustomOTPField extends StatelessWidget {
  const CustomOTPField({super.key});

  @override
  Widget build(BuildContext context) {
    final defaultPinTheme = PinTheme(
      width: 46.w,
      height: 54.h,
      textStyle: TextStyle(
        fontSize: 22,
        fontWeight: FontWeight.w600,
        color: Colors.white,
      ),
      decoration: BoxDecoration(
        border: Border.all(color: Colors.white, width: 1),
        borderRadius: BorderRadius.circular(8.r),
      ),
    );

    return Ltr(
      child: Pinput(
        length: 6,
        defaultPinTheme: defaultPinTheme,
        pinputAutovalidateMode: PinputAutovalidateMode.onSubmit,
        showCursor: true,
        cursor: const Column(
          mainAxisAlignment: MainAxisAlignment.end,
          children: [
            Padding(
              padding: EdgeInsets.only(bottom: 8),
              child: VerticalDivider(width: 2, color: Colors.white),
            ),
          ],
        ),
        controller: context.read<RegisterCubit>().otpController,
        onChanged: (value) {
          context.read<RegisterCubit>().validateOTP();
        },
      ),
    );
  }
}

class _OTPView extends StatefulWidget {
  const _OTPView();

  @override
  State<_OTPView> createState() => _OTPViewState();
}

class _OTPViewState extends State<_OTPView> {
  late Timer _timer;
  int _seconds = 60;

  @override
  void initState() {
    super.initState();
    _startTimer();
  }

  void _startTimer() {
    _seconds = 60;
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (_seconds == 0) {
        t.cancel();
      } else {
        setState(() => _seconds--);
      }
    });
  }

  @override
  void dispose() {
    _timer.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final phone = context.read<RegisterCubit>().phoneController.text;
    return SizedBox(
      width: MediaQuery.sizeOf(context).width,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'auth.enter_otp'.tr(),
            style: authHeroTitleStyle(),
          ),
          SizedBox(height: 8.h),
          Text(
            'auth.otp_sent_to'.tr(),
            style: authHeroSubtitleStyle(),
          ),
          SizedBox(height: 4.h),
          Text(
            phone,
            style: authHeroBodyStyle(),
          ),
          SizedBox(height: 24.h),
          const CustomOTPField(),
          SizedBox(height: 8.h),
          if (_seconds > 0)
            Text(
              '$_seconds seconds remaining..',
              style: TextStyles.font14Regular.copyWith(color: Colors.white70),
            ),
          SizedBox(height: 16.h),
          Row(
            children: [
              Text(
                'auth.didnt_receive'.tr(),
                style: TextStyles.font14Regular.copyWith(color: Colors.white70),
              ),
              GestureDetector(
                onTap: _seconds == 0
                    ? () {
                        context.read<RegisterCubit>().sendOtpToPhone();
                        _startTimer();
                      }
                    : null,
                child: Text(
                  'auth.send_again'.tr(),
                  style: TextStyles.font14Regular.copyWith(
                    color: _seconds == 0
                        ? const Color(0xffFFB4AB)
                        : Colors.white38,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}