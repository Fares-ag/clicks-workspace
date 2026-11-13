import 'package:bloc/bloc.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:equatable/equatable.dart';
import 'package:flutter/foundation.dart' show kDebugMode;

import '../../../../../core/api/auth_session.dart';
import '../../../../../core/api/dio_helper.dart';
import '../../../../../core/api/end_points.dart';
import '../../../../../core/helper/booking_errors.dart';
import '../../../../../core/helper/phone_number.dart';
import '../../../../../core/services/fcm_notification_service.dart';

part 'login_state.dart';

void _log(String msg) {
  if (kDebugMode) {
    // ignore: avoid_print
    print(msg);
  }
}

class LoginCubit extends Cubit<LoginState> {
  LoginCubit() : super(LoginInitial());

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
        await CacheHelper.secureWrite(
          CacheHelper.authTokenKey,
          response.data["token"].toString(),
        );
        
        AuthSession.resetGuards();

        // Register FCM token for push notifications
        await _registerFcmToken();

        emit(LoginSuccess());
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

  /// Register FCM token with backend for push notifications
  Future<void> _registerFcmToken() async {
    try {
      final fcmToken = await FCMNotificationService.instance.getToken();
      if (fcmToken != null) {
        await DioHelper.postData(
          url: EndPoints.fcmToken,
          data: {'fcm_token': fcmToken},
          auth: true,
        );
        _log('🔔 FCM token registered with backend');
      } else {
        _log('⚠️ FCM token not available');
      }
    } catch (e) {
      // Don't fail login if FCM registration fails
      _log('⚠️ Failed to register FCM token: $e');
    }
  }
}
