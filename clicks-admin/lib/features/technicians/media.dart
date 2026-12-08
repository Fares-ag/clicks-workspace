import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'technician_api.dart';

/// A picture chosen on the phone, ready to send.
class PickedUpload {
  const PickedUpload(this.name, this.bytes);
  final String name;
  final Uint8List bytes;

  MultipartFile toMultipart() => MultipartFile.fromBytes(
    bytes,
    filename: name,
    contentType: mediaTypeFor(name),
  );
}

/// The server accepts JPG, PNG, WEBP, GIF and PDF and checks the type sent.
DioMediaType mediaTypeFor(String name) {
  final ext = name.split('.').last.toLowerCase();
  switch (ext) {
    case 'png':
      return DioMediaType('image', 'png');
    case 'webp':
      return DioMediaType('image', 'webp');
    case 'gif':
      return DioMediaType('image', 'gif');
    case 'pdf':
      return DioMediaType('application', 'pdf');
    case 'heic':
    case 'heif':
      return DioMediaType('image', ext);
    default:
      return DioMediaType('image', 'jpeg');
  }
}

/// Opens the phone's photo picker. Null when nothing was chosen.
Future<PickedUpload?> pickImageUpload(BuildContext context) async {
  try {
    // Photos are kept inside the database (2 MB each at most), so a camera
    // picture is made lighter on the way.
    final file = await FilePicker.pickFile(
      type: FileType.image,
      compressionQuality: 70,
    );
    if (file == null) return null;
    final bytes = await file.readAsBytes();
    return PickedUpload(file.name, bytes);
  } catch (_) {
    if (context.mounted) {
      showToast(context, 'The photo could not be opened.', error: true);
    }
    return null;
  }
}

// --- Pictures from the server ---------------------------------------------
// Most pictures arrive as text ("data:image/jpeg;base64,..."). Each is turned
// into bytes once and kept, so lists do not decode it again on every build.

final Map<String, Uint8List> _decoded = {};
const _decodedLimit = 80;

bool isPdfSource(String? src) {
  final s = src ?? '';
  return s.startsWith('data:application/pdf') ||
      s.toLowerCase().split('?').first.endsWith('.pdf');
}

Uint8List? _bytesOf(String src) {
  final key =
      '${src.length}:${src.substring(src.length > 48 ? src.length - 48 : 0)}';
  final hit = _decoded[key];
  if (hit != null) return hit;
  final comma = src.indexOf(',');
  if (comma < 0) return null;
  try {
    final bytes = base64Decode(src.substring(comma + 1).trim());
    _decoded[key] = bytes;
    if (_decoded.length > _decodedLimit) _decoded.remove(_decoded.keys.first);
    return bytes;
  } catch (_) {
    return null;
  }
}

/// An image for [src] (a data text or a link), or null when there is none
/// or it is not a picture. [width] keeps small thumbnails light.
ImageProvider? imageFor(String? src, {int? width}) {
  final s = (src ?? '').trim();
  if (s.isEmpty || isPdfSource(s)) return null;
  ImageProvider? provider;
  if (s.startsWith('data:image')) {
    final bytes = _bytesOf(s);
    if (bytes != null) provider = MemoryImage(bytes);
  } else if (s.startsWith('http')) {
    provider = NetworkImage(s);
  }
  if (provider == null) return null;
  return width == null
      ? provider
      : ResizeImage(provider, width: width, allowUpscaling: false);
}

/// Shows a document or picture full screen, pinch to zoom.
Future<void> showDocumentViewer(
  BuildContext context, {
  required String title,
  required String? src,
}) async {
  final s = (src ?? '').trim();
  if (s.isEmpty) {
    showToast(context, 'No document uploaded', error: true);
    return;
  }
  if (isPdfSource(s)) {
    if (s.startsWith('http')) {
      await launchUrl(Uri.parse(s), mode: LaunchMode.externalApplication);
      return;
    }
    showToast(
      context,
      'This document is a PDF. Open it on the admin website to read it.',
      error: true,
    );
    return;
  }
  final image = imageFor(s);
  if (image == null) {
    showToast(context, 'This document cannot be shown.', error: true);
    return;
  }
  await showDialog<void>(
    context: context,
    builder:
        (ctx) => Dialog(
          insetPadding: const EdgeInsets.all(12),
          backgroundColor: Colors.black,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.only(left: 16),
                      child: Text(
                        title,
                        style: AdminTypography.body.copyWith(
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Close',
                    onPressed: () => Navigator.pop(ctx),
                    icon: const Icon(Icons.close, color: Colors.white),
                  ),
                ],
              ),
              Flexible(
                child: InteractiveViewer(
                  maxScale: 5,
                  child: Image(
                    image: image,
                    fit: BoxFit.contain,
                    errorBuilder:
                        (_, __, ___) => const Padding(
                          padding: EdgeInsets.all(32),
                          child: Text(
                            'This picture did not load.',
                            style: TextStyle(color: Colors.white),
                          ),
                        ),
                  ),
                ),
              ),
              const SizedBox(height: 12),
            ],
          ),
        ),
  );
}

// --- Technician photos ------------------------------------------------------

/// Every technician photo by id (GET /technicians/avatars), loaded once and
/// shared by every list, as on the website.
class TechnicianPhotos {
  TechnicianPhotos._();

  static final ValueNotifier<Map<String, String>> photos = ValueNotifier(
    const {},
  );
  static DateTime? _loadedAt;
  static Future<void>? _loading;

  static Future<void> ensureLoaded({bool force = false}) {
    final at = _loadedAt;
    if (!force && at != null && DateTime.now().difference(at).inMinutes < 5) {
      return Future.value();
    }
    return _loading ??= _load().whenComplete(() => _loading = null);
  }

