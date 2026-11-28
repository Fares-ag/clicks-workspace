import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/assets_manager.dart';
import 'package:clicks_technician/core/helper/extensions.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/welcome/ui/cubit/welcome_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.red,
      body: DecoratedBox(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [SanadColors.red, SanadColors.redDark],
          ),
        ),
        child: SafeArea(
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 24.w),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(height: 22.h),
                Image.asset(
                  AssetsManager.logoFor(context),
                  height: 56.h,
                  color: Colors.white,
                  colorBlendMode: BlendMode.srcIn,
                ),
                const Spacer(),
                Text(
                  t("Assisted Anytime, Anywhere, Just a Click Away"),
                  style: TextStyle(
                    fontFamily: 'Poppins',
                    fontSize: 40.sp,
                    fontWeight: FontWeight.w700,
                    height: 1.12,
                    letterSpacing: -0.8.sp,
                    color: Colors.white,
                  ),
                ),
                SizedBox(height: 34.h),
                BlocConsumer<WelcomeCubit, WelcomeState>(
                  listener: (context, state) {
                    if (state is WelcomeError) {
                      AppSnackBars.errorSnackBar(state.message);
                    } else if (state is WelcomeSuccess) {
                      context.offNamed(Routes.login);
                    }
                  },
                  builder: (context, state) {
                    return AppButton(
                      isLoading: state is WelcomeLoading,
                      width: double.infinity,
                      margin: 0,
                      bgColor: Colors.white,
                      textColor: SanadColors.red,
                      onPressed: () {
                        context.read<WelcomeCubit>().getPosition();
                      },
                      label: t("Get Started"),
                    );
                  },
                ),
                SizedBox(height: 40.h),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
