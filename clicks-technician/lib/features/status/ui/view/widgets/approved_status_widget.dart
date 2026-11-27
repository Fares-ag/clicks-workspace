import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/assets_manager.dart';
import 'package:clicks_technician/core/helper/extensions.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/status/ui/cubit/status_cubit.dart';
import 'package:clicks_technician/features/status/ui/view/widgets/status_card_parts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

class ApprovedStatusWidget extends StatelessWidget {
  const ApprovedStatusWidget({super.key});

  @override
  Widget build(BuildContext context) {
    final cubit = context.watch<StatusCubit>();
    final name =
        cubit.displayName.isNotEmpty ? cubit.displayName : t('Technician');
    final phone = cubit.displayPhone.isNotEmpty ? cubit.displayPhone : '—';
    final email = cubit.displayEmail.isNotEmpty ? cubit.displayEmail : '—';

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
          value: SanadPill(t("Approved"), tone: SanadTone.green),
        ),
        const StatusDivider(),
        AppButton(
          onPressed: () {
            context.offAllNamed(Routes.home);
          },
          label: t("Start Your Journey"),
          icon: AssetsManager.rightArrowSvg,
          bgColor: SanadColors.red,
          width: double.infinity,
          margin: 0,
          textColor: Colors.white,
        ),
      ],
    );
  }
}
