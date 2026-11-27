import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/status/ui/cubit/status_cubit.dart';
import 'package:clicks_technician/features/status/ui/view/widgets/status_card_parts.dart';
import 'package:clicks_technician/features/status/ui/view/widgets/status_sign_out_button.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class RejectedStatusWidget extends StatelessWidget {
  const RejectedStatusWidget({super.key});

  @override
  Widget build(BuildContext context) {
    final cubit = context.watch<StatusCubit>();
    final name =
        cubit.displayName.isNotEmpty ? cubit.displayName : t('Technician');
    final phone = cubit.displayPhone.isNotEmpty ? cubit.displayPhone : '—';
    final email = cubit.displayEmail.isNotEmpty ? cubit.displayEmail : '—';
    final reason = cubit.rejectionReason.isNotEmpty
        ? cubit.rejectionReason
        : t('Application rejected');

    // As tall as its content, so a reason of several lines is shown whole.
    return StatusCard(
      children: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 2.h,
          children: [
            const StatusTitle(),
            SanadLabel(t("Details")),
          ],
        ),
        StatusWhoRow(name: name, phone: phone),
        const StatusDivider(),
        StatusRow(
          label: t("Email"),
          value: Text(
            ltrText(email),
            textAlign: TextAlign.end,
            style: statusText(weight: FontWeight.w600),
          ),
        ),
        const StatusDivider(),
        StatusRow(
          label: t("Status"),
          value: SanadPill(t("Rejected"), tone: SanadTone.danger),
        ),
        const StatusDivider(),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(t("Reason"), style: statusText(color: SanadColors.muted)),
            SizedBox(width: 12.w),
            Expanded(
              // The office wrote the reason: it reads in the direction of
              // its own language (English left to right in the Arabic app),
              // and stays at the end of the row.
              child: Text(
                reason,
                style: statusText(weight: FontWeight.w600),
                textDirection: contentIsArabic(reason)
                    ? TextDirection.rtl
                    : TextDirection.ltr,
                textAlign: Directionality.of(context) == TextDirection.rtl
                    ? TextAlign.left
                    : TextAlign.right,
              ),
            ),
          ],
        ),
        const StatusDivider(),
        // The app shows no support number anywhere, so none is given here.
        Text(
          t("Please contact Sanad RSA support about your application."),
          style: statusText(color: SanadColors.muted),
        ),
        const StatusSignOutButton(),
      ],
    );
  }
}
