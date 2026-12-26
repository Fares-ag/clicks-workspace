import 'dart:async';
import 'dart:io';
import 'dart:math';

import 'package:clicks_technician/core/helper/cache_helper.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:flutter/foundation.dart';

import '../data/paper_models.dart';
import '../data/papers_api.dart';
import '../data/papers_store.dart';

/// One job's papers on the phone, from the first photo until the server has
/// everything.
class PapersDraft {
  PapersDraft({
    required this.job,
    required this.papers,
    this.correctedJobId = '',
    this.submit = false,
    this.dirty = false,
    this.fawranSkipped = false,
    this.problem = '',
  });

  PaperJob job;
  PapersState papers;

  /// "Right card, I typed it wrong": the number on the card.
  String correctedJobId;

  /// The technician tapped Submit.
  bool submit;

  /// Not on the server yet, or not all of it.
  bool dirty;
  bool fawranSkipped;

  /// Why the server did not take it, in the technician's words.
  String problem;

  /// Counts the changes: a save that comes back late does not clear newer
  /// ones.
  int rev = 0;

  /// Submitted by the technician, only not sent yet.
  bool get waiting => dirty && submit;

  static PapersDraft? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final entry = PapersEntry.tryParse(raw);
    if (entry == null) return null;
    return PapersDraft(
      job: entry.job,
      papers: entry.papers,
      correctedJobId: (raw['corrected'] ?? '').toString(),
      submit: raw['submit'] == true,
      dirty: true,
      fawranSkipped: raw['fawran_skipped'] == true,
      problem: (raw['problem'] ?? '').toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'job': job.toJson(),
        'papers': papers.toJson(),
        'corrected': correctedJobId,
        'submit': submit,
        'fawran_skipped': fawranSkipped,
        'problem': problem,
      };
}

class _LocalPhoto {
  _LocalPhoto({required this.kind, required this.jobId, this.sent = false});

  final String kind;
  final String jobId;
  bool sent;

  Map<String, dynamic> toJson() => {'kind': kind, 'job': jobId, 'sent': sent};
}

/// What happened after Submit was tapped.
class SubmitOutcome {
  const SubmitOutcome({this.sent = false, this.next, this.left = 0, this.problem = ''});

  /// The server has it. False with no [problem]: it is on the phone and goes
  /// by itself when there is internet.
  final bool sent;
  final NextJob? next;

  /// Jobs still to submit after this one.
  final int left;
  final String problem;
}

enum OpenResult { ready, notNeeded, failed }

/// Everything about job papers that outlives a screen: whether the feature
/// is on, the counts on Home, and the photos and answers that still have to
/// reach the server.
///
/// Every change is written to the phone first and sent after, so a
/// technician in a basement car park works as usual. Nothing is asked of
/// them later: it is sent again when the app opens, comes back to the front,
/// or the connection returns.
class PapersCenter extends ChangeNotifier {
  PapersCenter._();

  static final PapersCenter instance = PapersCenter._();

  PapersStore? _store;
  PapersSummary _summary = const PapersSummary();
  final Map<String, PapersDraft> _drafts = {};
  final Map<String, _LocalPhoto> _photos = {};
  final List<VanReceipt> _van = [];
  final Map<String, SavedPapers> _saved = {};
  final Map<String, Uint8List> _seen = {};
  List<PapersEntry> _lastToSubmit = const [];
  Timer? _retry;
  int _failures = 0;
  bool _started = false;
  Future<void>? _sending;

  /// One for every sign-in: an answer that comes after signing out belongs
  /// to nobody here any more.
  int _session = 0;
  bool _is(int session) => _started && session == _session;

  static const _submitWait = Duration(seconds: 15);
  static const _retryAfter = [30, 60, 120, 300];

  bool get enabled => _summary.enabled;
  bool get salaryAdvance => _summary.salaryAdvance;

  /// The counts, with what is waiting on the phone taken off.
  PapersSummary get summary {
    var toSubmit = _summary.toSubmit;
    var sentBack = _summary.sentBack;
    for (final d in _drafts.values.where((d) => d.waiting)) {
      if (d.papers.status == 'sent_back') {
        sentBack--;
      } else if (d.papers.status == 'none' || d.papers.status == 'open') {
        toSubmit--;
      }
    }
    sentBack -= _van.where((v) => v.id.isNotEmpty).length;
    return PapersSummary(
      enabled: _summary.enabled,
      salaryAdvance: _summary.salaryAdvance,
      toSubmit: max(0, toSubmit),
      sentBack: max(0, sentBack),
      originals: _summary.originals,
      oldest: _summary.oldest,
      questions: _summary.questions,
    );
  }

