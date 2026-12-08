import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/dispatch_ui.dart';

/// Downloads a CSV from the server and lets the person save it on the
/// phone (the system "Save as" screen). Used by Performance and
/// Technician Logs, whose website pages have "Export CSV".
///
/// Returns true when the file was saved.
Future<bool> exportCsv(
  BuildContext context, {
  required String url,
  Map<String, dynamic>? query,
  required String fileName,
  required String failure,
  String? success,
}) async {
  final res = await DioHelper.getBytes(url: url, query: query);
  if (!context.mounted) return false;
  final bytes = res.data;
  if (!DioHelper.isOk(res) || bytes == null) {
    final message =
        res.statusCode == 0
            ? DioHelper.offlineMessage
            : _bytesError(bytes) ?? failure;
    showToast(context, message, error: true);
    return false;
  }
  try {
    final saved = await FilePicker.saveFile(
      fileName: fileName,
      bytes: Uint8List.fromList(bytes),
      mimeType: 'text/csv',
      dialogTitle: 'Save CSV',
    );
    if (saved == null) return false; // The person closed the save screen.
    if (context.mounted && success != null) showToast(context, success);
    return true;
  } catch (_) {
    if (context.mounted) {
      showToast(
        context,
        'The file could not be saved on this phone.',
        error: true,
      );
    }
    return false;
  }
}

/// The server's `{message}` inside an error answer that came back as bytes.
String? _bytesError(List<int>? bytes) {
  if (bytes == null || bytes.isEmpty) return null;
  try {
    final body = jsonDecode(utf8.decode(bytes));
    if (body is Map && body['message'] != null) {
      return body['message'].toString();
    }
  } catch (_) {}
  return null;
}
