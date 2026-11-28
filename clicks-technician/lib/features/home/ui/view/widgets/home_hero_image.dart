import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../../../../../core/helper/cache_helper.dart';

/// Renders technician home hero from network URL or inline data URL (Azure fallback).
class HomeHeroImage extends StatelessWidget {
  const HomeHeroImage({
    super.key,
    required this.url,
    required this.fallbackAsset,
    this.fit = BoxFit.cover,
    this.cacheWidth,
    this.cacheHeight,
  });

  final String url;
  final String fallbackAsset;
  final BoxFit fit;
  final int? cacheWidth;
  final int? cacheHeight;

  static String _baseUrl(String raw) {
    if (raw.startsWith('data:')) {
      final q = raw.indexOf('?v=');
      final amp = raw.indexOf('&v=');
      final cut = q >= 0 ? q : (amp >= 0 ? amp : -1);
      return cut >= 0 ? raw.substring(0, cut) : raw;
    }
    return raw;
  }

  /// The last photo decoded. Home rebuilds on every state change (each
  /// 45-second refresh, each job step); decoding the 1-3 MB text each time
  /// cost 5-20 ms on the UI thread, and a new byte array each time also
  /// missed the image cache, so the JPEG was decoded again in full.
  static String? _lastRaw;
  static Uint8List? _lastBytes;

  static Uint8List? _decodeDataUrl(String raw) {
    if (identical(raw, _lastRaw) || raw == _lastRaw) return _lastBytes;
    final bytes = _decodeDataUrlUncached(raw);
    _lastRaw = raw;
    _lastBytes = bytes;
    return bytes;
  }

  static Uint8List? _decodeDataUrlUncached(String raw) {
    final dataUrl = _baseUrl(raw);
    if (!dataUrl.startsWith('data:')) return null;
    final comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    try {
      return base64Decode(dataUrl.substring(comma + 1));
    } catch (_) {
      return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final bytes = _decodeDataUrl(url);
    if (bytes != null && bytes.isNotEmpty) {
      return Image.memory(
        bytes,
        key: ValueKey(url),
        fit: fit,
        cacheWidth: cacheWidth,
        cacheHeight: cacheHeight,
        gaplessPlayback: true,
        errorBuilder: (_, __, ___) => Image.asset(
          fallbackAsset,
          fit: fit,
          cacheWidth: cacheWidth,
          cacheHeight: cacheHeight,
        ),
      );
    }

    if (url.startsWith('http://') || url.startsWith('https://')) {
      // The photo's own address needs the sign-in (since 1.2.7 it is no
      // longer inside the balance answer). The version in the address keeps
      // one download per photo.
      final token = CacheHelper.getAuthToken();
      return Image.network(
        url,
        key: ValueKey(url),
        headers: token == null || token.isEmpty
            ? null
            : {'Authorization': 'Bearer $token'},
        // Until the photo has arrived (2-3 s on a phone), keep the default
        // picture: the Home screen went blank dark red in between.
        frameBuilder: (context, child, frame, wasSynchronouslyLoaded) =>
            frame == null && !wasSynchronouslyLoaded
                ? Image.asset(
                    fallbackAsset,
                    fit: fit,
                    cacheWidth: cacheWidth,
                    cacheHeight: cacheHeight,
                  )
                : child,
        fit: fit,
        cacheWidth: cacheWidth,
        cacheHeight: cacheHeight,
        gaplessPlayback: true,
        errorBuilder: (_, __, ___) => Image.asset(
          fallbackAsset,
          fit: fit,
          cacheWidth: cacheWidth,
          cacheHeight: cacheHeight,
        ),
      );
    }

    return Image.asset(
      fallbackAsset,
      fit: fit,
      cacheWidth: cacheWidth,
      cacheHeight: cacheHeight,
    );
  }
}
