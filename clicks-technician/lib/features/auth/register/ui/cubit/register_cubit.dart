import 'package:bloc/bloc.dart';
import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/account_errors.dart';
import 'package:clicks_technician/core/helper/password_validator.dart';
import 'package:clicks_technician/core/helper/phone_input.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/auth/register/logic/services/phone_validation_service.dart';
import 'package:dio/dio.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter/cupertino.dart';
import 'package:image_picker/image_picker.dart';

part 'register_state.dart';

class RegisterCubit extends Cubit<RegisterState> {
  RegisterCubit() : super(RegisterInitial());

  int step = 1;
  bool isLoading = false;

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

  String _normalizedPhone() => PhoneInput.e164(phoneController.text);

  void changeOTPview() {
    showOTPView = !showOTPView;
    emit(ShowOTPViewRegisterSteps(showOTPView));
  }

  void validateStepOne() {
    emit(StartValidationsRegisterSteps());
    String phoneNumber = phoneController.text.trim();
    stepOneValid = false;

    if (phoneNumber.isEmpty) {
      emit(EndValidationsRegisterSteps());
      return;
    }

    final subscriber = PhoneInput.localDigits(phoneNumber);
    if (subscriber.length == 8) {
      stepOneValid =
          PhoneValidationService.validateSubscriberNumber(subscriber);
    }
    emit(EndValidationsRegisterSteps());
  }

  /// Sends the code, for the first time and again from "Send Again.".
  /// True when the server accepted the request.
  Future<bool> sendOtp() async {
    validateStepOne();
    if (!stepOneValid) {
      emit(RegisterError(t("Please enter a valid phone number")));
      return false;
    }
    isLoading = true;
    emit(RegisterLoading());
    try {
      final res = await DioHelper.postData(
        url: EndPoints.sendOtp,
        auth: false,
        data: {"phone": _normalizedPhone()},
      );
      isLoading = false;
      if (res.statusCode == 200) {
        // A new code replaces the last one, so what was typed is no use now.
        otpController.clear();
        stepOTPValid = false;
        showOTPView = true;
        emit(RegisterOtpSent());
        emit(ShowOTPViewRegisterSteps(true));
        return true;
      }
      emit(RegisterError(AccountErrors.fromResponse(
        res,
        fallback: t("Could not send the code. Try again."),
      )));
    } catch (e) {
      isLoading = false;
      emit(RegisterError(AccountErrors.fromException(e)));
    }
    return false;
  }

  final otpController = TextEditingController();
  bool stepOTPValid = false;

  /// The typed code as Western digits, which is what the server compares.
  String get _otp => PhoneInput.digitsOnly(otpController.text);

  void validateOTP() {
    emit(StartValidationsRegisterSteps());
    stepOTPValid = _otp.length == 6;
    emit(EndValidationsRegisterSteps());
  }

  Future<void> verifyOtp() async {
    validateOTP();
    if (!stepOTPValid) {
      emit(RegisterError(t("Please enter the 6-digit OTP")));
      return;
    }
    isLoading = true;
    emit(RegisterLoading());
    try {
      final res = await DioHelper.postData(
        url: EndPoints.verifyOtp,
        auth: false,
        data: {"phone": _normalizedPhone(), "otp": _otp},
      );
      isLoading = false;
      if (res.statusCode == 200) {
        nextStep();
      } else {
        emit(RegisterError(AccountErrors.fromResponse(
          res,
          fallback: AccountErrors.wrongCode,
        )));
        emit(EndValidationsRegisterSteps());
      }
    } catch (e) {
      isLoading = false;
      emit(RegisterError(AccountErrors.fromException(e)));
    }
  }

  final emailController = TextEditingController();
  bool stepTwoValid = false;

