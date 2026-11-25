import 'package:bloc/bloc.dart';
import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/api/end_points.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import '../../../../../../core/helper/booking_errors.dart';
import '../../../../../../core/helper/input_formatters.dart';
import '../../../../../../core/helper/password_validator.dart';
import '../../../../../../core/helper/validation_helper.dart';
import '../../../../../../core/config/public_config.dart';
import '../../../../../../core/helper/phone_number.dart';
import '../../../../../../core/helper/sent_code.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter/cupertino.dart';

part 'register_state.dart';

class RegisterCubit extends Cubit<RegisterState> {
  RegisterCubit({DateTime Function()? now})
      : sentCode = SentCode(now: now),
        super(RegisterInitial());

  /// The code last sent, so Back and Next does not send another SMS.
  final SentCode sentCode;

  int step = 1;

  void changeStep(int newstep) {
    step = newstep;
    emit(ChangeProgressRegister(step));
  }

  void nextStep() {
    step++;
    emit(ChangeProgressRegister(step));
  }

  void previousStep() {
    step--;
    emit(ChangeProgressRegister(step));
  }

  final phoneController = TextEditingController();
  bool stepOneValid = false;
  bool showOTPView = false;
  void changeOTPview() {
    showOTPView = !showOTPView;

    emit(ShowOTPViewRegisterSteps(showOTPView));
  }

  /// The number as it is sent: country code and digits.
  String get fullPhone => _normalizedPhone();

  /// Country picked beside the phone field.
  final dialCode = ValueNotifier<String>(PublicConfig.defaultDialCode);

  /// The number the server said already has an account.
  String? _accountExistsFor;

  /// True while the number on screen is one that already has an account:
  /// the phone step then says so and offers Sign in and Reset password.
  /// Typing a different number clears it.
  bool get accountExists =>
      _accountExistsFor != null && _accountExistsFor == _normalizedPhone();

  String _normalizedPhone() => composePhone(phoneController.text, dialCode.value);

  void validateStepOne() {
    emit(StartValidationsRegisterSteps());
    String phoneNumber = phoneController.text.trim();
    stepOneValid = false;

    if (phoneNumber.isEmpty) {
      stepOneValid = false;
      emit(EndValidationsRegisterSteps());
      return;
    }

    // A full international number for the picked country; Qatar numbers
    // must be 8 digits. Which countries are allowed is the server's call.
    stepOneValid = isValidPhone(_normalizedPhone());
    emit(EndValidationsRegisterSteps());
  }

  final otpController = TextEditingController();
  bool stepOTPValid = false;
  bool isSendingOtp = false;
  bool isVerifyingOtp = false;
  String? otpError;

  /// Sends a code. Returns true when it was sent.
  ///
  /// A second tap while one request is in flight is ignored: each send costs
  /// one of the three codes an hour and cancels the code sent before it.
  /// [resend] is "Send again" on the code screen, which must stay there —
  /// the view used to be toggled, so a resend flipped back to the phone
  /// number and the only way forward was to send yet another code.
  Future<bool> sendOtpToPhone({bool resend = false}) async {
    if (isSendingOtp) return false;
    final phone = _normalizedPhone();
    // Back to the phone number and Next again, same number: the code
    // already sent still works, so show its boxes and send nothing.
    if (!resend && sentCode.stillGoodFor(phone)) {
      otpError = null;
      showOTPView = true;
      emit(StartValidationsRegisterSteps());
      emit(ShowOTPViewRegisterSteps(true));
      return true;
    }
    isSendingOtp = true;
    otpError = null;
    emit(StartValidationsRegisterSteps());
    try {
      final response = await DioHelper.postData(
        url: EndPoints.sendOtp,
        auth: false,
        data: {"phone_number": phone},
      );
      if (response.statusCode == 200) {
        sentCode.sent(phone);
        if (resend) {
          otpController.clear();
          stepOTPValid = false;
        }
        showOTPView = true;
        emit(ShowOTPViewRegisterSteps(true));
        return true;
      } else if (DioHelper.errorCode(response) == 'PHONE_ALREADY_REGISTERED') {
        // Not an error to flash and forget: the phone step shows it, with
        // what to do next, for as long as this number is on screen.
        _accountExistsFor = phone;
      } else if (response.statusCode == 429 &&
          DioHelper.errorCode(response) == null) {
        otpError = 'auth.too_many_otp_attempts'.tr();
        emit(ErrorRegisterState(otpError!));
      } else {
        otpError = errorMessageForResponse(
          response,
          fallbackKey: 'errors.otp_send_failed',
        );
        emit(ErrorRegisterState(otpError!));
      }
    } catch (e) {
      otpError = errorMessageForException(e, fallbackKey: 'errors.otp_send_failed');
      emit(ErrorRegisterState(otpError!));
    } finally {
      isSendingOtp = false;
      emit(EndValidationsRegisterSteps());
    }
    return false;
  }

