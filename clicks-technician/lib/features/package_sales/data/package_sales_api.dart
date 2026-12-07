import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/action_errors.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:dio/dio.dart';

import 'package_sale.dart';

/// The answer to one call: a value, or a message the technician can read.
class SaleResult<T> {
  const SaleResult.ok(T this.value) : error = null, code = null;

  const SaleResult.failed(String this.error, {this.code}) : value = null;

  final T? value;
  final String? error;
  final String? code;

  bool get ok => error == null;
}

/// A sale that was started.
class StartedSale {
  const StartedSale({required this.sale, this.cashBalance});

  final PackageSale sale;

  /// After a cash sale: the cash the technician holds now.
  final num? cashBalance;
}

/// A new customer's car, as the form collects it.
class NewCar {
  const NewCar({
    required this.makeId,
    required this.modelId,
    required this.year,
    required this.plate,
  });

  final String makeId;
  final String modelId;
  final int year;
  final String plate;

  Map<String, dynamic> toJson() => {
    'vehicle_make': makeId,
    'vehicle_model': modelId,
    'year': year,
    'plate_number': plate.trim(),
  };
}

/// The package sale calls of the technician API.
class PackageSalesApi {
  PackageSalesApi._();

  /// The server's error codes, in the technician's words.
  static String? messageForCode(String code) => switch (code) {
    'PHONE_INVALID' => t('Enter the customer\'s full mobile number.'),
    'CUSTOMER_DELETED' => t(
      'This number belongs to a deleted account. The customer can bring it back by signing up in the app again.',
    ),
    'PHONE_ALREADY_REGISTERED' => t(
      'This number already has an account. Search for it instead.',
    ),
    'PHONE_COUNTRY_NOT_ALLOWED' => t(
      'Numbers from this country are not open for sign-up.',
    ),
    'NAME_INVALID' => t('Enter the customer\'s first and last name.'),
    'VEHICLE_FIELDS_REQUIRED' ||
    'VEHICLE_MAKE_UNKNOWN' ||
    'VEHICLE_MODEL_UNKNOWN' => t(
      'Choose the car\'s make and model from the list.',
    ),
    'VEHICLE_YEAR_INVALID' => t('Enter the car\'s year.'),
    'VEHICLE_PLATE_REQUIRED' => t('Enter the plate number.'),
    'PLATE_ALREADY_REGISTERED' => t(
      'This plate is already on another account.',
    ),
    'MEMBERSHIP_ALREADY_ACTIVE' => t(
      'This car already has a package of this kind.',
    ),
    'PACKAGE_SALE_WAITING' => t(
      'A package of this kind is already waiting for payment on this car.',
    ),
    'PACKAGE_SALE_RECEIPT_REQUIRED' => t(
      'Enter the receipt number from the card machine.',
    ),
    'PACKAGE_SALES_OFF' => t('Selling packages is switched off right now.'),
    'SKIPCASH_DISABLED' || 'CARD_NOT_AVAILABLE' => t(
      'Card payment is not available right now. Choose another way to pay.',
    ),
    'CHECKOUT_BUSY' => t(
      'A sale for this car is already being made. Wait a moment.',
    ),
    'PACKAGE_SALE_NOT_WAITING' => t(
      'This sale is not waiting for payment any more.',
    ),
    'MEMBERSHIP_PLAN_NOT_FOUND' || 'MEMBERSHIP_INTERVAL_UNAVAILABLE' => t(
      'This package is not sold any more. Choose another.',
    ),
    _ => null,
  };

  static SaleResult<T> _failure<T>(Response<dynamic> res, String fallback) {
    final data = res.data;
    final code = data is Map ? (data['code']?.toString() ?? '') : '';
    final known = code.isEmpty ? null : messageForCode(code);
    if (known != null) return SaleResult.failed(known, code: code);
    final status = res.statusCode ?? 0;
    final message = status >= 500 ? fallback : ActionErrors.fromResponse(res);
    return SaleResult.failed(
      message.trim().isEmpty ? fallback : message,
      code: code.isEmpty ? null : code,
    );
  }

  static SaleResult<T> _offline<T>(Object error, String fallback) {
    if (error is DioException && error.response != null) {
      return _failure(error.response!, fallback);
    }
    return SaleResult.failed(fallback);
  }

  static bool _good(Response<dynamic> res) =>
      res.statusCode == 200 || res.statusCode == 201;

  static String get _connection => t('Check your connection and try again.');

