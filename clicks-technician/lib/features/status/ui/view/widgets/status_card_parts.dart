import 'package:clicks_technician/core/helper/assets_manager.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// The pieces of the application card (pending, rejected, approved), in the
/// version 2 finish: a light grey card, a bold title, hairlines between rows.

TextStyle statusText({
  double size = 14,
  FontWeight weight = FontWeight.w400,
  Color color = SanadColors.ink,
}) =>
    TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
      height: 1.4,
    );

/// "Your Application".
class StatusTitle extends StatelessWidget {
  const StatusTitle({super.key});

  @override
  Widget build(BuildContext context) {
    return Text(
      t("Your Application"),
      style: statusText(size: 17, weight: FontWeight.w700),
    );
  }
}

/// The applicant's name at the start of the row and phone number at its end.
class StatusWhoRow extends StatelessWidget {
  const StatusWhoRow({super.key, required this.name, required this.phone});

  final String name;
  final String phone;

  Widget _icon(String asset) => SvgPicture.asset(
        asset,
        width: 16.r,
        height: 16.r,
        colorFilter: const ColorFilter.mode(SanadColors.red, BlendMode.srcIn),
      );

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Flexible(
          child: Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 7.w,
            children: [
              _icon(AssetsManager.userSvg),
              Flexible(
                child: Text(
                  name,
                  style: statusText(weight: FontWeight.w700),
                ),
              ),
            ],
          ),
        ),
        SizedBox(width: 10.w),
        Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 7.w,
          children: [
            _icon(AssetsManager.phoneSvg),
            Text(ltrText(phone), style: statusText()),
          ],
        ),
      ],
    );
  }
}

/// One "Label ...... value" row.
class StatusRow extends StatelessWidget {
  const StatusRow({super.key, required this.label, required this.value});

  final String label;
  final Widget value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.symmetric(vertical: 2.h),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Text(label, style: statusText(color: SanadColors.muted)),
          SizedBox(width: 12.w),
          Expanded(
            child: Align(
              alignment: AlignmentDirectional.centerEnd,
              child: value,
            ),
          ),
        ],
      ),
    );
  }
}

/// The hairline between rows.
class StatusDivider extends StatelessWidget {
  const StatusDivider({super.key});

  @override
  Widget build(BuildContext context) {
    return const Divider(height: 1, thickness: 1, color: SanadColors.line);
  }
}

/// The card itself.
class StatusCard extends StatelessWidget {
  const StatusCard({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      padding: EdgeInsets.all(16.w),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        spacing: 12.h,
        children: children,
      ),
    );
  }
}