  Future<void> verifyOtpCode() async {
    // A double tap used to verify twice and skip the email step.
    if (isVerifyingOtp) return;
    isVerifyingOtp = true;
    otpError = null;
    emit(StartValidationsRegisterSteps());
    try {
      final response = await DioHelper.postData(
        url: EndPoints.verifyOtp,
        auth: false,
        data: {
          "phone_number": _normalizedPhone(),
          "otp": normalizeDigits(otpController.text.trim()),
        },
      );
      if (response.statusCode == 200) {
        nextStep();
      } else {
        // Too many wrong tries: that code is finished.
        if (DioHelper.errorCode(response) == 'OTP_TOO_MANY_ATTEMPTS') {
          sentCode.forget();
        }
        otpError = errorMessageForResponse(response, fallbackKey: 'auth.invalid_otp');
        emit(ErrorRegisterState(otpError!));
      }
    } catch (e) {
      otpError = errorMessageForException(e, fallbackKey: 'errors.otp_verify_failed');
      emit(ErrorRegisterState(otpError!));
    } finally {
      isVerifyingOtp = false;
      emit(EndValidationsRegisterSteps());
    }
  }

  void validateOTP() {
    emit(StartValidationsRegisterSteps());
    stepOTPValid = false;
    if (otpController.text.isEmpty) {
      emit(EndValidationsRegisterSteps());
      return;
    } else if (otpController.text.length != 6) {
      emit(EndValidationsRegisterSteps());
      return;
    }
    stepOTPValid = true;
    emit(EndValidationsRegisterSteps());
  }

  final emailController = TextEditingController();
  bool stepTwoValid = false;

  void validateStepTwo() {
    emit(StartValidationsRegisterSteps());
    stepTwoValid = false;

    final String email = emailController.text.trim();
    final emailRegex = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

    if (!emailRegex.hasMatch(email) || email.isEmpty) {
      stepTwoValid = false;
      emit(EndValidationsRegisterSteps());

      return;
    }

    stepTwoValid = true;
    emit(EndValidationsRegisterSteps());
  }

  final firstNameController = TextEditingController();
  final lastNameController = TextEditingController();
  final passwordController = TextEditingController();
  final confirmPasswordController = TextEditingController();

  bool stepThreeValid = false;
  String? errorStepThree;
  void validateStepThree() {
    emit(StartValidationsRegisterSteps());
    stepThreeValid = false;

    // Same rule as edit profile and the API (1–50 letters, ' and -).
    final firstNameError =
        ValidationHelper.nameErrorKey(firstNameController.text, first: true);
    if (firstNameError != null) {
      stepThreeValid = false;
      errorStepThree = "*${firstNameError.tr()}";
      emit(EndValidationsRegisterSteps());
      return;
    }
    final lastNameError =
        ValidationHelper.nameErrorKey(lastNameController.text, first: false);
    if (lastNameError != null) {
      stepThreeValid = false;
      errorStepThree = "*${lastNameError.tr()}";
      emit(EndValidationsRegisterSteps());
      return;
    }

    if (!PasswordValidator.isValid(passwordController.text)) {
      stepThreeValid = false;
      errorStepThree = PasswordValidator.validate(passwordController.text);
      emit(EndValidationsRegisterSteps());
      return;
    }

    if (passwordController.text != confirmPasswordController.text) {
      stepThreeValid = false;
      errorStepThree = "*${'settings.passwords_no_match'.tr()}";
      emit(EndValidationsRegisterSteps());
      return;
    }
    stepThreeValid = true;
    errorStepThree = null;
    emit(EndValidationsRegisterSteps());
  }

  bool stepFourValid = false;

  /// True when the server restored a previously deleted account (scenario 3).
  bool restoredAccount = false;

  bool _creatingAccount = false;

  /// The server no longer accepts the verified code (it lasts 10 minutes):
  /// the customer has to verify the number again.
  static const _codeGoneCodes = {
    'REGISTRATION_OTP_REQUIRED',
    'OTP_INVALID',
    'OTP_EXPIRED',
    'OTP_TOO_MANY_ATTEMPTS',
  };

  /// A failed sign-up left step 4 on screen, which has no button. Go back to
  /// the form the customer can fix: the code step when the code has lapsed,
  /// the email step for a taken or invalid email, otherwise the details step
  /// with Submit ready to try again.
  void _backToFixableStep(String? code) {
    if (_codeGoneCodes.contains(code)) {
      sentCode.forget();
      step = 1;
      showOTPView = false;
      otpController.clear();
      stepOTPValid = false;
    } else if (code == 'EMAIL_ALREADY_REGISTERED' || code == 'INVALID_EMAIL') {
      step = 2;
    } else {
      step = 3;
    }
  }

  void createAccount() async {
    if (_creatingAccount) return;
    _creatingAccount = true;
    emit(LoadingRegisterState());
    try {
      var response = await DioHelper.postData(
        url: EndPoints.register,
        auth: false,
        data: {
          "phone_number": _normalizedPhone(),
          "first_name": firstNameController.text.trim(),
          "last_name": lastNameController.text.trim(),
          "email": emailController.text.trim().toLowerCase(),
          "password": passwordController.text,
          // The server requires the code verified in step one (scenario 1).
          "otp": normalizeDigits(otpController.text.trim()),
          // The market the app is in when they sign up. It only records
          // where they joined; what they can book follows the pin each time.
          "country_code": PublicConfig.market.code,
        },
      );

      if (response.statusCode == 201) {
        restoredAccount =
            response.data is Map && response.data['restored'] == true;
        emit(SuccessRegisterState());
      } else {
        _backToFixableStep(DioHelper.errorCode(response));
        emit(ErrorRegisterState(
          errorMessageForResponse(response, fallbackKey: 'auth.please_try_again'),
        ));
      }
    } catch (e) {
      _backToFixableStep(null);
      emit(ErrorRegisterState(
        errorMessageForException(e, fallbackKey: 'auth.please_try_again'),
      ));
    } finally {
      _creatingAccount = false;
    }
  }
}
