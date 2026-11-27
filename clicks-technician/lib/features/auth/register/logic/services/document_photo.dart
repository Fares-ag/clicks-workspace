import 'package:clicks_technician/core/l10n/tr.dart';

/// Limits for the five document photos sent with a sign-up.
class DocumentPhoto {
  DocumentPhoto._();

  /// Longest side, in pixels, the picker scales a photo down to. The text on
  /// a licence or permit is still readable at this size.
  static const double maxSide = 1600;

  /// JPEG quality the picker saves with. Together with [maxSide] a phone
  /// photo of several megabytes comes out at a few hundred kilobytes.
  static const int quality = 80;

  /// Largest photo that is sent. The server takes up to 5 MB per file, but
  /// when it has no file storage all five photos are kept inside one database
  /// record of at most 16 MB, so each one has to stay well under that.
  static const int maxBytes = 2 * 1024 * 1024;

  /// The file types the server's upload filter lets through.
  static const _types = {'jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif'};

  /// Why a picked photo cannot be sent, or null when it can.
  static String? problem({required String name, required int bytes}) {
    final dot = name.lastIndexOf('.');
    final type = dot < 0 ? '' : name.substring(dot + 1).toLowerCase();
    if (!_types.contains(type)) {
      return t('This file type is not supported. Choose a JPG or PNG photo.');
    }
    if (bytes > maxBytes) {
      return t(
        'This photo is too large (over 2 MB). Take it again or choose a smaller one.',
      );
    }
    return null;
  }
}
