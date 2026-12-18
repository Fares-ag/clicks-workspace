import 'package:bloc/bloc.dart';
import 'package:equatable/equatable.dart';

import '../../../../../core/api/dio_helper.dart';
import '../../../../../core/api/end_points/end_points.dart';
import '../../../../../core/helper/account_errors.dart';
import '../../../../../core/helper/cache_helper.dart';
import '../../../../../core/helper/phone_input.dart';
import '../../../../../core/l10n/tr.dart';
import '../../../../../core/sos_services/technician_socket_service.dart';
import '../../../../../core/config/tech_market.dart';

part 'login_state.dart';

class LoginCubit extends Cubit<LoginState> {
  LoginCubit() : super(LoginInitial());

  /// What is sent to sign in. A Qatar number in any shape ("55123456",
  /// "+974 5512 3456", Arabic digits) goes as +974XXXXXXXX, an Egyptian
  /// mobile ("01012345678", "+20 101 234 5678") as +20XXXXXXXXXX.
  static Map<String, dynamic> loginPayload(String identifier, String password) {
    final raw = identifier.trim();
    if (raw.contains('@')) {
      return {"email": raw, "password": password};
    }
    return {"phone": PhoneInput.e164(raw), "password": password};
  }

  void login(String phone, String password) async {
    emit(LoginLoading());
    try {
      final payload = loginPayload(phone, password);
      var response = await DioHelper.postData(
        url: EndPoints.login,
        auth: false,
        data: payload,
      );

      if (response.statusCode == 200) {
        final data = response.data as Map;
        final token = data['token']?.toString();
        // The market this technician works in (currency, map centre). From
        // Qatar's values each time: on a shared phone the technician before
        // must not leave their country's currency behind when the answer
        // names no market.
        TechMarket.reset();
        await TechMarket.apply(data['market']);
        final technician = (data['technician'] as Map?) ?? {};

        if (token != null && token.isNotEmpty) {
          await CacheHelper.secureWrite(CacheHelper.authTokenKey, token);
        }
        if (technician['id'] != null) {
          await CacheHelper.save("technician_id", technician['id'].toString());
        }

        final name = "${technician['firstName'] ?? ''} ${technician['lastName'] ?? ''}".trim();
        if (name.isNotEmpty) {
          await CacheHelper.save("technician_name", name);
        }

        final techPhone = technician['phone']?.toString() ?? payload['phone']?.toString();
        if (techPhone != null && techPhone.isNotEmpty) {
          await CacheHelper.save("technician_phone", techPhone);
        }
        final techEmail = technician['email']?.toString();
        if (techEmail != null && techEmail.isNotEmpty) {
          await CacheHelper.save("technician_email", techEmail);
        }
        final rejection = technician['rejectionReason']?.toString();
        if (rejection != null) {
          await CacheHelper.save("rejection_reason", rejection);
        }

        final applicationStatus = (technician['applicationStatus'] ?? 'Pending').toString();
        await CacheHelper.save("application_status", applicationStatus);

        TechnicianSocketService().reconnect();

        emit(LoginSuccess(applicationStatus));
      } else if (response.statusCode == 401) {
        emit(LoginError(t("Wrong phone number or password.")));
      } else {
        // Anything else is not about the password: a deactivated account,
        // too many tries, or the server being down.
        emit(LoginError(AccountErrors.fromResponse(
          response,
          fallback: t("Could not sign in. Try again."),
        )));
      }
    } catch (e) {
      emit(LoginError(AccountErrors.fromException(e)));
    }
  }
}