  static Future<SaleResult<SalesCount>> summary() async {
    final fallback = _connection;
    try {
      final res = await DioHelper.getData(url: EndPoints.packageSalesSummary);
      if (!_good(res)) return _failure(res, fallback);
      return SaleResult.ok(SalesCount.parse(res.data));
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<SaleResult<CustomerLookup>> findCustomer(String phone) async {
    final fallback = t('Could not look up this number. {why}', {
      'why': _connection,
    });
    try {
      final res = await DioHelper.getData(
        url: EndPoints.packageSaleCustomer,
        query: {'phone': phone.trim()},
      );
      if (!_good(res)) return _failure(res, fallback);
      return SaleResult.ok(CustomerLookup.parse(res.data));
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<SaleResult<CustomerLookup>> createCustomer({
    required String phone,
    required String name,
    required NewCar car,
  }) async {
    final fallback = t('Could not add the customer. {why}', {
      'why': _connection,
    });
    try {
      final res = await DioHelper.postData(
        url: EndPoints.packageSaleCustomers,
        data: {
          'phone': phone.trim(),
          'name': name.trim(),
          'vehicle': car.toJson(),
        },
      );
      if (!_good(res)) return _failure(res, fallback);
      return SaleResult.ok(CustomerLookup.parse(res.data));
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<SaleResult<CustomerLookup>> addCar(
    String customerId,
    NewCar car,
  ) async {
    final fallback = t('Could not add the car. {why}', {'why': _connection});
    try {
      final res = await DioHelper.postData(
        url: EndPoints.packageSaleCustomerCars(customerId),
        data: {'vehicle': car.toJson()},
      );
      if (!_good(res)) return _failure(res, fallback);
      return SaleResult.ok(CustomerLookup.parse(res.data));
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<SaleResult<SaleOptions>> options(String carId) async {
    final fallback = t('Could not load the packages. {why}', {
      'why': _connection,
    });
    try {
      final res = await DioHelper.getData(
        url: EndPoints.packageSalePlans,
        query: {'vehicle_id': carId},
      );
      if (!_good(res)) return _failure(res, fallback);
      return SaleResult.ok(SaleOptions.parse(res.data));
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<SaleResult<StartedSale>> sell({
    required String carId,
    required String planId,
    required String interval,
    required SaleMethod method,
    String reference = '',
  }) async {
    final fallback = t('Could not start the sale. {why}', {'why': _connection});
    try {
      final res = await DioHelper.postData(
        url: EndPoints.packageSales,
        data: {
          'vehicle_id': carId,
          'plan_id': planId,
          'interval': interval,
          'method': method.wire,
          if (reference.trim().isNotEmpty) 'reference': reference.trim(),
          'lang': appIsArabic ? 'ar' : 'en',
        },
      );
      if (!_good(res)) return _failure(res, fallback);
      final data = res.data;
      final sale = PackageSale.tryParse(data is Map ? data['sale'] : null);
      if (sale == null) return SaleResult.failed(fallback);
      final balance = data is Map ? data['cash_balance'] : null;
      return SaleResult.ok(
        StartedSale(sale: sale, cashBalance: balance is num ? balance : null),
      );
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<SaleResult<SalesPage>> list() async {
    final fallback = t('Could not load your package sales. {why}', {
      'why': _connection,
    });
    try {
      final res = await DioHelper.getData(url: EndPoints.packageSales);
      if (!_good(res)) return _failure(res, fallback);
      return SaleResult.ok(SalesPage.parse(res.data));
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<SaleResult<PackageSale>> _one(
    Future<Response<dynamic>> Function() call,
    String fallback,
  ) async {
    try {
      final res = await call();
      if (!_good(res)) return _failure(res, fallback);
      final data = res.data;
      final sale = PackageSale.tryParse(data is Map ? data['sale'] : null);
      if (sale == null) return SaleResult.failed(fallback);
      return SaleResult.ok(sale);
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<SaleResult<PackageSale>> get(String id) => _one(
    () => DioHelper.getData(url: EndPoints.packageSale(id)),
    t('Could not load the sale. {why}', {'why': _connection}),
  );

  static Future<SaleResult<PackageSale>> cancel(String id) => _one(
    () => DioHelper.postData(
      url: EndPoints.packageSaleCancel(id),
      data: const <String, dynamic>{},
    ),
    t('Could not cancel the offer. {why}', {'why': _connection}),
  );
}
