import 'dart:io';

import 'package:open_file/open_file.dart';
import 'package:path_provider/path_provider.dart';

/// Saves the receipt and hands it to the phone's PDF viewer.
///
/// The file is shared through the app's file provider. Launching its
/// `file://` path directly is refused by Android 7 and later
/// (FileUriExposedException), which is why "Open PDF" used to fail.
Future<bool> openReceiptPdf(List<int> bytes, String filename) async {
  try {
    final dir = await getTemporaryDirectory();
    final safeName = filename.replaceAll(RegExp(r'[\\/]'), '_');
    final file = File('${dir.path}/$safeName');
    await file.writeAsBytes(bytes, flush: true);

    final result = await OpenFile.open(
      file.path,
      type: 'application/pdf',
    );
    return result.type == ResultType.done;
  } catch (_) {
    return false;
  }
}
