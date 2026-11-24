import 'dart:async';

import 'package:bloc/bloc.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:dio/dio.dart';
import 'package:equatable/equatable.dart';

import '../../../../../core/api/auth_session.dart';
import '../../../../../core/api/dio_helper.dart';
import '../../../../../core/api/end_points.dart';
import '../../../../../core/helper/booking_errors.dart';
import '../../../../../core/helper/phone_number.dart';
import '../../../../../core/helper/sent_code.dart';
import '../../../../../core/services/fcm_notification_service.dart';

part 'login_state.dart';

class LoginCubit extends Cubit<LoginState> {
  LoginCubit() : super(LoginInitial());

  /// The sign-in code last asked for: which number, and when. Going back to
  /// the number and forward again does not send (and bill) another text.
  final sentCode = SentCode();

  /// The full number the code boxes are for.
  String? codePhone;

  // Makes each "show the boxes" / "use the password" a new state, so the
  // screen is told every time (two in the same clock tick would be equal).
  int _nonce = 0;

  /// [phone] is what the customer typed; [dialCode] the country picked
  /// beside the field (Qatar when there is no picker).
  void login(String phone, String pass, {String dialCode = '+974'}) async {
    emit(LoginLoading());
    try {
      var response = await DioHelper.postData(
        url: EndPoints.login,
        auth: false,
        data: {"phone_number": composePhone(phone, dialCode), "password": pass},
      );

      if (response.statusCode == 200) {
        await _signedIn(response);
      } else {
        emit(LoginError(
          errorMessageForResponse(response, fallbackKey: 'auth.please_try_again'),
        ));
      }
    } catch (e) {
      emit(LoginError(
        errorMessageForException(e, fallbackKey: 'auth.please_try_again'),
      ));
    }
  }

  /// Asks for a sign-in code by text message. Returns true when the code
  /// boxes should be shown (a code was sent, or the one already sent to this
  /// number still works). [force] is "Send again": it always sends.
  Future<bool> sendCode(
    String phone, {
    String dialCode = '+974',
    bool force = false,
  }) async {
    final full = composePhone(phone, dialCode);
    if (!isValidPhone(full)) {
      emit(LoginError('errors.phone_invalid'.tr()));
      return false;
    }
    if (!force && sentCode.stillGoodFor(full)) {
      codePhone = full;
      // A new state every time, or the screen (back on the number after
      // "Change number") would not be told to show the boxes again.
      emit(LoginCodeSent(full, ++_nonce));
      return true;
    }
    // One request at a time: each one sends (and bills) a text.
    if (state is LoginLoading) return false;
    emit(LoginLoading());
    try {
      final response = await DioHelper.postData(
        url: EndPoints.loginCodeSend,
        auth: false,
        data: {"phone_number": full},
      );
      if (response.statusCode == 200) {
        sentCode.sent(full);
        codePhone = full;
        emit(LoginCodeSent(full, ++_nonce));
        return true;
      }
      if (_codesUnavailable(response)) {
        emit(LoginUsePassword(++_nonce));
        return false;
      }
      emit(LoginError(
        errorMessageForResponse(response, fallbackKey: 'auth.please_try_again'),
      ));
    } catch (e) {
      emit(LoginError(
        errorMessageForException(e, fallbackKey: 'auth.please_try_again'),
      ));
    }
    return false;
  }

  /// Signs in with the code typed into the boxes.
  Future<void> verifyCode(String code) async {
    final phone = codePhone;
    if (phone == null || state is LoginLoading) return;
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      emit(LoginError('errors.otp_six_digits'.tr()));
      return;
    }
    emit(LoginLoading());
    try {
      final response = await DioHelper.postData(
        url: EndPoints.loginCodeVerify,
        auth: false,
        data: {"phone_number": phone, "otp": code},
      );
      if (response.statusCode == 200) {
        sentCode.forget();
        await _signedIn(response);
        return;
      }
      if (_codesUnavailable(response)) {
        emit(LoginUsePassword(++_nonce));
        return;
      }
      // Five wrong tries end the code: the next "Send code" must send.
      if (_codeOf(response) == 'OTP_TOO_MANY_ATTEMPTS') sentCode.forget();
      emit(LoginError(
        errorMessageForResponse(response, fallbackKey: 'auth.please_try_again'),
      ));
    } catch (e) {
      emit(LoginError(
        errorMessageForException(e, fallbackKey: 'auth.please_try_again'),
      ));
    }
  }

  static String? _codeOf(Response response) {
    final data = response.data;
    return data is Map ? data['code']?.toString() : null;
  }

  /// The server has code sign-in switched off, or does not know it yet
  /// (a plain "not found" with none of our error codes): use the password.
  static bool _codesUnavailable(Response response) {
    final code = _codeOf(response);
    // Switched off for everyone, or this account signs in with its password
    // only (the store reviewers' account).
    if (code == 'CODE_SIGN_IN_OFF' || code == 'USE_PASSWORD') return true;
    return response.statusCode == 404 && code == null;
  }

  Future<void> _signedIn(Response response) async {
    await CacheHelper.secureWrite(
      CacheHelper.authTokenKey,
      response.data["token"].toString(),
    );

    AuthSession.resetGuards();

    // Register for push alongside: signing in does not wait for
    // Google's push service (the splash screen registers again).
    unawaited(_registerFcmToken());

    emit(LoginSuccess());
  }

  /// Register FCM token with backend for push notifications
  Future<void> _registerFcmToken() async {
    // Never fails the login: registerWithBackend swallows its own errors.
    await FCMNotificationService.instance.registerWithBackend();
  }
}
