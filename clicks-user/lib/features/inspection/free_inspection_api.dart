import 'package:easy_localization/easy_localization.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/helper/booking_errors.dart';
import '../../core/services/notification_permission.dart';

/// The free inspection our team offered this customer: the time, the car and
/// what the customer has answered so far. Sent by the server on the Home
/// session as `free_inspection` while the offer is open.
class FreeInspectionOffer {
  final String id;

  /// `proposed`: waiting for the customer. `time_requested`: the customer
  /// asked for another time and is waiting for the team.
  final String status;

  /// The time the team offered.
  final DateTime? proposedFor;

  /// The offered time has gone by; it can only be changed now.
  final bool timePassed;

  /// A line from the team, shown next to the time.
  final String note;

  /// The time the customer asked for instead.
  final DateTime? requestedFor;

  final String? vehicleId;
  final String vehicleName;
  final String vehiclePlate;

  const FreeInspectionOffer({
    required this.id,
    required this.status,
    this.proposedFor,
    this.timePassed = false,
    this.note = '',
    this.requestedFor,
    this.vehicleId,
    this.vehicleName = '',
    this.vehiclePlate = '',
  });

  bool get awaitingTeam => status == 'time_requested';

  /// Null when the session carries no open offer.
  static FreeInspectionOffer? fromSession(Map<String, dynamic> session) =>
      fromJson(session['free_inspection']);

  static FreeInspectionOffer? fromJson(dynamic raw) {
    if (raw is! Map) return null;
    final status = raw['status']?.toString() ?? '';
    if (status != 'proposed' && status != 'time_requested') return null;
    final vehicle = raw['vehicle'];
    DateTime? time(String key) =>
        DateTime.tryParse(raw[key]?.toString() ?? '')?.toLocal();
    return FreeInspectionOffer(
      id: (raw['id'] ?? raw['_id'] ?? '').toString(),
      status: status,
      proposedFor: time('proposed_for'),
      timePassed: raw['time_passed'] == true,
      note: (raw['note'] ?? '').toString().trim(),
      requestedFor: time('requested_for'),
      vehicleId: vehicle is Map ? vehicle['id']?.toString() : null,
      vehicleName: vehicle is Map
          ? '${vehicle['make'] ?? ''} ${vehicle['model'] ?? ''}'.trim()
          : '',
      vehiclePlate: vehicle is Map ? (vehicle['plate'] ?? '').toString() : '',
    );
  }
}

class FreeInspectionApi {
  /// Confirms the offered time at this place. Returns the booking it
  /// created. Throws a message ready to show.
  static Future<Map<String, dynamic>> confirm({
    required double latitude,
    required double longitude,
    String? address,
    bool pinned = false,
    String? customerVehicleId,
  }) async {
    final response = await DioHelper.postData(
      url: EndPoints.freeInspectionConfirm,
      auth: true,
      data: {
        'latitude': latitude,
        'longitude': longitude,
        'location_source': pinned ? 'pin' : 'gps',
        if (address != null && address.trim().isNotEmpty)
          'address': address.trim(),
        if (customerVehicleId != null && customerVehicleId.isNotEmpty)
          'customer_vehicle_id': customerVehicleId,
      },
    );
    if (response.statusCode != 201 && response.statusCode != 200) {
      throw Exception(
        errorMessageForResponse(response, fallbackKey: 'inspection.failed'),
      );
    }
    // Booked: ask to notify them when a technician is assigned.
    NotificationPermission.askWhenItMatters();
    final data = response.data;
    final booking = data is Map ? data['service_request'] : null;
    if (booking is! Map) throw Exception('inspection.failed'.tr());
    return Map<String, dynamic>.from(booking);
  }

  /// Tells the team the offered time does not suit, and which one does.
  /// Throws a message ready to show.
  static Future<void> requestAnotherTime(DateTime preferred, {String? note}) async {
    final response = await DioHelper.postData(
      url: EndPoints.freeInspectionRequestTime,
      auth: true,
      data: {
        'preferred_for': preferred.toUtc().toIso8601String(),
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
      },
    );
    if (response.statusCode != 200) {
      throw Exception(
        errorMessageForResponse(response, fallbackKey: 'inspection.failed'),
      );
    }
  }
}