  PapersDraft? draft(String jobId) => _drafts[jobId];

  /// Submitted jobs that are not sent yet, newest first.
  List<PapersEntry> get waitingEntries => [
        for (final d in _drafts.values)
          if (d.waiting) PapersEntry(d.job, d.papers),
      ];

  List<VanReceipt> get waitingVanReceipts => List.unmodifiable(_van);

  bool get hasWaiting =>
      _drafts.values.any((d) => d.dirty) || _van.isNotEmpty;

  // -------------------------------------------------------- start and stop --

  /// The signed-in app is on screen.
  Future<void> start() async {
    if (_started) return;
    _started = true;
    final session = _session;
    final id = (CacheHelper.get('technician_id') ?? '').toString();
    final store = await PapersStore.forTechnician(id);
    // Signed out, or another technician signed in, meanwhile.
    if (!_is(session) || id != (CacheHelper.get('technician_id') ?? '').toString()) {
      return;
    }
    _store = store;
    _restore();
    notifyListeners();
    await refresh();
  }

  /// Signed out: nothing of this technician stays in memory. What is waiting
  /// stays on the phone for their next sign-in.
  void stop() {
    _retry?.cancel();
    _retry = null;
    _started = false;
    _session++;
    _sending = null;
    _store = null;
    _summary = const PapersSummary();
    _drafts.clear();
    _photos.clear();
    _van.clear();
    _saved.clear();
    _seen.clear();
    _lastToSubmit = const [];
    _failures = 0;
  }

  void _restore() {
    final state = _store?.read() ?? const {};
    _summary = PapersSummary.parse(state['summary']);
    final photos = state['photos'];
    if (photos is Map) {
      photos.forEach((id, raw) {
        if (raw is! Map) return;
        _photos['$id'] = _LocalPhoto(
          kind: (raw['kind'] ?? '').toString(),
          jobId: (raw['job'] ?? '').toString(),
          sent: raw['sent'] == true,
        );
      });
    }
    for (final raw in state['jobs'] is List ? state['jobs'] as List : const []) {
      final draft = PapersDraft.tryParse(raw);
      if (draft != null) _drafts[draft.job.id] = draft;
    }
    for (final raw in state['van'] is List ? state['van'] as List : const []) {
      if (raw is Map) {
        _van.add(VanReceipt.parse(raw.map((k, v) => MapEntry('$k', v))));
      }
    }
    _lastToSubmit = [
      for (final raw
          in state['to_submit'] is List ? state['to_submit'] as List : const [])
        if (PapersEntry.tryParse(raw) case final entry?) entry,
    ];
    // Photos the server has, or that belong to nothing any more.
    final needed = _neededPhotos();
    for (final id in _store?.photoIds() ?? const <String>[]) {
      if (!needed.contains(id)) {
        _store?.deletePhoto(id);
        _photos.remove(id);
      }
    }
    _photos.removeWhere((id, _) => !needed.contains(id));
  }

  Set<String> _neededPhotos() => {
        for (final d in _drafts.values)
          if (d.dirty) ...d.papers.photoIds,
        for (final v in _van) v.photo,
      };

  void _keep() {
    final needed = _neededPhotos();
    try {
      _store?.write({
        'summary': _summary.toJson(),
        'jobs': [
          for (final d in _drafts.values)
            if (d.dirty) d.toJson(),
        ],
        'photos': {
          for (final e in _photos.entries)
            if (needed.contains(e.key)) e.key: e.value.toJson(),
        },
        'van': [for (final v in _van) v.toJson()],
        'to_submit': [for (final e in _lastToSubmit) e.toJson()],
      });
    } catch (_) {
      // A full phone: what is in memory is still sent.
    }
  }

  // ------------------------------------------------------------- reading --

  /// Reads the counts, then sends what is waiting.
  Future<void> refresh() async {
    if (!_started) return;
    final session = _session;
    final answer = await PapersApi.summary();
    if (!_is(session)) return;
    if (answer.ok) {
      _summary = answer.value!;
      _keep();
      notifyListeners();
    } else if (!answer.offline && answer.code != '401') {
      // A server without this feature.
      _summary = const PapersSummary();
      notifyListeners();
    }
    if (hasWaiting) unawaited(flush());
  }