  static void _set(dynamic data) {
    final raw = data is Map ? data['avatars'] : null;
    if (raw is! Map) return;
    photos.value = {
      for (final e in raw.entries)
        if (e.value is String && (e.value as String).isNotEmpty)
          e.key.toString(): e.value as String,
    };
  }

  static Future<void> _load() async {
    final res = await DioHelper.getWithMemory(
      url: TechApi.avatars,
      onData: _set,
    );
    if (DioHelper.isOk(res)) _loadedAt = DateTime.now();
  }
}

/// A technician's round photo; initials when there is none.
class TechAvatar extends StatelessWidget {
  const TechAvatar({super.key, required this.technician, this.size = 44});
  final Map? technician;
  final double size;

  @override
  Widget build(BuildContext context) {
    final own = txt(technician, 'profilePicture');
    if (own.isNotEmpty) return _circle(own);
    final id = techId(technician);
    return ValueListenableBuilder<Map<String, String>>(
      valueListenable: TechnicianPhotos.photos,
      builder: (context, photos, _) => _circle(photos[id]),
    );
  }

  Widget _circle(String? src) {
    final px = (size * 3).round();
    final image = imageFor(src, width: px);
    final initials =
        '${txt(technician, 'firstName').characters.firstOrNull ?? ''}'
                '${txt(technician, 'lastName').characters.firstOrNull ?? ''}'
            .toUpperCase();
    return CircleAvatar(
      radius: size / 2,
      backgroundColor: AppColors.primaryTint,
      foregroundImage: image,
      onForegroundImageError: image == null ? null : (_, __) {},
      child: Text(
        initials.isEmpty ? '?' : initials,
        style: AdminTypography.caption.copyWith(
          color: AppColors.primary,
          fontWeight: FontWeight.w700,
          fontSize: size * 0.32,
        ),
      ),
    );
  }
}

/// "Upload File here" box of the website's forms: tap to choose a picture.
class UploadBox extends StatelessWidget {
  const UploadBox({
    super.key,
    required this.label,
    required this.file,
    required this.onPicked,
    this.required = false,
    this.onFileText,
    this.error,
    this.enabled = true,
  });

  final String label;
  final PickedUpload? file;
  final ValueChanged<PickedUpload> onPicked;
  final bool required;

  /// "Current File" when one is already on record.
  final String? onFileText;
  final String? error;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final f = file;
    final text = f?.name ?? onFileText ?? 'Upload File here';
    final hasError = error != null && error!.isNotEmpty;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(required ? '$label*' : label, style: AdminTypography.label),
          const SizedBox(height: 6),
          InkWell(
            borderRadius: BorderRadius.circular(AppRadii.md),
            onTap:
                !enabled
                    ? null
                    : () async {
                      final picked = await pickImageUpload(context);
                      if (picked != null) onPicked(picked);
                    },
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(AppRadii.md),
                border: Border.all(
                  color: hasError ? AppColors.danger : AppColors.inputBorder,
                ),
              ),
              child: Row(
                children: [
                  if (f != null) ...[
                    ClipRRect(
                      borderRadius: BorderRadius.circular(4),
                      child: Image.memory(
                        f.bytes,
                        width: 36,
                        height: 36,
                        cacheWidth: 108,
                        fit: BoxFit.cover,
                        errorBuilder:
                            (_, __, ___) => const Icon(
                              Icons.insert_drive_file_outlined,
                              size: 28,
                              color: AppColors.muted,
                            ),
                      ),
                    ),
                    const SizedBox(width: 10),
                  ],
                  Expanded(
                    child: Text(
                      text,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AdminTypography.body.copyWith(
                        color:
                            f == null && onFileText == null
                                ? AppColors.muted
                                : null,
                      ),
                    ),
                  ),
                  const Icon(Icons.upload_file, color: AppColors.primary),
                ],
              ),
            ),
          ),
          if (hasError)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                error!,
                style: AdminTypography.caption.copyWith(
                  color: AppColors.danger,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// A date box ("Select date"); returns a calendar day "yyyy-MM-dd".
class DayField extends StatelessWidget {
  const DayField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.required = false,
    this.error,
    this.allowClear = false,
  });

  final String label;
  final String value;
  final ValueChanged<String> onChanged;
  final bool required;
  final String? error;
  final bool allowClear;

  Future<void> _pick(BuildContext context) async {
    final now = DateTime.now();
    final current = DateTime.tryParse(value) ?? now;
    final picked = await showDatePicker(
      context: context,
      initialDate: current,
      firstDate: DateTime(1990),
      lastDate: DateTime(now.year + 30),
    );
    if (picked == null) return;
    final m = picked.month.toString().padLeft(2, '0');
    final d = picked.day.toString().padLeft(2, '0');
    onChanged('${picked.year}-$m-$d');
  }

  @override
  Widget build(BuildContext context) {
    final hasError = error != null && error!.isNotEmpty;
    final day = DateTime.tryParse(value);
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(required ? '$label*' : label, style: AdminTypography.label),
          const SizedBox(height: 6),
          InkWell(
            onTap: () => _pick(context),
            child: InputDecorator(
              decoration: InputDecoration(
                errorText: hasError ? error : null,
                suffixIcon:
                    allowClear && value.isNotEmpty
                        ? IconButton(
                          tooltip: 'Clear the date',
                          icon: const Icon(Icons.clear, size: 18),
                          onPressed: () => onChanged(''),
                        )
                        : const Icon(Icons.calendar_today, size: 18),
              ),
              child: Text(
                day == null
                    ? 'Select date'
                    : MaterialLocalizations.of(context).formatMediumDate(day),
                style: AdminTypography.body.copyWith(
                  color: day == null ? AppColors.muted : null,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
