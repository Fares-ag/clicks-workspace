import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:image/image.dart' as img;

import 'receipt_text.dart';

/// Reads PRINTED words on a photo, on the phone itself: nothing is sent
/// anywhere to be read. Handwriting is not read, and nothing here ever
/// stops the technician: when it does not work, they type.
class PaperReader {
  PaperReader._();

  static const _patience = Duration(seconds: 4);

  /// Tests and the screen-picture tool.
  @visibleForTesting
  static Future<List<ReadLine>> Function(String path)? debugRead;

  static Future<List<ReadLine>> _lines(String path) async {
    final fake = debugRead;
    if (fake != null) return fake(path);
    if (kIsWeb || !(Platform.isAndroid || Platform.isIOS)) return const [];
    final reader = TextRecognizer(script: TextRecognitionScript.latin);
    try {
      final read = await reader
          .processImage(InputImage.fromFilePath(path))
          .timeout(_patience);
      return [
        for (final block in read.blocks)
          for (final line in block.lines) _line(line),
      ];
    } catch (_) {
      return const [];
    } finally {
      // ignore: discarded_futures
      reader.close();
    }
  }

  static ReadLine _line(TextLine line) {
    final c = line.cornerPoints;
    final box = line.boundingBox;
    if (c.length != 4) {
      return ReadLine(line.text,
          x1: box.left,
          y1: box.center.dy,
          x2: box.right,
          y2: box.center.dy,
          height: box.height);
    }
    // Clockwise from the top left.
    return ReadLine(
      line.text,
      x1: (c[0].x + c[3].x) / 2,
      y1: (c[0].y + c[3].y) / 2,
      x2: (c[1].x + c[2].x) / 2,
      y2: (c[1].y + c[2].y) / 2,
      height: (c[3].y - c[0].y).abs().toDouble().clamp(6, 400),
    );
  }

  /// The red number on a job card or an invoice.
  static Future<ReadPaper> card(String path, String typedJobId) async =>
      ReadPaper(number: readNumber(await _lines(path), typedJobId));

  static Future<ReadPaper> receipt(String path) async =>
      readReceipt(await _lines(path));
}

/// The largest photo the server keeps is 700 KB.
const _maxPhotoBytes = 620 * 1024;

/// Makes a photo small enough to send on a weak connection and still easy to
/// read: at most 1,600 pixels on its long side.
Future<Uint8List?> shrinkPhoto(Uint8List bytes) async {
  try {
    return await compute(_shrink, bytes);
  } catch (_) {
    return null;
  }
}

Uint8List? _shrink(Uint8List bytes) {
  final decoded = img.decodeImage(bytes);
  if (decoded == null) return null;
  var picture = img.bakeOrientation(decoded);
  for (final (side, quality) in const [(1600, 78), (1600, 62), (1280, 60), (1024, 50)]) {
    if (picture.width > side || picture.height > side) {
      picture = picture.width >= picture.height
          ? img.copyResize(picture,
              width: side, interpolation: img.Interpolation.average)
          : img.copyResize(picture,
              height: side, interpolation: img.Interpolation.average);
    }
    final out = img.encodeJpg(picture, quality: quality);
    if (out.length <= _maxPhotoBytes) return out;
  }
  return null;
}