  void validateStepTwo() {
    emit(StartValidationsRegisterSteps());
    final String email = emailController.text.trim();
    final emailRegex = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
    stepTwoValid = emailRegex.hasMatch(email) && email.isNotEmpty;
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

    if (firstNameController.text.trim().isEmpty) {
      errorStepThree = t("*First Name is Required");
      emit(EndValidationsRegisterSteps());
      return;
    }
    if (lastNameController.text.trim().isEmpty) {
      errorStepThree = t("*Last Name is Required");
      emit(EndValidationsRegisterSteps());
      return;
    }
    if (!PasswordValidator.isValid(passwordController.text)) {
      errorStepThree = PasswordValidator.validate(passwordController.text);
      emit(EndValidationsRegisterSteps());
      return;
    }
    if (passwordController.text != confirmPasswordController.text) {
      errorStepThree = t("*Password does not match");
      emit(EndValidationsRegisterSteps());
      return;
    }
    stepThreeValid = true;
    errorStepThree = null;
    emit(EndValidationsRegisterSteps());
  }

  bool stepFourValid = false;

  XFile? profilePicture;
  XFile? drivingLicenseFront;
  XFile? drivingLicenseBack;
  XFile? workPermitFront;
  XFile? workPermitBack;

  int fileOrderNumber = 0;

  void startChooseFile(int fileOrder) {
    emit(StartValidationsRegisterSteps());
    fileOrderNumber = fileOrder;
    emit(EndValidationsRegisterSteps());
  }

  void validateStepFour() {
    emit(StartValidationsRegisterSteps());
    stepFourValid = profilePicture != null &&
        drivingLicenseFront != null &&
        drivingLicenseBack != null &&
        workPermitFront != null &&
        workPermitBack != null;
    emit(EndValidationsRegisterSteps());
  }

  Future<MultipartFile> _file(XFile file, String name) async {
    final bytes = await file.readAsBytes();
    return MultipartFile.fromBytes(
      bytes,
      filename: file.name.isNotEmpty ? file.name : name,
    );
  }

  Future<void> submitRegistration() async {
    validateStepFour();
    if (!stepFourValid) {
      emit(RegisterError(t("Upload all required images")));
      return;
    }
    isLoading = true;
    emit(RegisterLoading());
    try {
      final form = FormData.fromMap({
        "phone": _normalizedPhone(),
        "email": emailController.text.trim(),
        "firstName": firstNameController.text.trim(),
        "lastName": lastNameController.text.trim(),
        "password": passwordController.text,
        "profilePicture": await _file(profilePicture!, "profile.jpg"),
        "licenseFront": await _file(drivingLicenseFront!, "license_front.jpg"),
        "licenseBack": await _file(drivingLicenseBack!, "license_back.jpg"),
        "permitFront": await _file(workPermitFront!, "permit_front.jpg"),
        "permitBack": await _file(workPermitBack!, "permit_back.jpg"),
      });

      final res = await DioHelper.postData(
        url: EndPoints.register,
        auth: false,
        data: form,
      );
      isLoading = false;
      if (res.statusCode == 200 || res.statusCode == 201) {
        step = 5;
        emit(RegisterSuccess());
        emit(ChangeProgressRegister(5));
      } else {
        emit(RegisterError(submitProblem(res)));
      }
    } catch (e) {
      isLoading = false;
      emit(RegisterError(AccountErrors.fromException(e)));
    }
  }

  /// Why the server turned the application down, in words that name the
  /// cause: a photo it will not take, or whatever reason it gave.
  static String submitProblem(Response<dynamic> res) {
    final data = res.data;
    final text =
        data is Map ? (data['error']?.toString().toLowerCase() ?? '') : '';
    if (res.statusCode == 413 || text.contains('file too large')) {
      return t(
        "A photo is too large. Take it again and send the application once more.",
      );
    }
    if (text.contains('unsupported file type')) {
      return t(
        "A photo is in a file type that is not supported. Use JPG or PNG photos.",
      );
    }
    return AccountErrors.fromResponse(
      res,
      fallback: t("Could not send your application. Try again."),
    );
  }
}