  /// One page of a list, with what is waiting on the phone put in its place.
  Future<PapersAnswer<PapersPage>> tab(PapersTab tab, {int page = 1}) async {
    final answer = await PapersApi.jobs(tab, page: page);
    if (answer.ok && tab == PapersTab.toSubmit && page == 1) {
      _lastToSubmit = answer.value!.entries;
      _keep();
    }
    if (answer.offline && tab == PapersTab.toSubmit && page == 1) {
      // No internet: the list as it was last seen, so work can go on.
      final last = _shown(_lastToSubmit, tab);
      if (last.isNotEmpty) {
        return PapersAnswer.ok(PapersPage(entries: last, total: last.length));
      }
    }
    if (!answer.ok) return answer;
    final value = answer.value!;
    return PapersAnswer.ok(PapersPage(
      entries: _shown(value.entries, tab),
      total: value.total,
      page: value.page,
    ));
  }

  List<PapersEntry> _shown(List<PapersEntry> entries, PapersTab tab) => [
        for (final e in entries)
          if (!(_drafts[e.job.id]?.waiting ?? false))
            if (_drafts[e.job.id] case final d? when d.dirty)
              // Started on this phone: "Finish", before the server knows.
              PapersEntry(d.job, d.papers)
            else
              e,
      ];

  /// Gets a job ready to work on: what the phone has wins over the server
  /// until it is sent.
  Future<(OpenResult, String)> open(String jobId) async {
    final mine = _drafts[jobId];
    final answer = await PapersApi.job(jobId);
    if (answer.ok) {
      final got = answer.value!;
      if (!got.enabled || !got.needed) {
        _drop(jobId);
        return (OpenResult.notNeeded, t('This job does not need papers.'));
      }
      if (!got.entry.papers.canChange) _drop(jobId);
      final keep = _drafts[jobId];
      if (keep == null || !keep.dirty) {
        _drafts[jobId] = PapersDraft(
          job: got.entry.job,
          papers: got.entry.papers,
          fawranSkipped: mine?.fawranSkipped ?? false,
        );
      }
      return (OpenResult.ready, '');
    }
    if (_drafts.containsKey(jobId)) return (OpenResult.ready, '');
    if (answer.offline) {
      for (final e in _lastToSubmit) {
        if (e.job.id == jobId) {
          _drafts[jobId] = PapersDraft(job: e.job, papers: e.papers);
          return (OpenResult.ready, '');
        }
      }
    }
    return (OpenResult.failed, answer.message);
  }

  /// Does the job just completed need papers? Null when it is not known.
  Future<PapersOfJob?> afterCompletion(String jobId) async {
    if (!enabled || jobId.isEmpty) return null;
    try {
      final answer =
          await PapersApi.job(jobId).timeout(const Duration(seconds: 6));
      final got = answer.value;
      return got != null && got.enabled ? got : null;
    } catch (_) {
      return null;
    }
  }

  /// A photo on this phone, or null when only the server has it.
  File? localPhoto(String clientId) {
    final file = _store?.photo(clientId);
    return file != null && clientId.isNotEmpty && file.existsSync()
        ? file
        : null;
  }

  Future<Uint8List?> photoBytes(String clientId) async {
    final local = localPhoto(clientId);
    if (local != null) return local.readAsBytes();
    final seen = _seen[clientId];
    if (seen != null) return seen;
    final answer = await PapersApi.photo(clientId);
    final bytes = answer.value;
    if (bytes != null) {
      if (_seen.length > 12) _seen.remove(_seen.keys.first);
      _seen[clientId] = bytes;
    }
    return bytes;
  }

  // ------------------------------------------------------------- changing --

  static final _random = Random.secure();

  /// An id the phone gives a photo or a receipt. The server keeps one copy
  /// however often it is sent.
  static String newId() {
    const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
    final tail =
        List.generate(14, (_) => letters[_random.nextInt(letters.length)]);
    return '${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}-${tail.join()}';
  }

  /// Keeps a photo on the phone and starts sending it. Returns its id.
  Future<String> addPhoto(
    Uint8List bytes, {
    required String kind,
    String jobId = '',
  }) async {
    final id = newId();
    await _store?.putPhoto(id, bytes);
    if (_store == null) _seen[id] = bytes;
    _photos[id] = _LocalPhoto(kind: kind, jobId: jobId);
    return id;
  }

  void update(
    String jobId,
    PapersState papers, {
    String? correctedJobId,
    bool? fawranSkipped,
  }) {
    final draft = _drafts[jobId];
    if (draft == null) return;
    draft
      ..papers = papers
      ..dirty = true
      ..problem = ''
      ..rev += 1;
    if (correctedJobId != null) {
      draft
        ..correctedJobId = correctedJobId
        ..job = draft.job.copyWith(reference: correctedJobId);
    }
    if (fawranSkipped != null) draft.fawranSkipped = fawranSkipped;
    _keep();
    notifyListeners();
    unawaited(flush());
  }

