import 'dart:async';

import 'package:clicks_user/core/api/dio_helper.dart';
import 'package:clicks_user/core/api/end_points.dart';
import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/sos_services/sos_support_contact.dart';
import 'package:clicks_user/features/my_cars/models/car_response_model.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// Hands what Siri, the car widget, the Live Activity and the control need
/// to the iPhone's native side (channel `sanad/car`, iOS `CarBridge.swift`):
/// the sign-in, the cars, the API address, the language and the support
/// phone. Also opens the SOS screen when the control or the lock-screen
/// widget asks. Where nothing answers (Android, tests) calls are ignored.
class CarBridge {
  CarBridge._();
  static final CarBridge instance = CarBridge._();

  static const _channel = MethodChannel('sanad/car');

  bool _started = false;
  String? _lastKey;
  String? _carsForToken;
  List<Map<String, Object?>> _cars = const [];
  void Function(String source)? _openSos;

  void start() {
    if (_started || !_supported) return;
    _started = true;
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'openSos') await _deliverPendingOpen();
      return null;
    });
  }

  static bool get _supported =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.iOS;

  /// One car as the native side reads it.
  @visibleForTesting
  static Map<String, Object?> carArgs(
    CarResponseModel car, {
    required bool isDefault,
  }) {
    final model = car.vehicleModel?.modelName?.trim() ?? '';
    final make = car.vehicleMake?.makeName?.trim() ?? '';
    return {
      'id': car.sId ?? '',
      'name': model.isNotEmpty ? model : make,
      'plate': car.plateNumber?.trim() ?? '',
      'default': isDefault,
    };
  }

  /// The arguments of `setState`, or null when nobody is signed in.
  @visibleForTesting
  static Map<String, Object?>? stateArgs({
    required String? token,
    required String baseUrl,
    required bool arabic,
    required String supportPhone,
    required List<Map<String, Object?>> cars,
  }) {
    if (token == null || token.isEmpty) return null;
    return {
      'token': token,
      'base_url': baseUrl,
      'language': arabic ? 'ar' : 'en',
      'support_phone': supportPhone,
      'cars': cars,
    };
  }

  /// Follows sign-in, renewal, sign-out and resume (called from
  /// WatchBridge.sync). Sign-out clears everything the car side holds.
  void sync({bool force = false}) {
    if (!_supported) return;
    start();
    final token = CacheHelper.getAuthToken();
    if (token == null || token.isEmpty) {
      // A token the locked phone would not hand over is not a sign-out:
      // Siri and the CarPlay widget keep the sign-in they already hold.
      if (CacheHelper.authTokenUnreadable) return;
      _cars = const [];
      _carsForToken = null;
      if (_lastKey != '') {
        _lastKey = '';
        unawaited(_invoke('clear'));
      }
      return;
    }
    _send(force: force);
    if (_carsForToken != token) {
      _carsForToken = token;
      unawaited(refreshCars());
    }
  }

  /// After a car is added, edited or removed.
  Future<void> refreshCars() async {
    if (!_supported) return;
    final token = CacheHelper.getAuthToken();
    if (token == null || token.isEmpty) return;
    try {
      final response = await DioHelper.getData(url: EndPoints.vehicles);
      if (response.statusCode != 200) return;
      final list = (response.data['vehicles'] as List? ?? const [])
          .map((e) => CarResponseModel.fromJson(e))
          .toList();
      setCars(list);
    } catch (_) {}
  }

  /// The customer's cars; the first is the default.
  void setCars(List<CarResponseModel> cars) {
    if (!_supported) return;
    final usable = cars.where((c) => (c.sId ?? '').isNotEmpty).toList();
    _cars = [
      for (var i = 0; i < usable.length; i++)
        carArgs(usable[i], isDefault: i == 0),
    ];
    _send();
  }

  void _send({bool force = false}) {
    final args = stateArgs(
      token: CacheHelper.getAuthToken(),
      baseUrl: EndPoints.baseUrl,
      arabic: appIsArabic,
      supportPhone: SosSupportContact.phone,
      cars: _cars,
    );
    if (args == null) return;
    final key = args.toString();
    if (!force && key == _lastKey) return;
    _lastKey = key;
    unawaited(_invoke('setState', args));
  }

  /// The in-app SOS stage, for the Live Activity and the widget.
  Future<void> activity(Map<String, Object?> args) => _invoke('activity', args);

  /// Home calls this while it is on screen; a waiting request to open the
  /// SOS screen is handed over at once.
  void attachHome(void Function(String source) openSos) {
    _openSos = openSos;
    unawaited(_deliverPendingOpen());
  }

  void detachHome(void Function(String source) openSos) {
    if (_openSos == openSos) _openSos = null;
  }

  Future<void> _deliverPendingOpen() async {
    final open = _openSos;
    if (open == null) return;
    final source = await _invoke<String>('takePendingLink');
    if (source != null && source.isNotEmpty) open(source);
  }

  Future<T?> _invoke<T>(String method, [Object? args]) async {
    if (!_supported) return null;
    try {
      return await _channel.invokeMethod<T>(method, args);
    } on MissingPluginException {
      return null;
    } catch (_) {
      return null;
    }
  }
}
