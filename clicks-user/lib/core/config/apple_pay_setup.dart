import 'dart:convert';

import 'package:flutter/foundation.dart';

/// What the server publishes at `/api/config/public` → `apple_pay` when Apple
/// Pay is switched on. The Merchant ID must be the one in the app's
/// entitlements (ios/Runner/Runner.entitlements).
@immutable
class ApplePaySetup {
  final String merchantId;
  final String merchantName;
  final String countryCode;
  final String currencyCode;
  final List<String> supportedNetworks;

  const ApplePaySetup({
    required this.merchantId,
    required this.merchantName,
    this.countryCode = 'QA',
    this.currencyCode = 'QAR',
    this.supportedNetworks = const ['visa', 'masterCard', 'amex'],
  });

  /// Null when the payload has no usable Merchant ID.
  static ApplePaySetup? fromJson(Object? json) {
    if (json is! Map) return null;
    final merchantId = json['merchant_id']?.toString().trim() ?? '';
    if (merchantId.isEmpty) return null;
    final networks = json['supported_networks'];
    return ApplePaySetup(
      merchantId: merchantId,
      merchantName: (json['merchant_name']?.toString().trim().isNotEmpty ?? false)
          ? json['merchant_name'].toString().trim()
          : 'Clicks',
      countryCode: json['country_code']?.toString() ?? 'QA',
      currencyCode: json['currency_code']?.toString() ?? 'QAR',
      supportedNetworks: networks is List && networks.isNotEmpty
          ? networks.map((n) => n.toString()).toList()
          : const ['visa', 'masterCard', 'amex'],
    );
  }

  /// Configuration in the format the `pay` plugin expects for Apple Pay.
  String toPayConfigJson() => jsonEncode({
        'provider': 'apple_pay',
        'data': {
          'merchantIdentifier': merchantId,
          'displayName': merchantName,
          'merchantCapabilities': ['3DS'],
          'supportedNetworks': supportedNetworks,
          'countryCode': countryCode,
          'currencyCode': currencyCode,
        },
      });
}
