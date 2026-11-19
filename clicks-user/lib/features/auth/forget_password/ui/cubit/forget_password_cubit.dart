import 'package:bloc/bloc.dart';
import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/api/end_points.dart';
import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:clicks_user/core/helper/input_formatters.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter/material.dart';

import '../../../../../core/helper/password_validator.dart';
import '../../../../../core/config/public_config.dart';
import '../../../../../core/helper/phone_number.dart';
import '../../../../../core/helper/sent_code.dart';

part 'forget_password_state.dart';

class ForgetPasswordCubit extends Cubit<ForgetPasswordState> {
  ForgetPasswordCubit({DateTime Function()? now})
      : sentCode = SentCode(now: now),
        super(ForgetPasswordInitial());

  /// The code last sent, so Back and Next does not send another SMS.
  final SentCode sentCode;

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

  /// Country picked beside the phone field.
  final dialCode = ValueNotifier<String>(PublicConfig.defaultDialCode);

  String get _phone => composePhone(phoneController.text, dialCode.value);

  /// Opened from sign-up with a number that already has an account: start
  /// with that number so it is not typed twice. [args] is the route's
  /// map of 'phone' and 'dialCode'; anything else is ignored.
  void prefill(Object? args) {
    if (args is! Map) return;
    final phone = args['phone'];
    final code = args['dialCode'];
    if (phone is! String || phone.trim().isEmpty) return;
    if (code is String && code.isNotEmpty) dialCode.value = code;
    phoneController.text = phone.trim();
    stepOneValid = isValidPhone(_phone);
  }

  /// The number the code is sent to, with its country code.
  String get fullPhone => _phone;

  void changeOTPview() {
    showOTPView = !showOTPView;
    emit(ShowOTPViewForgetPasswordSteps(showOTPView));
  }

  void validateStepOne() {
    emit(StartValidationsForgetPasswordSteps());
    final phoneNumber = _phone;
    stepOneValid = false;
    if (phoneNumber.isEmpty) {
      emit(EndValidationsForgetPasswordSteps());
      return;
    }
    stepOneValid = isValidPhone(phoneNumber);
    emit(EndValidationsForgetPasswordSteps());
  }

  Future<void> sendResetOtp() async {
    // One request at a time: each one sends (and bills) an SMS.
    if (isLoading) return;
    validateStepOne();
    if (!stepOneValid) {
      emit(ForgetPasswordError('errors.phone_invalid'.tr()));
      return;
    }
    final phone = _phone;
    // Back to the phone number and Next again, same number: the code
    // already sent still works, so show its boxes and send nothing.
    if (sentCode.stillGoodFor(phone)) {
      showOTPView = true;
      emit(ShowOTPViewForgetPasswordSteps(true));
      return;
    }
    isLoading = true;
    emit(ForgetPasswordLoading());
    try {
      final res = await DioHelper.postData(
        url: EndPoints.forgetPassword,
        auth: false,
        data: {"phone_number": phone},
      );
      isLoading = false;
      if (res.statusCode == 200) {
        sentCode.sent(phone);
        showOTPView = true;
        emit(ShowOTPViewForgetPasswordSteps(true));
      } else {
        emit(ForgetPasswordError(
          errorMessageForResponse(res, fallbackKey: 'errors.otp_send_failed'),
        ));
      }
    } catch (e) {
      isLoading = false;
      emit(ForgetPasswordError(
        errorMessageForException(e, fallbackKey: 'errors.otp_send_failed'),
      ));
    }
  }

  bool _resending = false;

  /// "Send again" on the code screen: a new code, staying on that screen.
  /// Returns true when it was sent.
  Future<bool> resendResetOtp() async {
    if (_resending) return false;
    _resending = true;
    try {
      final res = await DioHelper.postData(
        url: EndPoints.forgetPassword,
        auth: false,
        data: {"phone_number": _phone},
      );
      if (res.statusCode == 200) {
        sentCode.sent(_phone);
        otpController.clear();
        stepOTPValid = false;
        emit(ShowOTPViewForgetPasswordSteps(true));
        return true;
      }
      emit(ForgetPasswordError(
        errorMessageForResponse(res, fallbackKey: 'errors.otp_send_failed'),
      ));
    } catch (e) {
      emit(ForgetPasswordError(
        errorMessageForException(e, fallbackKey: 'errors.otp_send_failed'),
      ));
    } finally {
      _resending = false;
    }
    return false;
  }

  final otpController = TextEditingController();
  bool stepOTPValid = false;

  void validateOTP() {
    emit(StartValidationsForgetPasswordSteps());
    stepOTPValid = otpController.text.trim().length == 6;
    emit(EndValidationsForgetPasswordSteps());
  }

  Future<void> verifyResetOtp() async {
    validateOTP();
    if (!stepOTPValid) {
      emit(ForgetPasswordError('errors.otp_six_digits'.tr()));
      return;
    }
    isLoading = true;
    emit(ForgetPasswordLoading());
    try {
      final res = await DioHelper.postData(
        url: EndPoints.verifyResetOtp,
        auth: false,
        data: {"phone_number": _phone, "otp": normalizeDigits(otpController.text.trim())},
      );
      isLoading = false;
      if (res.statusCode == 200) {
        nextStep();
      } else {
        // Too many wrong tries: that code is finished.
        if (DioHelper.errorCode(res) == 'OTP_TOO_MANY_ATTEMPTS') {
          sentCode.forget();
        }
        emit(ForgetPasswordError(
          errorMessageForResponse(res, fallbackKey: 'auth.invalid_otp'),
        ));
      }
    } catch (e) {
      isLoading = false;
      emit(ForgetPasswordError(
        errorMessageForException(e, fallbackKey: 'errors.otp_verify_failed'),
      ));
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
      errorStepTwo = "*${'settings.passwords_no_match'.tr()}";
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
      emit(ForgetPasswordError(errorStepTwo ?? 'errors.password_reset_failed'.tr()));
      return;
    }
    isLoading = true;
    emit(ForgetPasswordLoading());
    try {
      final res = await DioHelper.postData(
        url: EndPoints.resetPassword,
        auth: false,
        data: {
          "phone_number": _phone,
          "otp": normalizeDigits(otpController.text.trim()),
          "new_password": passwordController.text,
          "confirm_password": confirmPasswordController.text,
        },
      );
      isLoading = false;
      if (res.statusCode == 200) {
        emit(ForgetPasswordSuccess());
      } else {
        // The verified code has lapsed: the next "Next" sends a new one.
        if (const {'OTP_INVALID', 'OTP_TOO_MANY_ATTEMPTS'}
            .contains(DioHelper.errorCode(res))) {
          sentCode.forget();
        }
        emit(ForgetPasswordError(
          errorMessageForResponse(res, fallbackKey: 'errors.password_reset_failed'),
        ));
      }
    } catch (e) {
      isLoading = false;
      emit(ForgetPasswordError(
        errorMessageForException(e, fallbackKey: 'errors.password_reset_failed'),
      ));
    }
  }
}
