/// One service on the Services tab as the server describes it (Admin > App
/// Settings > Services in the app): its names and short lines in both
/// languages, its filter group, whether it is on and can be asked for now,
/// and the address of a photo when the admin chose one.
///
/// Servers before 1.3.3 send only `type`, `enabled` and `allow_now`; they
/// produce no entries, and the Services tab keeps the app's own list.
class ServiceCatalogEntry {
  final String type;
  final bool enabled;
  final bool allowNow;

  /// `maintenance`, `wash` or `other`.
  final String group;
  final String nameEn;
  final String nameAr;
  final String descEn;
  final String descAr;

  /// Full address of the admin's photo; null shows the app's own photo.
  final String? photoUrl;

  /// Added by an admin, so the app has no words or photo of its own for it.
  final bool custom;

  const ServiceCatalogEntry({
    required this.type,
    required this.enabled,
    required this.allowNow,
    required this.group,
    required this.nameEn,
    required this.nameAr,
    required this.descEn,
    required this.descAr,
    required this.photoUrl,
    required this.custom,
  });

  /// The name in the app's language, else the other one.
  String name({required bool arabic}) {
    final first = arabic ? nameAr : nameEn;
    return first.isNotEmpty ? first : (arabic ? nameEn : nameAr);
  }

  /// The short line in the app's language; may be empty.
  String description({required bool arabic}) => arabic ? descAr : descEn;

  /// An entry from one row of `service_booking.services`, or null when the
  /// row has no type or no names (an older server). A relative photo address
  /// is joined to [apiBase].
  static ServiceCatalogEntry? fromJson(
    Map<dynamic, dynamic> row, {
    required String apiBase,
  }) {
    String text(String key) => (row[key] ?? '').toString().trim();
    final type = text('type');
    final nameEn = text('name_en');
    final nameAr = text('name_ar');
    if (type.isEmpty || (nameEn.isEmpty && nameAr.isEmpty)) return null;
    return ServiceCatalogEntry(
      type: type,
      enabled: row['enabled'] != false,
      allowNow: row['allow_now'] != false,
      group: text('group'),
      nameEn: nameEn,
      nameAr: nameAr,
      descEn: text('desc_en'),
      descAr: text('desc_ar'),
      photoUrl: _photoAddress(text('photo_url'), apiBase),
      custom: row['custom'] == true,
    );
  }

  static String? _photoAddress(String raw, String apiBase) {
    if (raw.isEmpty) return null;
    if (raw.startsWith('https://') || raw.startsWith('http://')) return raw;
    if (!raw.startsWith('/')) return null;
    final base =
        apiBase.endsWith('/')
            ? apiBase.substring(0, apiBase.length - 1)
            : apiBase;
    return '$base$raw';
  }
}
