import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/status/ui/cubit/status_cubit.dart';
import 'package:clicks_technician/features/status/ui/view/widgets/status_card_parts.dart';
import 'package:clicks_technician/features/status/ui/view/widgets/status_sign_out_button.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

class PendingStatusWidget extends StatelessWidget {
  const PendingStatusWidget({super.key});

  @override
  Widget build(BuildContext context) {
    final cubit = context.watch<StatusCubit>();
    final name =
        cubit.displayName.isNotEmpty ? cubit.displayName : t('Technician');
    final phone = cubit.displayPhone.isNotEmpty ? cubit.displayPhone : '—';
    final email = cubit.displayEmail.isNotEmpty ? cubit.displayEmail : '—';

    // As tall as its content: the card ends with a line of text and a
    // button, which a fixed height would cut off on a small phone.
    return StatusCard(
      children: [
        const StatusTitle(),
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
          value: SanadPill(t("Pending"), tone: SanadTone.amber),
        ),
        const StatusDivider(),
        // What happens next, or why the status could not be checked.
        Text(
          cubit.checkProblem ??
              t("We are reviewing your application. This screen updates by itself."),
          style: statusText(
            color: cubit.checkProblem == null
                ? SanadColors.muted
                : SanadColors.danger,
          ),
        ),
        const StatusSignOutButton(),
      ],
    );
  }
}
