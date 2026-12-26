import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

/// Where papers wait on the phone until the server has them: one folder per
/// technician, so nobody sees or sends another person's papers after
/// signing in on a shared phone. Signing out does not delete it.
class PapersStore {
  PapersStore(this.directory);

  final Directory directory;

  /// Tests and the screen-picture tool: a folder of their own.
  @visibleForTesting
  static Directory? debugRoot;

  static Future<PapersStore?> forTechnician(String technicianId) async {
    final id = technicianId.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '');
    if (id.isEmpty || kIsWeb) return null;
    try {
      final root = debugRoot ?? await getApplicationDocumentsDirectory();
      final dir = Directory('${root.path}/job_papers/$id');
      if (!dir.existsSync()) dir.createSync(recursive: true);
      return PapersStore(dir);
    } catch (_) {
      return null;
    }
  }

  File get _state => File('${directory.path}/waiting.json');

  File photo(String clientId) => File('${directory.path}/$clientId.jpg');

  Map<String, dynamic> read() {
    try {
      if (!_state.existsSync()) return {};
      final data = jsonDecode(_state.readAsStringSync());
      return data is Map<String, dynamic> ? data : {};
    } catch (_) {
      return {};
    }
  }

  /// Written to a second file first: a phone that dies half way keeps the
  /// earlier one.
  void write(Map<String, dynamic> state) {
    final next = File('${_state.path}.new');
    next.writeAsStringSync(jsonEncode(state), flush: true);
    next.renameSync(_state.path);
  }

  Future<void> putPhoto(String clientId, Uint8List bytes) =>
      photo(clientId).writeAsBytes(bytes, flush: true);

  void deletePhoto(String clientId) {
    try {
      final file = photo(clientId);
      if (file.existsSync()) file.deleteSync();
    } catch (_) {}
  }

  /// The ids of the photos on the phone.
  List<String> photoIds() {
    try {
      return [
        for (final f in directory.listSync())
          if (f is File && f.path.endsWith('.jpg'))
            f.uri.pathSegments.last.replaceAll('.jpg', ''),
      ];
    } catch (_) {
      return const [];
    }
  }
}
