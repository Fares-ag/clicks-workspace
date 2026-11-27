import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/features/status/ui/cubit/status_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';

/// Sign out for an applicant who is waiting or was turned down. The status
/// screen had no way out, so another account could not be used on the phone.
class StatusSignOutButton extends StatefulWidget {
  const StatusSignOutButton({super.key});

  @override
  State<StatusSignOutButton> createState() => _StatusSignOutButtonState();
}

class _StatusSignOutButtonState extends State<StatusSignOutButton> {
  bool _busy = false;

  Future<void> _signOut() async {
    final navigator = Navigator.of(context);
    setState(() => _busy = true);
    await context.read<StatusCubit>().signOut();
    navigator.pushNamedAndRemoveUntil(Routes.login, (route) => false);
  }

  @override
  Widget build(BuildContext context) {
    return AppButton(
      onPressed: _signOut,
      isLoading: _busy,
      label: t("Sign out"),
      width: double.infinity,
      margin: 0,
      // Version 2 secondary button: outlined in red on the card.
      bgColor: SanadColors.card,
      borderColor: SanadColors.red,
      textColor: SanadColors.red,
      elevation: 0,
    );
  }
}
