import 'package:bloc/bloc.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter/material.dart';

import '../../../../../core/api/dio_helper.dart';
import '../../../../../core/api/end_points/end_points.dart';
import '../../../../../core/helper/account_errors.dart';
import '../../../../../core/helper/password_validator.dart';
import '../../../../../core/helper/phone_input.dart';
import '../../../../../core/l10n/tr.dart';
import '../../../register/logic/services/phone_validation_service.dart';

part 'forget_password_state.dart';

class ForgetPasswordCubit extends Cubit<ForgetPasswordState> {
  ForgetPasswordCubit() : super(ForgetPasswordInitial());

  int step = 1;
  bool isLoading = false;

  void changeStep(int newstep) {
    step = newstep;
    emit(ChangeProgressForgetPassword(step));
  }

  void nextStep() {
    step++;
    emit(ChangeProgressForgetPassword(step));
  }

  void previousStep() {
    step--;
    emit(ChangeProgressForgetPassword(step));
  }

  final phoneController = TextEditingController();
  bool stepOneValid = false;
  bool showOTPView = false;

  String _normalizedPhone() => PhoneInput.e164(phoneController.text);

  void changeOTPview() {
    showOTPView = !showOTPView;
    emit(ShowOTPViewForgetPasswordSteps(showOTPView));
  }

  void validateStepOne() {
    emit(StartValidationsForgetPasswordSteps());
    String phoneNumber = phoneController.text.trim();
    stepOneValid = false;
    if (phoneNumber.isEmpty) {
      emit(EndValidationsForgetPasswordSteps());
      return;
    }
    final subscriber = PhoneInput.localDigits(phoneNumber);
    if (subscriber.length == 8) {
      stepOneValid =
          PhoneValidationService.validateSubscriberNumber(subscriber);
    }
    emit(EndValidationsForgetPasswordSteps());
  }

  /// Sends the reset code, for the first time and again from "Send Again.".
  /// True when the server accepted the request.
  Future<bool> sendResetOtp() async {
    validateStepOne();
    if (!stepOneValid) {
      emit(ForgetPasswordError(t("Please enter a valid phone number")));
      return false;
    }
    isLoading = true;
    emit(ForgetPasswordLoading());
    try {
      final res = await DioHelper.postData(
        url: EndPoints.forgotPassword,
        auth: false,
        data: {"phone": _normalizedPhone()},
      );
      isLoading = false;
      if (res.statusCode == 200) {
        // A new code replaces the last one, so what was typed is no use now.
        otpController.clear();
        stepOTPValid = false;
        // Back to the code step when this was asked for from the
        // new-password step because the code had run out.
        step = 1;
        showOTPView = true;
        emit(ChangeProgressForgetPassword(step));
        emit(ShowOTPViewForgetPasswordSteps(true));
        return true;
      }
      emit(ForgetPasswordError(AccountErrors.fromResponse(
        res,
        fallback: t("Could not send the code. Try again."),
      )));
    } catch (e) {
      isLoading = false;
      emit(ForgetPasswordError(AccountErrors.fromException(e)));
    }
    return false;
  }

  final otpController = TextEditingController();
  bool stepOTPValid = false;

  /// The typed code as Western digits, which is what the server compares.
  String get _otp => PhoneInput.digitsOnly(otpController.text);

  void validateOTP() {
    emit(StartValidationsForgetPasswordSteps());
    stepOTPValid = _otp.length == 6;
    emit(EndValidationsForgetPasswordSteps());
  }

  Future<void> verifyResetOtp() async {
    validateOTP();
    if (!stepOTPValid) {
      emit(ForgetPasswordError(t("Please enter the 6-digit OTP")));
      return;
    }
    isLoading = true;
    emit(ForgetPasswordLoading());
    try {
      final res = await DioHelper.postData(
        url: EndPoints.verifyResetOtp,
        auth: false,
        data: {"phone": _normalizedPhone(), "otp": _otp},
      );
      isLoading = false;
      if (res.statusCode == 200) {
        nextStep();
      } else {
        emit(ForgetPasswordError(AccountErrors.fromResponse(
          res,
          fallback: AccountErrors.wrongCode,
        )));
      }
    } catch (e) {
      isLoading = false;
      emit(ForgetPasswordError(AccountErrors.fromException(e)));
    }
  }

  final passwordController = TextEditingController();
  final confirmPasswordController = TextEditingController();

  bool stepTwoValid = false;
  String? errorStepTwo;

  void validateStepTwo() {
    emit(StartValidationsForgetPasswordSteps());
    stepTwoValid = false;
    if (!PasswordValidator.isValid(passwordController.text)) {
      errorStepTwo = PasswordValidator.validate(passwordController.text);
      emit(EndValidationsForgetPasswordSteps());
      return;
    }
    if (passwordController.text != confirmPasswordController.text) {
      errorStepTwo = t("*Password does not match");
      emit(EndValidationsForgetPasswordSteps());
      return;
    }
    stepTwoValid = true;
    errorStepTwo = null;
    emit(EndValidationsForgetPasswordSteps());
  }

  Future<void> resetPassword() async {
    validateStepTwo();
    if (!stepTwoValid) {
      emit(ForgetPasswordError(
        errorStepTwo ?? t("Please enter a valid password"),
      ));
      return;
    }
    isLoading = true;
    emit(ForgetPasswordLoading());
    try {
      final res = await DioHelper.postData(
        url: EndPoints.resetPassword,
        auth: false,
        data: {
          "phone": _normalizedPhone(),
          "otp": _otp,
          "new_password": passwordController.text,
          "confirm_password": confirmPasswordController.text,
        },
      );
      isLoading = false;
      if (res.statusCode == 200) {
        emit(ForgetPasswordSuccess());
      } else if (AccountErrors.isCodeRefused(res)) {
        // The code was accepted on the step before, so being refused here
        // means it ran out (it lasts 10 minutes) while the password was typed.
        emit(ForgetPasswordCodeExpired());
      } else {
        emit(ForgetPasswordError(AccountErrors.fromResponse(
          res,
          fallback: t("Could not change the password. Try again."),
        )));
      }
    } catch (e) {
      isLoading = false;
      emit(ForgetPasswordError(AccountErrors.fromException(e)));
    }
  }
}
