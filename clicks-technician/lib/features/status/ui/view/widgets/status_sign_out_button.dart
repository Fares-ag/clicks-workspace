import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/routing/routes.dart';
import 'package:clicks_technician/features/status/ui/cubit/status_cubit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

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
      label: "Sign out",
      width: MediaQuery.sizeOf(context).width,
      margin: 0,
      bgColor: Colors.white,
      borderColor: Color.fromARGB(255, 215, 215, 215),
      textColor: Colors.black,
      fontWeight: FontWeight.w400,
      fontSize: 14.sp,
      elevation: 0,
      height: 45.h,
    );
  }
}
