import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/assets_manager.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:pinput/pinput.dart';

/// Version 2 ("Photo-led") for sign-in, sign-up and password reset: the
/// sign-in photo behind the page, white text over it, white fields and a
/// red button at the bottom.

/// The photo with a shade that keeps the top clear and the bottom dark.
class AuthPhotoBackdrop extends StatelessWidget {
  const AuthPhotoBackdrop({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        Image.asset(AssetsManager.loginBgImage, fit: BoxFit.cover),
        const DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              stops: [0, 0.35, 1],
              colors: [
                Color(0x40000000),
                Color(0x0D000000),
                Color(0xD1320A0A),
              ],
            ),
          ),
        ),
        child,
      ],
    );
  }
}

/// A dark shade behind a long form, so the photo stays clear above it and
/// every line of the form reads.
class AuthFormShade extends StatelessWidget {
  const AuthFormShade({super.key, required this.child, this.on = true});

  final Widget child;

  /// Off for the short steps: the photo is dark enough there.
  final bool on;

  static const Color _dark = Color(0xF0140808);

  @override
  Widget build(BuildContext context) {
    if (!on) return child;
    return Container(
      padding: EdgeInsets.only(top: 64.h),
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          stops: [0, 0.12, 1],
          colors: [Color(0x00140808), Color(0xDB140808), _dark],
        ),
      ),
      child: child,
    );
  }

  /// The colour the shade ends in, for the strip under the form.
  static Color bottom(bool on) => on ? _dark : Colors.transparent;
}

/// The middle of a sign-up or reset step: the step's content sits at the
/// bottom of the photo, just above the button, and scrolls when it is
/// taller than the space (a small phone, the keyboard open).
class AuthStepBody extends StatelessWidget {
  const AuthStepBody({super.key, required this.child, this.shaded = false});

  final Widget child;
  final bool shaded;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) => SingleChildScrollView(
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: constraints.maxHeight),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.end,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AuthFormShade(
                on: shaded,
                child: Padding(
                  padding: EdgeInsets.symmetric(horizontal: 16.w),
                  child: child,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The white logo at the top of the sign-in page.
class AuthLogo extends StatelessWidget {
  const AuthLogo({super.key});

  @override
  Widget build(BuildContext context) {
    return Image.asset(
      AssetsManager.logoFor(context),
      height: 56.h,
      color: Colors.white,
      colorBlendMode: BlendMode.srcIn,
    );
  }
}

/// Round see-through back button on the photo.
class AuthBackButton extends StatelessWidget {
  const AuthBackButton({super.key, required this.onPressed});

  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final size = SanadSizes.iconButton.r;
    return Tooltip(
      message: t('Back'),
      child: Material(
        color: Colors.white.withValues(alpha: 0.16),
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onPressed,
          child: SizedBox(
            width: size,
            height: size,
            child: Icon(
              Icons.arrow_back_rounded,
              size: 20.r,
              color: Colors.white,
            ),
          ),
        ),
      ),
    );
  }
}

/// The top bar of a sign-up or reset step: back button and a centred title.
class AuthTopBar extends StatelessWidget {
  const AuthTopBar({super.key, required this.title, required this.onBack});

  final String title;
  final VoidCallback onBack;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        AuthBackButton(onPressed: onBack),
        Expanded(
          child: Text(
            title,
            textAlign: TextAlign.center,
            style: AuthText.title,
          ),
        ),
        SizedBox(width: SanadSizes.iconButton.r),
      ],
    );
  }
}

/// The full-width button under a sign-up or reset step: red once what was
/// typed is valid, white before that (a tap then says what is missing).
class AuthStepButton extends StatelessWidget {
  const AuthStepButton({
    super.key,
    required this.label,
    required this.valid,
    required this.onPressed,
    this.isLoading = false,
  });

  final String label;
  final bool valid;
  final VoidCallback onPressed;
  final bool isLoading;

  @override
  Widget build(BuildContext context) {
    return AppButton(
      label: label,
      isLoading: isLoading,
      onPressed: onPressed,
      width: double.infinity,
      bgColor: valid ? SanadColors.red : Colors.white,
      textColor: valid ? Colors.white : SanadColors.ink,
      margin: 0,
      elevation: 0,
    );
  }
}

/// The six code boxes: white, like the fields, red around the next box.
class AuthPinTheme {
  AuthPinTheme._();

  static PinTheme get normal => PinTheme(
        width: 46.w,
        height: 54.h,
        textStyle: TextStyle(
          fontFamily: 'Poppins',
          fontSize: 20.sp,
          fontWeight: FontWeight.w700,
          color: SanadColors.ink,
        ),
        decoration: BoxDecoration(
          color: Colors.white,
          border: Border.all(color: SanadColors.fieldLine),
          borderRadius: BorderRadius.circular(SanadRadius.field.r),
        ),
      );

  static PinTheme get focused => normal.copyDecorationWith(
        border: Border.all(color: SanadColors.red, width: 1.5),
      );
}

/// Text and field styles over the photo.
class AuthText {
  AuthText._();

  static const String _font = 'Poppins';

  /// "Sign Up", "Forgot Password" in the top bar.
  static TextStyle get title => TextStyle(
        fontFamily: _font,
        fontSize: 17.sp,
        fontWeight: FontWeight.w700,
        color: Colors.white,
      );

  /// The step heading: "Enter OTP", "Forgot your password?".
  static TextStyle heading({double size = 23}) => TextStyle(
        fontFamily: _font,
        fontSize: size.sp,
        fontWeight: FontWeight.w700,
        height: 1.2,
        color: Colors.white,
      );

  /// A line under a heading.
  static TextStyle get note => TextStyle(
        fontFamily: _font,
        fontSize: 14.sp,
        height: 1.35,
        color: Colors.white.withValues(alpha: 0.88),
      );

  /// Small print: password rules.
  static TextStyle get small => TextStyle(
        fontFamily: _font,
        fontSize: 12.sp,
        height: 1.35,
        color: Colors.white.withValues(alpha: 0.88),
      );

  /// A problem with what was typed, readable on the dark photo.
  static TextStyle get error => TextStyle(
        fontFamily: _font,
        fontSize: 13.sp,
        fontWeight: FontWeight.w500,
        color: SanadColors.redLine,
      );

  /// What is typed into a white field.
  static TextStyle get field => TextStyle(
        fontFamily: _font,
        fontSize: 15.sp,
        color: SanadColors.ink,
      );

  static TextStyle get fieldHint => TextStyle(
        fontFamily: _font,
        fontSize: 15.sp,
        color: SanadColors.faint,
      );

  static EdgeInsets get fieldPadding =>
      EdgeInsets.symmetric(horizontal: 14.w, vertical: 14.h);
}
