import 'dart:typed_data';

import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/action_errors.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:dio/dio.dart';

import 'money_request.dart';

/// The answer to one call: a value, or a message the technician can read
/// (and the server's code, for tests and for the screens that react to one).
class MoneyResult<T> {
  const MoneyResult.ok(T this.value)
      : error = null,
        code = null;

  const MoneyResult.failed(String this.error, {this.code}) : value = null;

  final T? value;
  final String? error;
  final String? code;

  bool get ok => error == null;
}

/// What the form sends.
class MoneyRequestDraft {
  const MoneyRequestDraft({
    required this.purpose,
    required this.amount,
    required this.note,
    this.vendorId = '',
    this.job = '',
    this.jobId,
    this.photo,
    this.photoName = 'photo.jpg',
  });

  final MoneyPurpose purpose;
  final num amount;
  final String note;

  /// The picked vendor's server id.
  final String vendorId;

  /// The job ID as the technician typed it ("SAN-4821", "#c60013"), or ''.
  final String job;

  /// The job's server id, only when the form was opened from that job and
  /// its ID was left as it was.
  final String? jobId;
  final Uint8List? photo;
  final String photoName;
}

/// The money request calls of the technician API.
class MoneyRequestsApi {
  MoneyRequestsApi._();

  /// The server's error codes, in the technician's words.
  static String? messageForCode(String code) => switch (code) {
        'INVALID_PURPOSE' => t('Choose what the money is for.'),
        'INVALID_AMOUNT' => t('Enter an amount above zero, up to 100,000.'),
        'NOTE_REQUIRED' =>
          t('Write a short note: what you are buying and why.'),
        'JOB_NOT_FOUND' => t(
            'That Job ID is not one of your jobs. Check the number, or open the job and ask from there.'),
        'JOB_REQUIRED' => t('Enter the Job ID.'),
        'VENDOR_REQUIRED' => t('Choose the vendor.'),
        'VENDOR_NOT_FOUND' => t(
            'This vendor is no longer on the list. Choose the vendor again.'),
        'TOO_MANY_WAITING' => t(
            'You already have 5 requests waiting. Wait for finance to answer them first.'),
        // The second is the upload filter's own word for the same thing.
        'PHOTO_TOO_LARGE' || 'FILE_TOO_LARGE' => t(
            'The photo is too large. Take it again, or send the request without it.'),
        'UNSUPPORTED_FILE_TYPE' =>
          t('This file type is not supported. Choose a JPG or PNG photo.'),
        'NOT_FOUND' => t('This request was not found.'),
        'NO_PHOTO' => t('This request has no photo.'),
        'NOT_WAITING' =>
          t('Finance has already answered this request, so it cannot be cancelled.'),
        _ => null,
      };

  static MoneyResult<T> _failure<T>(Response<dynamic> res, String fallback) {
    final data = res.data;
    final code = data is Map ? (data['code']?.toString() ?? '') : '';
    final known = code.isEmpty ? null : messageForCode(code);
    if (known != null) return MoneyResult.failed(known, code: code);
    final status = res.statusCode ?? 0;
    // A server answer with words of its own, or the general message for
    // its status (a 5xx says "try again", not the server's insides).
    final message = status >= 500 ? fallback : ActionErrors.fromResponse(res);
    return MoneyResult.failed(
      message.trim().isEmpty ? fallback : message,
      code: code.isEmpty ? null : code,
    );
  }

  static MoneyResult<T> _offline<T>(Object error, String fallback) {
    if (error is DioException && error.response != null) {
      return _failure(error.response!, fallback);
    }
    return MoneyResult.failed(fallback);
  }

  static bool _good(Response<dynamic> res) =>
      res.statusCode == 200 || res.statusCode == 201;

  static MoneyResult<MoneyRequest> _request(
      Response<dynamic> res, String fallback) {
    final data = res.data;
    final request =
        MoneyRequest.tryParse(data is Map ? data['request'] : null);
    if (request == null) return MoneyResult.failed(fallback);
    return MoneyResult.ok(request);
  }

  static Future<MoneyResult<MoneyRequestPage>> list({
    MoneyFilter filter = MoneyFilter.all,
    int page = 1,
    int limit = 20,
  }) async {
    final fallback =
        t('Could not load your money requests. Check your connection and try again.');
    try {
      final res = await DioHelper.getData(
        url: EndPoints.moneyRequests,
        query: {'status': filter.wire, 'page': page, 'limit': limit},
      );
      if (!_good(res)) return _failure(res, fallback);
      return MoneyResult.ok(
          MoneyRequestPage.parse(res.data, page: page, limit: limit));
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  /// Finance's vendors, for the form's list.
  static Future<MoneyResult<List<MoneyVendor>>> vendors() async {
    final fallback =
        t('Could not load the vendors. Check your connection and try again.');
    try {
      final res = await DioHelper.getData(url: EndPoints.moneyRequestVendors);
      if (!_good(res)) return _failure(res, fallback);
      return MoneyResult.ok(MoneyVendor.parseList(res.data));
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<MoneyResult<MoneyRequest>> create(
      MoneyRequestDraft draft) async {
    final fallback = t(
        'Could not send your request. Check your connection and try again.');
    final fields = <String, dynamic>{
      'purpose': draft.purpose.wire,
      'amount': draft.amount.toString(),
      'note': draft.note.trim(),
      if (draft.vendorId.trim().isNotEmpty) 'vendor_id': draft.vendorId.trim(),
      if (draft.job.trim().isNotEmpty) 'job': draft.job.trim(),
      if (draft.jobId != null && draft.jobId!.isNotEmpty) 'job_id': draft.jobId,
    };
    try {
      final photo = draft.photo;
      final res = await DioHelper.postData(
        url: EndPoints.moneyRequests,
        data: photo == null
            ? fields
            : FormData.fromMap({
                ...fields,
                'photo': MultipartFile.fromBytes(
                  photo,
                  filename: draft.photoName,
                  contentType: DioMediaType('image', 'jpeg'),
                ),
              }),
      );
      if (!_good(res)) return _failure(res, fallback);
      return _request(res, fallback);
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<MoneyResult<MoneyRequest>> get(String id) async {
    final fallback = t(
        'Could not load this request. Check your connection and try again.');
    try {
      final res = await DioHelper.getData(url: EndPoints.moneyRequest(id));
      if (!_good(res)) return _failure(res, fallback);
      return _request(res, fallback);
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  /// The photo as the server keeps it: a data URL or a web address.
  static Future<MoneyResult<String>> photo(String id) async {
    final fallback = t('Could not load the photo.');
    try {
      final res =
          await DioHelper.getData(url: EndPoints.moneyRequestPhoto(id));
      if (!_good(res)) return _failure(res, fallback);
      final data = res.data;
      final photo = data is Map ? data['photo']?.toString() ?? '' : '';
      if (photo.isEmpty) return MoneyResult.failed(fallback);
      return MoneyResult.ok(photo);
    } catch (e) {
      return _offline(e, fallback);
    }
  }

  static Future<MoneyResult<MoneyRequest>> cancel(String id) async {
    final fallback = t(
        'Could not cancel this request. Check your connection and try again.');
    try {
      final res = await DioHelper.postData(
        url: EndPoints.cancelMoneyRequest(id),
        data: const <String, dynamic>{},
      );
      if (!_good(res)) return _failure(res, fallback);
      return _request(res, fallback);
    } catch (e) {
      return _offline(e, fallback);
    }
  }
}
