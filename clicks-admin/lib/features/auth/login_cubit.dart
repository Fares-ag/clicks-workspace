import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/config/app_config.dart';
import '../../core/helper/cache_helper.dart';

part 'login_state.dart';

/// What the sign-in screen asks for next.
enum LoginStep { password, twoStep, newPassword }

/// Admin sign-in (POST /api/auth/login).
///
/// The server may answer a right password with `{step: "two_step"}` (the
/// code from the authenticator app) or `{step: "new_password"}` (a new
/// password is required), and no tokens yet. The same request is sent again
/// with `code` and/or `newPassword` added. The old app took that answer as
/// "Invalid login response".
class LoginCubit extends Cubit<LoginState> {
  LoginCubit() : super(LoginInitial());

  String _email = '';
  String _password = '';
  String? _code;
  LoginStep _step = LoginStep.password;

  LoginStep get step => _step;

  Future<void> submitPassword(String email, String password) {
    _email = email.trim().toLowerCase();
    _password = password;
    _code = null;
    _step = LoginStep.password;
    return _send();
  }

  Future<void> submitCode(String code) {
    _code = code.replaceAll(RegExp(r'\s'), '');
    return _send();
  }

  Future<void> submitNewPassword(String newPassword) =>
      _send(newPassword: newPassword);

  void restart() {
    _step = LoginStep.password;
    _code = null;
    emit(LoginInitial());
  }

  Future<void> _send({String? newPassword}) async {
    emit(LoginLoading(_step));
    final res = await DioHelper.postData(
      url: EndPoints.login,
      auth: false,
      data: {
        'email': _email,
        'password': _password,
        if (_code != null && _code!.isNotEmpty) 'code': _code,
        if (newPassword != null) 'newPassword': newPassword,
      },
    );
    if (isClosed) return;
    final data = res.data is Map ? res.data as Map : const {};
    final stepName = data['step']?.toString();

    if (DioHelper.isOk(res) &&
        (data['accessToken'] ?? '').toString().isNotEmpty) {
      final user =
          data['user'] is Map
              ? (data['user'] as Map).map((k, v) => MapEntry(k.toString(), v))
              : <String, dynamic>{};
      if (!AdminRoles.canUseApp(user['role']?.toString())) {
        emit(
          const LoginError(
            'Your account cannot use the admin app. Use the website it was made for.',
          ),
        );
        _step = LoginStep.password;
        return;
      }
      await CacheHelper.secureWrite(
        CacheHelper.authTokenKey,
        data['accessToken'].toString(),
      );
      final refresh = (data['refreshToken'] ?? '').toString();
      if (refresh.isNotEmpty) {
        await CacheHelper.secureWrite(CacheHelper.refreshTokenKey, refresh);
      }
      // A new sign-in asks for the country again (2+ countries); the
      // answer's `countries` list is kept with the profile.
      await StaffCountries.forget();
      await CacheHelper.setUserProfile(StaffCountries.profileFrom(user, data));
      if (isClosed) return;
      emit(LoginSuccess());
      return;
    }

    if (stepName == 'two_step' || stepName == 'new_password') {
      final next =
          stepName == 'two_step' ? LoginStep.twoStep : LoginStep.newPassword;
      // A wrong code or a refused password comes back with the step and a
      // message; the first time the step is asked there is no message.
      final message = DioHelper.isOk(res) ? null : DioHelper.errorMessage(res);
      _step = next;
      emit(LoginNeedsStep(next, message: message));
      return;
    }

    if (res.statusCode == 0) {
      emit(
        LoginError(
          'Cannot reach ${AppConfig.apiBaseUrl}. Check the connection.',
          step: _step,
        ),
      );
      return;
    }
    emit(
      LoginError(
        DioHelper.errorMessage(res) ?? 'Invalid credentials',
        step: _step,
      ),
    );
  }
}
