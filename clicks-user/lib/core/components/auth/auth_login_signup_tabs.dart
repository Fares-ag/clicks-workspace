import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../../helper/extensions.dart';
import '../../routing/routes.dart';
import '../../theme/text_styles.dart';

/// Login / Signup tabs on the dark auth hero (matches marketing mockup).
class AuthLoginSignupTabs extends StatelessWidget {
  const AuthLoginSignupTabs({
    super.key,
    required this.loginActive,
  });

  final bool loginActive;

  @override
  Widget build(BuildContext context) {
    return Row(
      spacing: 12.w,
      children: [
        _tab(
          context,
          label: 'auth.login'.tr(),
          active: loginActive,
          onTap: loginActive ? null : () => context.offNamed(Routes.login),
        ),
        _tab(
          context,
          label: 'auth.signup'.tr(),
          active: !loginActive,
          onTap: loginActive ? () => context.toNamed(Routes.register) : null,
        ),
      ],
    );
  }

  Widget _tab(
    BuildContext context, {
    required String label,
    required bool active,
    VoidCallback? onTap,
  }) {
    final child = Text(
      label,
      style: TextStyles.font24Medium.copyWith(
        color: Colors.white,
        fontWeight: active ? FontWeight.bold : FontWeight.normal,
      ),
    );

    final padded = Padding(
      padding: EdgeInsets.only(bottom: 4.h),
      child: child,
    );

    if (!active) {
      return InkWell(onTap: onTap, child: padded);
    }

    return Container(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: Colors.white, width: 2)),
      ),
      child: padded,
    );
  }
}