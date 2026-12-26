import 'dart:typed_data';

import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/action_errors.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:dio/dio.dart';

import 'paper_models.dart';

/// The answer to one call: a value; or the server's refusal with its code
/// and words; or no answer at all ([offline]), which is worth trying again.
class PapersAnswer<T> {
  const PapersAnswer.ok(T this.value)
      : code = '',
        message = '',
        data = const {},
        offline = false;

  const PapersAnswer.refused(this.code, this.message, [this.data = const {}])
      : value = null,
        offline = false;

  const PapersAnswer.offline(this.message)
      : value = null,
        code = '',
        data = const {},
        offline = true;

  final T? value;
  final String code;
  final String message;
  final Map<dynamic, dynamic> data;

  /// No connection, or the server is not answering now.
  final bool offline;

  bool get ok => value != null;
}

/// What the server says after papers were saved.
class SavedPapers {
  const SavedPapers({required this.entry, this.next, this.toSubmit = 0});

  final PapersEntry entry;
  final NextJob? next;
  final int toSubmit;
}

/// The job papers calls of the technician API.
class PapersApi {
  PapersApi._();

  /// The server's codes, in the technician's words.
  static String? messageForCode(String code) => switch (code) {
        'CHECKED' || 'DONE' => t('Finance has already checked this one.'),
        'JOB_ID_TAKEN' =>
          t('That number is already on another of your jobs. Check the card.'),
        'NOT_NEEDED' => t('This job does not need papers.'),
        'PHOTO_TOO_LARGE' ||
        'FILE_TOO_LARGE' ||
        'NOT_A_PHOTO' ||
        'UNSUPPORTED_FILE_TYPE' =>
          t('The photo did not work. Please take it again.'),
        'TAKE_AGAIN' => t('Take the photo again first.'),
        'NOT_COMPLETE' => t('Something is still missing.'),
        'OFF' => t('This is switched off now. Take the papers to finance.'),
        _ => null,
      };

  static String get _offlineText =>
      t('No internet now. Check your connection and try again.');

  /// One call. [words] puts the server's code in the technician's words.
  static Future<PapersAnswer<T>> call<T>(
    Future<Response<dynamic>> Function() send,
    T? Function(dynamic data) parse, {
    String? Function(String code, Map<dynamic, dynamic> data)? words,
  }) async {
    try {
      final res = await send();
      final status = res.statusCode ?? 0;
      final data = res.data;
      if (status == 200 || status == 201) {
        final value = parse(data);
        return value == null
            ? PapersAnswer.offline(_offlineText)
            : PapersAnswer.ok(value);
      }
      // A gateway page, a restart, too many calls: worth trying again.
      if (status >= 500 || status == 429 || status == 408 || status == 0) {
        return PapersAnswer.offline(_offlineText);
      }
      final map = data is Map ? data : const {};
      final code = (map['code'] ?? '').toString();
      return PapersAnswer.refused(
        code.isEmpty ? '$status' : code,
        (words == null ? messageForCode(code) : words(code, map)) ??
            ActionErrors.fromResponse(res),
        map,
      );
    } on DioException {
      return PapersAnswer.offline(_offlineText);
    }
  }

  static Future<PapersAnswer<PapersSummary>> summary() => call(
        () => DioHelper.getData(url: EndPoints.papersSummary),
        (data) => data is Map ? PapersSummary.parse(data) : null,
      );

  static Future<PapersAnswer<PapersPage>> jobs(PapersTab tab, {int page = 1}) =>
      call(
        () => DioHelper.getData(
          url: EndPoints.papersJobs,
          query: {'tab': tab.wire, 'page': page},
        ),
        (data) => data is Map ? PapersPage.parse(data) : null,
      );

  static Future<PapersAnswer<PapersOfJob>> job(String id) => call(
        () => DioHelper.getData(url: EndPoints.papersJob(id)),
        PapersOfJob.tryParse,
      );