  /// Submit. Waits a little for the server; without internet the job is
  /// kept and goes by itself.
  Future<SubmitOutcome> submit(String jobId) async {
    final draft = _drafts[jobId];
    if (draft == null) return const SubmitOutcome();
    if (!draft.papers.readyToSubmit(draft.job)) {
      // A photo was refused after "Submit it?" came on screen.
      return SubmitOutcome(
        problem: draft.problem.isNotEmpty
            ? draft.problem
            : PapersApi.messageForCode('NOT_COMPLETE')!,
      );
    }
    draft
      ..submit = true
      ..dirty = true
      ..problem = ''
      ..rev += 1;
    _saved.remove(jobId);
    _keep();
    notifyListeners();
    await _flushAll().timeout(_submitWait, onTimeout: () {});
    final saved = _saved[jobId];
    if (saved != null) {
      return SubmitOutcome(sent: true, next: saved.next, left: saved.toSubmit);
    }
    if (draft.problem.isNotEmpty) return SubmitOutcome(problem: draft.problem);
    final others = [
      for (final e in _shown(_lastToSubmit, PapersTab.toSubmit))
        if (e.job.id != jobId) e.job,
    ];
    return SubmitOutcome(
      next: others.isEmpty
          ? null
          : NextJob(
              id: others.first.id,
              reference: others.first.reference,
              service: others.first.service,
            ),
      left: others.length,
    );
  }

  /// A new van receipt, or one that was sent back and photographed again.
  /// True when the server has it now.
  Future<bool> addVanReceipt(VanReceipt receipt) async {
    _van.add(receipt);
    _keep();
    notifyListeners();
    await _flushAll().timeout(_submitWait, onTimeout: () {});
    return !_van.contains(receipt);
  }

  void _drop(String jobId) {
    if (_drafts.remove(jobId) != null) {
      _keep();
      notifyListeners();
    }
  }

  // -------------------------------------------------------------- sending --

  /// Sends what is waiting. One run at a time.
  Future<void> flush() {
    if (!_started) return Future.value();
    _retry?.cancel();
    final now = _sending;
    if (now != null) return now;
    final session = _session;
    return _sending = _send(session).whenComplete(() {
      if (session == _session) _sending = null;
    });
  }

  /// A run that also covers a change made while another run was finishing.
  Future<void> _flushAll() async {
    await flush();
    if (hasWaiting && _failures == 0) await flush();
  }

  Future<void> _send(int session) async {
    final held = <String>{};
    var tries = 0;
    var offline = false;
    var changed = false;
    while (_is(session) && !offline && tries < 200) {
      tries++;
      final photo = _nextPhoto(held);
      if (photo != null) {
        offline = await _sendPhoto(photo, held);
        continue;
      }
      final draft = _drafts.values
          .where((d) => d.dirty && !held.contains(d.job.id))
          .firstOrNull;
      if (draft != null) {
        offline = await _sendDraft(draft, held);
        changed = changed || !offline;
        continue;
      }
      final van =
          _van.where((v) => !held.contains(v.clientId + v.photo)).firstOrNull;
      if (van == null) break;
      offline = await _sendVan(van, held);
      changed = changed || !offline;
    }
    if (!_is(session)) return;
    _keep();
    notifyListeners();
    if (hasWaiting) {
      _failures++;
      _retry?.cancel();
      _retry = Timer(
        Duration(seconds: _retryAfter[min(_failures, _retryAfter.length) - 1]),
        () => unawaited(flush()),
      );
    } else {
      _failures = 0;
      if (changed) unawaited(_readCounts());
    }
  }

  Future<void> _readCounts() async {
    final session = _session;
    final answer = await PapersApi.summary();
    if (!_is(session) || !answer.ok) return;
    _summary = answer.value!;
    _keep();
    notifyListeners();
  }

  String? _nextPhoto(Set<String> held) {
    for (final id in _neededPhotos()) {
      final photo = _photos[id];
      if (photo != null && !photo.sent && !held.contains(id)) return id;
    }
    return null;
  }

  Future<bool> _sendPhoto(String id, Set<String> held) async {
    final session = _session;
    final photo = _photos[id]!;
    final file = localPhoto(id);
    final bytes = file != null ? await file.readAsBytes() : _seen[id];
    if (!_is(session)) return true;
    if (bytes == null) {
      _photoFailed(id);
      return false;
    }
    final answer = await PapersApi.sendPhoto(
      clientId: id,
      kind: photo.kind,
      bytes: bytes,
      jobId: photo.jobId,
    );
    if (!_is(session)) return true;
    if (answer.ok) {
      photo.sent = true;
      _keep();
      return false;
    }
    if (answer.offline) return true;
    switch (answer.code) {
      case 'NOT_A_PHOTO' ||
            'PHOTO_TOO_LARGE' ||
            'FILE_TOO_LARGE' ||
            'UNSUPPORTED_FILE_TYPE' ||
            'PHOTO_NEEDED':
        _photoFailed(id);
      case 'NOT_FOUND':
        // The job is not this technician's any more.
        _drop(photo.jobId);
      default:
        held.add(id);
        _holdOwnerOf(id, held);
    }
    return false;
  }

