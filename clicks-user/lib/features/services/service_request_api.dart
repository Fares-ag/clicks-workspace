import 'package:dio/dio.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/helper/booking_errors.dart';
import '../../core/services/notification_permission.dart';

class ServiceRequestApi {
  static Future<Map<String, dynamic>> create({
    required String serviceType,
    required String timing,
    required double latitude,
    required double longitude,
    String? customerVehicleId,
    bool skipVehicle = false,
    DateTime? scheduledFor,
    String? clientRequestId,
    String? address,
    String? note,
    bool pinned = false,
  }) async {
    final response = await DioHelper.postData(
      url: EndPoints.serviceRequests,
      auth: true,
      data: {
        if (clientRequestId != null) 'client_request_id': clientRequestId,
        'service_type': serviceType,
        'timing': timing,
        'latitude': latitude,
        'longitude': longitude,
        'location_source': pinned ? 'pin' : 'gps',
        if (address != null && address.trim().isNotEmpty)
          'address': address.trim(),
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
        'skip_vehicle': skipVehicle,
        if (!skipVehicle &&
            customerVehicleId != null &&
            customerVehicleId.isNotEmpty)
          'customer_vehicle_id': customerVehicleId,
        if (timing == 'scheduled' && scheduledFor != null)
          'scheduled_for': scheduledFor.toUtc().toIso8601String(),
      },
    );
    if (response.statusCode != 201 && response.statusCode != 200) {
      throw Exception(bookingCreateErrorMessage(DioHelper.errorCode(response)));
    }
    // Booked: ask to notify them when a technician is assigned.
    NotificationPermission.askWhenItMatters();
    final data = response.data;
    if (data is Map<String, dynamic>) return data;
    return Map<String, dynamic>.from(data as Map);
  }

  static Future<Map<String, dynamic>?> getActive() async {
    final response = await DioHelper.getData(
      url: EndPoints.serviceRequestsActive,
      auth: true,
    );
    if (response.statusCode != 200) return null;
    final data = response.data;
    if (data is! Map) return null;
    final active = data['active_service_request'];
    if (active is Map) return Map<String, dynamic>.from(active);
    return null;
  }

  /// The times on [day] that cannot take another booking. Empty when the
  /// server sets no limit, and when it cannot be reached: a full time is
  /// then refused at booking, with its own message.
  static Future<List<DateTime>> fullSlots(DateTime day) async {
    try {
      final date = '${day.year.toString().padLeft(4, '0')}-'
          '${day.month.toString().padLeft(2, '0')}-'
          '${day.day.toString().padLeft(2, '0')}';
      final response = await DioHelper.getData(
        url: EndPoints.serviceRequestSlots,
        query: {'date': date},
        auth: true,
      );
      final data = response.data;
      if (response.statusCode != 200 || data is! Map) return const [];
      final full = data['full'];
      if (full is! List) return const [];
      return full
          .map((e) => DateTime.tryParse(e.toString()))
          .whereType<DateTime>()
          .toList();
    } catch (_) {
      return const [];
    }
  }

  /// Moves a booking to another time. Throws a message ready to show.
  static Future<void> reschedule(String id, DateTime when) async {
    final response = await DioHelper.postData(
      url: EndPoints.rescheduleServiceRequest(id),
      auth: true,
      data: {'scheduled_for': when.toUtc().toIso8601String()},
    );
    if (response.statusCode != 200) {
      throw Exception(
        errorMessageForResponse(
          response,
          fallbackKey: 'services.reschedule_failed',
        ),
      );
    }
  }

  /// Attaches one photo to a booking. False when it could not be saved.
  static Future<bool> addPhoto(String id, String path) async {
    try {
      final response = await DioHelper.postData(
        url: EndPoints.serviceRequestPhotos(id),
        auth: true,
        data: FormData.fromMap({
          'photo': await MultipartFile.fromFile(
            path,
            filename: path.split(RegExp(r'[\\/]')).last,
          ),
        }),
      );
      return response.statusCode == 201;
    } catch (_) {
      return false;
    }
  }

  static Future<void> cancel(String id, {String? reason}) async {
    final response = await DioHelper.postData(
      url: EndPoints.cancelServiceRequest(id),
      auth: true,
      data: {'reason': reason ?? 'cancelled_by_customer'},
    );
    if (response.statusCode != 200) {
      // Translated by code; the server's English sentence is never shown.
      throw Exception(
        errorMessageForResponse(response, fallbackKey: 'home.cancel_failed'),
      );
    }
  }
}