  static Future<PapersAnswer<SavedPapers>> save(
    String jobId,
    PapersState papers, {
    required bool submit,
    String correctedJobId = '',
  }) =>
      call(
        () => DioHelper.putData(
          url: EndPoints.papersJob(jobId),
          data: {
            'papers': {
              for (final e in papers.papers.entries) e.key.wire: e.value.toBody(),
            },
            'battery_from': papers.batteryFrom,
            'bought': papers.bought,
            'receipts': [for (final r in papers.receipts) r.toBody()],
            if (correctedJobId.isNotEmpty) 'job_id': correctedJobId,
            'submit': submit,
          },
        ),
        (data) {
          final entry = PapersEntry.tryParse(data);
          if (entry == null) return null;
          final counts = (data as Map)['counts'];
          final left = counts is Map ? counts['to_submit'] : null;
          return SavedPapers(
            entry: entry,
            next: NextJob.tryParse(data['next']),
            toSubmit: left is num ? left.toInt() : 0,
          );
        },
      );

  static Future<PapersAnswer<bool>> sendPhoto({
    required String clientId,
    required String kind,
    required Uint8List bytes,
    String jobId = '',
  }) =>
      call(
        () => DioHelper.postData(
          url: EndPoints.papersPhotos,
          data: FormData.fromMap({
            'client_id': clientId,
            'kind': kind,
            if (jobId.isNotEmpty) 'job_id': jobId,
            'photo': MultipartFile.fromBytes(
              bytes,
              filename: '$clientId.jpg',
              contentType: DioMediaType('image', 'jpeg'),
            ),
          }),
        ),
        (_) => true,
      );

  static Future<PapersAnswer<Uint8List>> photo(String clientId) => call(
        () => DioHelper.getBytes(url: EndPoints.papersPhoto(clientId)),
        (data) => data is List<int> ? Uint8List.fromList(data) : null,
      );

  static List<VanReceipt>? _vanList(dynamic data) {
    if (data is! Map || data['receipts'] is! List) return null;
    return [
      for (final row in data['receipts'] as List)
        if (row is Map)
          VanReceipt.parse(row.map((k, v) => MapEntry('$k', v))),
    ];
  }

  static VanReceipt? _van(dynamic data) {
    final row = data is Map ? data['receipt'] : null;
    return row is Map
        ? VanReceipt.parse(row.map((k, v) => MapEntry('$k', v)))
        : null;
  }

  static Future<PapersAnswer<List<VanReceipt>>> vanReceipts() => call(
      () => DioHelper.getData(url: EndPoints.papersVanReceipts), _vanList);

  static Future<PapersAnswer<VanReceipt>> sendVanReceipt(VanReceipt receipt) =>
      call(
        () => DioHelper.postData(
            url: EndPoints.papersVanReceipts, data: receipt.toBody()),
        _van,
      );

  /// A van receipt finance sent back, photographed again.
  static Future<PapersAnswer<VanReceipt>> resendVanReceipt(
          VanReceipt receipt) =>
      call(
        () => DioHelper.postData(
          url: EndPoints.papersVanReceiptPhoto(receipt.id),
          data: {'photo': receipt.photo, 'total': receipt.total},
        ),
        _van,
      );

  static List<int>? _questions(dynamic data) {
    if (data is! Map || data['questions'] is! List) return null;
    return [
      for (final row in data['questions'] as List)
        if (row is Map && row['number'] is num) (row['number'] as num).toInt(),
    ];
  }

  /// Job card numbers that never came in and that finance asks about.
  static Future<PapersAnswer<List<int>>> questions() => call(
      () => DioHelper.getData(url: EndPoints.papersQuestions), _questions);

  static Future<PapersAnswer<List<int>>> answerQuestion(
          int number, String answer) =>
      call(
        () => DioHelper.postData(
          url: EndPoints.papersQuestion(number),
          data: {'answer': answer},
        ),
        _questions,
      );
}