  void _holdOwnerOf(String photoId, Set<String> held) {
    for (final d in _drafts.values) {
      if (d.papers.photoIds.contains(photoId)) held.add(d.job.id);
    }
    for (final v in _van) {
      if (v.photo == photoId) held.add(v.clientId + v.photo);
    }
  }

  /// The photo cannot be used: it is taken out, so the app asks for it again.
  void _photoFailed(String id) {
    final words = PapersApi.messageForCode('NOT_A_PHOTO')!;
    _photos.remove(id);
    _van.removeWhere((v) => v.photo == id);
    for (final d in _drafts.values) {
      if (!d.papers.photoIds.contains(id)) continue;
      d
        ..papers = d.papers.copyWith(
          papers: {
            for (final e in d.papers.papers.entries)
              if (e.value.photo != id) e.key: e.value,
          },
          receipts: [for (final r in d.papers.receipts) if (r.photo != id) r],
        )
        ..submit = false
        ..problem = words
        ..rev += 1;
    }
    _keep();
  }

  Future<bool> _sendDraft(PapersDraft draft, Set<String> held) async {
    final id = draft.job.id;
    final rev = draft.rev;
    final session = _session;
    final answer = await PapersApi.save(
      id,
      draft.papers,
      submit: draft.submit,
      correctedJobId: draft.correctedJobId,
    );
    if (answer.offline || !_is(session)) return true;
    if (answer.ok) {
      final saved = answer.value!;
      if (draft.rev == rev) {
        if (draft.submit) {
          _saved[id] = saved;
          _lastToSubmit = [
            for (final e in _lastToSubmit) if (e.job.id != id) e,
          ];
        }
        draft
          ..dirty = false
          ..submit = false
          ..correctedJobId = ''
          ..job = saved.entry.job
          ..papers = saved.entry.papers;
      }
      _keep();
      return false;
    }
    switch (answer.code) {
      case 'PHOTO_NOT_HERE':
        final names = answer.data['photos'];
        for (final name in names is List ? names : const []) {
          final photo = _photos['$name'];
          // Once more, and then it is asked for again.
          final again = held.add('again $name');
          if (photo != null && again && localPhoto('$name') != null) {
            photo.sent = false;
          } else {
            _photoFailed('$name');
          }
        }
      case 'CHECKED' || 'NOT_NEEDED' || 'NOT_FOUND':
        draft.problem = answer.message;
        _drop(id);
      case 'JOB_ID_TAKEN':
        // The card is asked for again: one of the two numbers is wrong.
        draft
          ..correctedJobId = ''
          ..papers = draft.papers.copyWith(papers: {
            for (final e in draft.papers.papers.entries)
              if (e.key != PaperKey.jobCard) e.key: e.value,
          })
          ..submit = false
          ..problem = answer.message
          ..rev += 1;
      case 'BUSY':
        held.add(id);
      case 'OFF' || '401' || '403':
        held.add(id);
        if (draft.submit) draft.problem = answer.code == 'OFF' ? answer.message : '';
      default:
        // Something in it is not right: open it again and look.
        draft
          ..submit = false
          ..dirty = false
          ..problem = answer.message
          ..rev += 1;
    }
    _keep();
    return false;
  }

  Future<bool> _sendVan(VanReceipt van, Set<String> held) async {
    final session = _session;
    final answer = van.id.isEmpty
        ? await PapersApi.sendVanReceipt(van)
        : await PapersApi.resendVanReceipt(van);
    if (answer.offline || !_is(session)) return true;
    if (answer.code == 'PHOTO_NOT_HERE' &&
        held.add('again ${van.photo}') &&
        localPhoto(van.photo) != null) {
      _photos[van.photo]?.sent = false;
      return false;
    }
    if (const {'OFF', '401', '403'}.contains(answer.code)) {
      held.add(van.clientId + van.photo);
      return false;
    }
    _van.remove(van);
    _keep();
    return false;
  }

  /// Tests and the screen-picture tool.
  @visibleForTesting
  void debugSet({PapersSummary? summary}) {
    if (summary != null) _summary = summary;
    notifyListeners();
  }
}
