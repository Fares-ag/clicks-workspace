import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_bloc/flutter_bloc.dart';

import '../data/money_request.dart';
import '../data/money_requests_api.dart';
import 'money_request_events.dart';
import 'money_request_form.dart';

/// Reads again whenever finance changes one of this technician's requests.
mixin _FollowsFinance<S> on Cubit<S> {
  StreamSubscription<MoneyRequestUpdate>? _follow;

  void followFinance(void Function(MoneyRequestUpdate update) onUpdate) {
    _follow = MoneyRequestEvents.updates.listen((update) {
      if (!isClosed) onUpdate(update);
    });
  }

  @override
  Future<void> close() async {
    await _follow?.cancel();
    return super.close();
  }
}

// ── The list ─────────────────────────────────────────────────────────────

class MoneyListState {
  const MoneyListState({
    this.filter = MoneyFilter.all,
    this.requests = const [],
    this.summary = const MoneySummary(),
    this.loading = false,
    this.loadingMore = false,
    this.error,
    this.page = 0,
    this.hasMore = false,
  });

  final MoneyFilter filter;
  final List<MoneyRequest> requests;
  final MoneySummary summary;

  /// The first page is loading (nothing to show yet).
  final bool loading;
  final bool loadingMore;
  final String? error;
  final int page;
  final bool hasMore;

  MoneyListState copyWith({
    MoneyFilter? filter,
    List<MoneyRequest>? requests,
    MoneySummary? summary,
    bool? loading,
    bool? loadingMore,
    String? error,
    bool clearError = false,
    int? page,
    bool? hasMore,
  }) =>
      MoneyListState(
        filter: filter ?? this.filter,
        requests: requests ?? this.requests,
        summary: summary ?? this.summary,
        loading: loading ?? this.loading,
        loadingMore: loadingMore ?? this.loadingMore,
        error: clearError ? null : (error ?? this.error),
        page: page ?? this.page,
        hasMore: hasMore ?? this.hasMore,
      );
}

class MoneyListCubit extends Cubit<MoneyListState>
    with _FollowsFinance<MoneyListState> {
  MoneyListCubit({this.pageSize = 20}) : super(const MoneyListState()) {
    followFinance((_) => refresh());
  }

  final int pageSize;

  /// Each load takes a number; an answer to an older load is dropped, so a
  /// slow first page cannot overwrite the filter chosen after it.
  int _load = 0;

  Future<void> load({MoneyFilter? filter}) async {
    final chosen = filter ?? state.filter;
    final ticket = ++_load;
    final sameFilter = chosen == state.filter;
    emit(state.copyWith(
      filter: chosen,
      // Keep what is on screen while it reloads; a new filter starts empty.
      requests: sameFilter ? null : const [],
      loading: !sameFilter || state.requests.isEmpty,
      loadingMore: false,
      clearError: true,
    ));
    final result = await MoneyRequestsApi.list(
        filter: chosen, page: 1, limit: pageSize);
    if (isClosed || ticket != _load) return;
    final page = result.value;
    if (page == null) {
      emit(state.copyWith(loading: false, error: result.error));
      return;
    }
    emit(state.copyWith(
      requests: page.requests,
      summary: page.summary,
      loading: false,
      page: 1,
      hasMore: page.hasMore,
      clearError: true,
    ));
  }

  Future<void> refresh() => load();

  Future<void> setFilter(MoneyFilter filter) {
    if (filter == state.filter && state.requests.isNotEmpty) {
      return Future.value();
    }
    return load(filter: filter);
  }

  Future<void> loadMore() async {
    if (!state.hasMore || state.loadingMore || state.loading) return;
    final ticket = _load;
    final next = state.page + 1;
    emit(state.copyWith(loadingMore: true));
    final result = await MoneyRequestsApi.list(
        filter: state.filter, page: next, limit: pageSize);
    if (isClosed || ticket != _load) return;
    final page = result.value;
    if (page == null) {
      emit(state.copyWith(loadingMore: false, error: result.error));
      return;
    }
    final seen = {for (final r in state.requests) r.id};
    emit(state.copyWith(
      requests: [
        ...state.requests,
        for (final r in page.requests)
          if (!seen.contains(r.id)) r,
      ],
      summary: page.summary,
      loadingMore: false,
      page: next,
      hasMore: page.hasMore,
    ));
  }
}

// ── One request ──────────────────────────────────────────────────────────

class MoneyDetailState {
  const MoneyDetailState({
    this.request,
    this.loading = false,
    this.error,
    this.cancelling = false,
    this.actionError,
    this.photo,
    this.photoLoading = false,
    this.photoError,
  });

  final MoneyRequest? request;
  final bool loading;
  final String? error;
  final bool cancelling;

  /// Why the last cancel failed, shown once.
  final String? actionError;

  /// The photo as the server keeps it (data URL or web address).
  final String? photo;
  final bool photoLoading;
  final String? photoError;

