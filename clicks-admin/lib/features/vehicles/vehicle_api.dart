import '../technicians/technician_api.dart';

/// Addresses of the vehicle APIs, as the website's store/vehicleApi.js and
/// vehicleConfigApi.js.
class VehicleApi {
  VehicleApi._();

  static const vehicles = '/vehicles';
  static String vehicle(String id) => '/vehicles/$id';
  static String toggleActive(String id) => '/vehicles/$id/toggle-active';
  static String unassignTechnician(String id) =>
      '/vehicles/$id/unassign-technician';

  static const makes = '/vehicle-makes';
  static String make(String id) => '/vehicle-makes/$id';
  static const models = '/vehicle-models';
  static String model(String id) => '/vehicle-models/$id';
}

String makeName(Map? v) {
  final m = v?['make'];
  return m is Map ? txt(m, 'makeName') : txt(v, 'make');
}

String modelName(Map? v) {
  final m = v?['model'];
  return m is Map ? txt(m, 'modelName') : txt(v, 'model');
}

/// "Toyota Camry".
String vehicleTitle(Map? v) {
  final s = '${makeName(v)} ${modelName(v)}'.trim();
  return s.isEmpty ? 'Vehicle' : s;
}

String idOf(dynamic v) {
  if (v is Map) return txt(v, '_id');
  return v?.toString() ?? '';
}
