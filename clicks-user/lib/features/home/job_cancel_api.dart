import 'package:clicks_user/features/home/cancel_feedback.dart';
import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/helper/booking_errors.dart';

class JobCancelApi {
  static Future<Map<String, dynamic>> cancelCustomer({
    required String jobId,
    required String reason,
  }) async {
    final response = await DioHelper.postData(
      url: EndPoints.cancelJobByCustomer(jobId),
      auth: true,
      data: {'reason': reason},
    );
    if (response.statusCode != 200) {
      // The server answered, so this is a refusal with a reason, not a bad
      // connection. Unknown reasons say "call us", never "check your
      // connection".
      throw CancelRefused(
        errorMessageForResponse(response, fallbackKey: 'home.cancel_refused'),
        code: DioHelper.errorCode(response),
      );
    }
    final data = response.data;
    if (data is Map<String, dynamic>) return data;
    return Map<String, dynamic>.from(data as Map);
  }
}