  MoneyDetailState copyWith({
    MoneyRequest? request,
    bool? loading,
    String? error,
    bool clearError = false,
    bool? cancelling,
    String? actionError,
    bool clearActionError = false,
    String? photo,
    bool? photoLoading,
    String? photoError,
  }) =>
      MoneyDetailState(
        request: request ?? this.request,
        loading: loading ?? this.loading,
        error: clearError ? null : (error ?? this.error),
        cancelling: cancelling ?? this.cancelling,
        actionError:
            clearActionError ? null : (actionError ?? this.actionError),
        photo: photo ?? this.photo,
        photoLoading: photoLoading ?? this.photoLoading,
        photoError: photoError ?? this.photoError,
      );
}

class MoneyDetailCubit extends Cubit<MoneyDetailState>
    with _FollowsFinance<MoneyDetailState> {
  MoneyDetailCubit(this.requestId, {MoneyRequest? initial})
      : super(MoneyDetailState(request: initial)) {
    followFinance((update) {
      if (update.requestId == requestId) load();
    });
  }

  final String requestId;

  Future<void> load() async {
    emit(state.copyWith(loading: state.request == null, clearError: true));
    final result = await MoneyRequestsApi.get(requestId);
    if (isClosed) return;
    final request = result.value;
    if (request == null) {
      emit(state.copyWith(loading: false, error: result.error));
      return;
    }
    emit(state.copyWith(request: request, loading: false, clearError: true));
  }

  /// True when it was cancelled. A request finance answered meanwhile is
  /// read again, so the screen shows the answer.
  Future<bool> cancel() async {
    if (state.cancelling) return false;
    emit(state.copyWith(cancelling: true, clearActionError: true));
    final result = await MoneyRequestsApi.cancel(requestId);
    if (isClosed) return false;
    final request = result.value;
    if (request == null) {
      emit(state.copyWith(cancelling: false, actionError: result.error));
      if (result.code == 'NOT_WAITING') await load();
      return false;
    }
    emit(state.copyWith(request: request, cancelling: false));
    return true;
  }

  Future<void> loadPhoto() async {
    if (state.photoLoading || state.photo != null) return;
    emit(state.copyWith(photoLoading: true));
    final result = await MoneyRequestsApi.photo(requestId);
    if (isClosed) return;
    emit(state.copyWith(
      photoLoading: false,
      photo: result.value,
      photoError: result.error,
    ));
  }

  void clearActionError() => emit(state.copyWith(clearActionError: true));
}

// ── The Earnings card ────────────────────────────────────────────────────

class MoneySummaryState {
  const MoneySummaryState({
    this.summary = const MoneySummary(),
    this.loaded = false,
    this.failed = false,
  });

  final MoneySummary summary;
  final bool loaded;
  final bool failed;
}

class MoneySummaryCubit extends Cubit<MoneySummaryState>
    with _FollowsFinance<MoneySummaryState> {
  MoneySummaryCubit() : super(const MoneySummaryState()) {
    followFinance((_) => load());
  }

  int _load = 0;

  Future<void> load() async {
    final ticket = ++_load;
    // One row is enough: the counts come with every page.
    final result = await MoneyRequestsApi.list(limit: 1);
    if (isClosed || ticket != _load) return;
    final page = result.value;
    if (page == null) {
      emit(MoneySummaryState(
          summary: state.summary, loaded: state.loaded, failed: true));
      return;
    }
    emit(MoneySummaryState(summary: page.summary, loaded: true));
  }
}

// ── The form ─────────────────────────────────────────────────────────────

class MoneyFormState {
  const MoneyFormState({
    this.purpose,
    this.vendor,
    this.vendors,
    this.vendorsLoading = false,
    this.vendorsError,
    this.photo,
    this.photoName = 'photo.jpg',
    this.problems = const {},
    this.sending = false,
    this.error,
    this.created,
  });

  final MoneyPurpose? purpose;

  /// The vendor the technician picked; null until they pick one.
  final MoneyVendor? vendor;

  /// Finance's vendors; null until the list has loaded once.
  final List<MoneyVendor>? vendors;
  final bool vendorsLoading;

  /// Why the list did not load (shown in the list, with Retry).
  final String? vendorsError;
  final Uint8List? photo;
  final String photoName;

  /// Field problems by field name ("purpose", "job", "amount", "vendor",
  /// "note").
  final Map<String, String> problems;
  final bool sending;

  /// Why sending failed (shown above the button).
  final String? error;

  /// The request the server made: the form is done.
  final MoneyRequest? created;

  MoneyFormState copyWith({
    MoneyPurpose? purpose,
    MoneyVendor? vendor,
    bool clearVendor = false,
    List<MoneyVendor>? vendors,
    bool? vendorsLoading,
    String? vendorsError,
    bool clearVendorsError = false,
    Uint8List? photo,
    bool clearPhoto = false,
    String? photoName,
    Map<String, String>? problems,
    bool? sending,
    String? error,
    bool clearError = false,
    MoneyRequest? created,
  }) =>
      MoneyFormState(
        purpose: purpose ?? this.purpose,
        vendor: clearVendor ? null : (vendor ?? this.vendor),
        vendors: vendors ?? this.vendors,
        vendorsLoading: vendorsLoading ?? this.vendorsLoading,
        vendorsError:
            clearVendorsError ? null : (vendorsError ?? this.vendorsError),
        photo: clearPhoto ? null : (photo ?? this.photo),
        photoName: photoName ?? this.photoName,
        problems: problems ?? this.problems,
        sending: sending ?? this.sending,
        error: clearError ? null : (error ?? this.error),
        created: created ?? this.created,
      );
}

class MoneyFormCubit extends Cubit<MoneyFormState> {
  MoneyFormCubit({this.jobId, this.jobReference = '', MoneyPurpose? purpose})
      : super(MoneyFormState(
          purpose:
              purpose ?? (jobId == null ? null : MoneyPurpose.jobPart),
        )) {
    loadVendors();
  }

  /// The server id of the job the form was opened from; null from Earnings.
  final String? jobId;

  /// That job's ID as the app shows it ("SAN-4821"): the Job ID box starts
  /// with it, and the technician may change or clear it.
  final String jobReference;

  void choose(MoneyPurpose purpose) {
    final problems = Map<String, String>.of(state.problems)..remove('purpose');
    emit(state.copyWith(purpose: purpose, problems: problems, clearError: true));
  }

  /// Reads finance's vendors: when the form opens, and again from Retry.
  Future<void> loadVendors() async {
    if (state.vendorsLoading) return;
    emit(state.copyWith(vendorsLoading: true, clearVendorsError: true));
    final result = await MoneyRequestsApi.vendors();
    if (isClosed) return;
    final vendors = result.value;
    if (vendors == null) {
      emit(state.copyWith(vendorsLoading: false, vendorsError: result.error));
      return;
    }
    // A vendor finance removed meanwhile can no longer be picked.
    final picked = state.vendor;
    final gone = picked != null && !vendors.any((v) => v.id == picked.id);
    emit(state.copyWith(
      vendorsLoading: false,
      vendors: vendors,
      clearVendor: gone,
    ));
  }

  void chooseVendor(MoneyVendor vendor) {
    final problems = Map<String, String>.of(state.problems)..remove('vendor');
    emit(state.copyWith(vendor: vendor, problems: problems, clearError: true));
  }

  /// Keeps a picked photo, or says why it cannot be sent.
  String? setPhoto(Uint8List bytes, {String name = 'photo.jpg'}) {
    final problem = MoneyRequestForm.photoProblem(bytes.length);
    if (problem != null) return problem;
    emit(state.copyWith(photo: bytes, photoName: name, clearError: true));
    return null;
  }

  void removePhoto() => emit(state.copyWith(clearPhoto: true));

  /// Clears one field's problem as the technician corrects it.
  void edited(String field) {
    if (!state.problems.containsKey(field) && state.error == null) return;
    final problems = Map<String, String>.of(state.problems)..remove(field);
    emit(state.copyWith(problems: problems, clearError: true));
  }

  Future<bool> submit({
    required String amount,
    required String note,
    String job = '',
  }) async {
    if (state.sending || state.created != null) return false;
    final problems = MoneyRequestForm.problems(
      purpose: state.purpose,
      amount: amount,
      note: note,
      vendor: state.vendor,
      job: job,
    );
    if (problems.isNotEmpty) {
      emit(state.copyWith(problems: problems, clearError: true));
      return false;
    }
    emit(state.copyWith(sending: true, problems: const {}, clearError: true));
    final purpose = state.purpose!;
    // The typed job ID goes as written; the job's server id goes with it
    // only while the box still holds the job the form was opened from.
    // A battery refill names its job as parts do; an empty box sends none.
    final typed = MoneyRequestForm.jobText(job);
    final sameJob = jobId != null &&
        typed.isNotEmpty &&
        typed == MoneyRequestForm.jobText(jobReference);
    final result = await MoneyRequestsApi.create(MoneyRequestDraft(
      purpose: purpose,
      amount: MoneyRequestForm.parseAmount(amount)!,
      note: note,
      vendorId: state.vendor!.id,
      job: typed,
      jobId: sameJob ? jobId : null,
      photo: state.photo,
      photoName: state.photoName,
    ));
    if (isClosed) return false;
    final created = result.value;
    if (created == null) {
      // A code about one field is shown at that field.
      final field = switch (result.code) {
        'INVALID_AMOUNT' => 'amount',
        'NOTE_REQUIRED' => 'note',
        'INVALID_PURPOSE' => 'purpose',
        'JOB_NOT_FOUND' || 'JOB_REQUIRED' => 'job',
        'VENDOR_NOT_FOUND' || 'VENDOR_REQUIRED' => 'vendor',
        _ => null,
      };
      if (field != null) {
        // Finance removed the vendor since the list was read: it is
        // un-picked and the list read again.
        final stale = result.code == 'VENDOR_NOT_FOUND';
        emit(state.copyWith(
          sending: false,
          problems: {field: result.error!},
          clearVendor: stale,
        ));
        if (stale) loadVendors();
      } else {
        emit(state.copyWith(sending: false, error: result.error));
      }
      return false;
    }
    emit(state.copyWith(sending: false, created: created));
    return true;
  }
}
