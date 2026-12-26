import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_parts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/paper_models.dart';
import '../logic/paper_reader.dart';
import '../logic/papers_center.dart';
import 'paper_camera.dart';
import 'papers_parts.dart';
import 'receipt_flow.dart';

enum _Step {
  opening,
  failed,
  camera,
  whichNumber,
  lost,
  fawran,
  question,
  receipt,
  ready,
  change,
  sentBack,
  done,
}

/// One job's papers, one thing at a time: photo, photo, one tap, submit.
///
/// The job decides what comes next, never the technician: the first paper
/// that is not in, then the one question about what was bought, then
/// "Submit". Every photo and answer is kept as it is given, so leaving half
/// way loses nothing and the list says "Finish".
class SubmitJobScreen extends StatefulWidget {
  const SubmitJobScreen({super.key, required this.jobId, this.title = ''});

  final String jobId;

  /// Shown while the job is being read.
  final String title;

  static Route<void> route(String jobId, {String title = ''}) =>
      MaterialPageRoute<void>(
        settings: RouteSettings(name: routeName(jobId)),
        builder: (_) => SubmitJobScreen(jobId: jobId, title: title),
      );

  static String routeName(String jobId) => 'job-papers/$jobId';

  @override
  State<SubmitJobScreen> createState() => _SubmitJobScreenState();
}

class _SubmitJobScreenState extends State<SubmitJobScreen> {
  final _center = PapersCenter.instance;

  _Step _step = _Step.opening;
  String _failure = '';

  /// Already submitted: "Change something?" instead of the questions.
  bool _changing = false;

  /// The paper the camera, "I don't have it" or the number page is about.
  PaperKey _paper = PaperKey.jobCard;

  // A photo whose number is not the Job ID, until the technician answers.
  String _photoId = '';
  String _number = '';

  /// The receipt being photographed again, or null for a new one.
  PaperReceipt? _again;
  bool _typeOnly = false;
  bool _noReceipt = false;

  /// The answer to the question, kept with its first receipt.
  String _batteryFrom = '';
  String _bought = '';

  /// The last receipt, taken off once there is another answer.
  String _removing = '';

  /// Where the receipt pages go back to.
  _Step _receiptFrom = _Step.question;

  bool _submitting = false;
  SubmitOutcome _outcome = const SubmitOutcome();

  /// The job as last seen: signing out empties the center under this page.
  PapersDraft? _kept;
  PapersDraft? get _draft => _kept = _center.draft(widget.jobId) ?? _kept;
  PaperJob get _job => _draft!.job;
  PapersState get _papers => _draft!.papers;

  @override
  void initState() {
    super.initState();
    unawaited(_open());
  }

  Future<void> _open() async {
    final (result, message) = await _center.open(widget.jobId);
    if (!mounted) return;
    if (result != OpenResult.ready || _draft == null) {
      setState(() {
        _step = _Step.failed;
        _failure = message;
      });
      return;
    }
    if (!_papers.canChange) {
      setState(() {
        _step = _Step.failed;
        _failure = t('Finance has already checked this one.');
      });
      return;
    }
    if (_draft!.problem.isNotEmpty) {
      AppSnackBars.errorSnackBar(_draft!.problem);
    }
    _changing = _draft!.waiting || _papers.status == 'submitted';
    _goOn();
  }

  // ------------------------------------------------------- what comes next --

  /// The next thing to do for this job.
  void _goOn() {
    if (!mounted) return;
    _removing = '';
    setState(() {
      final papers = _papers;
      if (papers.papersSentBack.isNotEmpty ||
          papers.receiptsSentBack.isNotEmpty) {
        _step = _Step.sentBack;
        return;
      }
      if (_changing) {
        _step = _Step.change;
        return;
      }
      final next = papers.nextPaper(_job);
      if (next != null) {
        _paper = next;
        _step = _Step.camera;
        return;
      }
      if (_job.askFawranShot &&
          papers.papers[PaperKey.fawranShot] == null &&
          !_draft!.fawranSkipped) {
        _step = _Step.fawran;
        return;
      }
      if (!papers.questionAnswered || papers.receiptMissing) {
        _step = _Step.question;
        return;
      }
      _step = _Step.ready;
    });
  }

  void _leave() {
    unawaited(_center.flush());
    Navigator.of(context).maybePop();
  }

  void _back() {
    switch (_step) {
      case _Step.whichNumber || _Step.lost:
        setState(() => _step = _Step.camera);
      case _Step.camera when _changing || _papers.papersSentBack.isNotEmpty:
        _goOn();
      case _Step.camera when _paper == PaperKey.fawranShot:
        _goOn();
      case _Step.camera when _papers.nextPaper(_job) != _paper:
        // Opened from "All good. Submit it?" to take one again.
        _goOn();
      case _Step.question when _changing || _papers.questionAnswered:
        _papers.receiptMissing ? _leave() : _goOn();
      case _Step.receipt:
        setState(() => _step = _receiptFrom);
      default:
        _leave();
    }
  }

  // --------------------------------------------------------------- papers --

  void _take(PaperKey key) => setState(() {
        _paper = key;
        _step = _Step.camera;
      });

  Future<void> _photo(String path) async {
    final key = _paper;
    final file = File(path);
    final small = file.readAsBytes().then(shrinkPhoto);
    final reads = key == PaperKey.jobCard || key == PaperKey.invoice;
    final number = reads && _job.hasReference
        ? (await PaperReader.card(path, _job.reference)).number
        : '';
    final bytes = await small;
    if (!mounted) return;
    if (bytes == null) {
      AppSnackBars.errorSnackBar(
          t('The photo did not work. Please take it again.'));
      return;
    }
    await _keep(key, bytes, number);
  }

  Future<void> _keep(PaperKey key, Uint8List bytes, String number) async {
    final String id;
    try {
      id = await _center.addPhoto(bytes, kind: key.wire, jobId: widget.jobId);
    } catch (_) {
      AppSnackBars.errorSnackBar(
          t('The phone is full. Delete something, then try again.'));
      return;
    }
    if (!mounted) return;
    if (number.isNotEmpty && number != _job.reference) {
      setState(() {
        _photoId = id;
        _number = number;
        _step = _Step.whichNumber;
      });
      return;
    }
    _save(key, Paper(photo: id, readNumber: number));
  }

  void _save(PaperKey key, Paper paper, {String? correctedJobId}) {
    _center.update(
      widget.jobId,
      _papers.withPaper(key, paper),
      correctedJobId: correctedJobId,
    );
    _goOn();
  }

  // ------------------------------------------------------------- receipts --

  void _askReceipt({
    required _Step from,
    bool noReceipt = false,
    PaperReceipt? again,
    bool typeOnly = false,
    String batteryFrom = '',
    String bought = '',
  }) =>
      setState(() {
        _receiptFrom = from;
        _noReceipt = noReceipt;
        _again = again;
        _typeOnly = typeOnly;
        _batteryFrom = batteryFrom;
        _bought = bought;
        _step = _Step.receipt;
      });

  /// "From my van", "No, nothing": no receipt belongs to it.
  void _noneBought() {
    final battery = _job.question == PaperQuestion.battery;
    _center.update(
      widget.jobId,
      _papers.copyWith(
        batteryFrom: battery ? 'van' : '',
        bought: battery ? '' : 'no',
        receipts: const [],
      ),
    );
    _goOn();
  }

  void _receiptDone(ReceiptAnswer a) {
    final again = _again;
    var next = _papers;
    if (again != null) {
      next = next.withReceipt(again.copyWith(
        photo: a.photo,
        noReceipt: _noReceipt,
        total: a.total,
        read: a.read,
        shop: _typeOnly ? again.shop : a.paper.shop,
        receiptNo: _typeOnly ? again.receiptNo : a.paper.receiptNo,
        date: _typeOnly ? again.date : a.paper.date,
      ));
    } else {
      final battery = _job.question == PaperQuestion.battery;
      if (_removing.isNotEmpty) next = next.withoutReceipt(_removing);
      next = next
          .copyWith(
            batteryFrom: battery ? 'bought' : '',
            bought: battery ? '' : 'yes',
          )
          .withReceipt(PaperReceipt(
            clientId: PapersCenter.newId(),
            kind: a.kind ?? ReceiptKind.other,
            total: a.total,
            photo: a.photo,
            noReceipt: _noReceipt,
            read: a.read,
            paidWith: a.paidWith,
            shop: a.paper.shop,
            receiptNo: a.paper.receiptNo,
            date: a.paper.date,
          ));
    }
    _center.update(widget.jobId, next);
    _goOn();
  }

  /// What to do with a receipt that is already in.
  Future<void> _changeReceipt(PaperReceipt receipt) async {
    final from = _step;
    final choice = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: SanadColors.ground,
      shape: RoundedRectangleBorder(
        borderRadius:
            BorderRadius.vertical(top: Radius.circular(SanadRadius.sheet.r)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 16.h),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SanadSheetHandle(),
              SizedBox(height: 6.h),
              for (final (value, icon, label) in [
                ('photo', Icons.photo_camera_outlined, t('Take the photo again')),
                ('total', Icons.edit_outlined, t('Change the total')),
                ('remove', Icons.delete_outline_rounded, t('Remove this receipt')),
              ]) ...[
                PlainButton(label,
                    icon: icon,
                    height: 54,
                    onPressed: () => Navigator.pop(ctx, value)),
                SizedBox(height: 10.h),
              ],
            ],
          ),
        ),
      ),
    );
    if (!mounted || choice == null) return;
    switch (choice) {
      case 'photo':
        _askReceipt(from: from, again: receipt);
      case 'total':
        _askReceipt(
            from: from,
            again: receipt,
            typeOnly: true,
            noReceipt: receipt.noReceipt);
      case 'remove':
        final left = _papers.withoutReceipt(receipt.clientId);
        if (left.receipts.isEmpty) {
          // Nothing left: ask what happened instead. The receipt stays
          // until there is another answer.
          setState(() {
            _removing = receipt.clientId;
            _step = _Step.question;
          });
        } else {
          _center.update(widget.jobId, left);
          _goOn();
        }
    }
  }

  // --------------------------------------------------------------- submit --

  Future<void> _submit() async {
    if (_submitting) return;
    setState(() => _submitting = true);
    final outcome = await _center.submit(widget.jobId);
    if (!mounted) return;
    _submitting = false;
    if (outcome.problem.isNotEmpty) {
      AppSnackBars.errorSnackBar(outcome.problem);
      if (_center.draft(widget.jobId) == null) {
        // Checked by finance meanwhile, or not this technician's any more.
        _leave();
        return;
      }
      _goOn();
      return;
    }
    setState(() {
      _outcome = outcome;
      _step = _Step.done;
    });
  }

  // ---------------------------------------------------------------- pages --

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _step == _Step.opening ||
          _step == _Step.failed ||
          _step == _Step.ready ||
          _step == _Step.change ||
          _step == _Step.done,
      onPopInvokedWithResult: (didPop, _) {
        // The receipt pages have their own way back.
        if (!didPop && _step != _Step.receipt) _backOrLeave();
      },
      child: switch (_step) {
        _Step.opening => _openingPage(),
        _Step.failed => _failedPage(),
        _Step.camera => _cameraPage(),
        _Step.whichNumber => _whichNumberPage(),
        _Step.lost => _lostPage(),
        _Step.fawran => _fawranPage(),
        _Step.question => _questionPage(),
        _Step.receipt => ReceiptFlow(
            key: ValueKey('${_again?.clientId}$_typeOnly$_noReceipt'),
            jobId: widget.jobId,
            noReceipt: _noReceipt,
            typeOnly: _typeOnly,
            keep: _again,
            // Known when the job itself is the battery or the fuel; another
            // receipt can be for anything.
            kind: _batteryFrom.isNotEmpty
                ? ReceiptKind.battery
                : _bought.isNotEmpty && _job.question == PaperQuestion.fuel
                    ? ReceiptKind.fuel
                    : null,
            onLeave: () => setState(() => _step = _receiptFrom),
            onDone: _receiptDone,
          ),
        _Step.ready => _readyPage(),
        _Step.change => _changePage(),
        _Step.sentBack => _sentBackPage(),
        _Step.done => _donePage(),
      },
    );
  }

  /// PopScope stops the pop on these pages, so leaving pops for certain.
  void _backOrLeave() {
    final before = _step;
    final leaving = switch (before) {
      _Step.whichNumber || _Step.lost => false,
      _Step.camera => !(_changing ||
          _papers.papersSentBack.isNotEmpty ||
          _paper == PaperKey.fawranShot ||
          _papers.nextPaper(_job) != _paper),
      _Step.question => _papers.receiptMissing ||
          !(_changing || _papers.questionAnswered),
      _ => true,
    };
    if (leaving) {
      unawaited(_center.flush());
      Navigator.of(context).pop();
    } else {
      _back();
    }
  }

  Widget _openingPage() => PapersPageFrame(
        title: widget.title.isEmpty ? t('Submit jobs') : widget.title,
        children: [
          SizedBox(height: 160.h),
          const Center(
              child: CircularProgressIndicator(color: SanadColors.red)),
        ],
      );

  Widget _failedPage() => PapersPageFrame(
        title: widget.title.isEmpty ? t('Submit jobs') : widget.title,
        bottom: [
          BigRedButton(t('OK'),
              onPressed: () => Navigator.of(context).maybePop()),
        ],
        children: [
          SizedBox(height: 120.h),
          Text(_failure,
              textAlign: TextAlign.center,
              style: papersText(16, SanadColors.ink,
                  weight: FontWeight.w600, height: 1.5)),
        ],
      );

  Widget _cameraPage() {
    final name = paperName(_paper);
    final order = [
      PaperKey.jobCard,
      PaperKey.invoice,
      if (_job.needsCardSlip) PaperKey.cardSlip,
    ];
    final at = order.indexOf(_paper);
    final counting = !_changing && at >= 0 && _papers.papersSentBack.isEmpty;
    // "Job card 4821 saved", for the photo before this one.
    final before = counting && at > 0 ? order[at - 1] : null;
    final slip = _paper == PaperKey.cardSlip;
    return PaperCamera(
      key: const ValueKey('paper-camera'),
      title: counting
          ? t('{n} of {count}: {paper}',
              {'n': at + 1, 'count': _job.photoCount, 'paper': name})
          : name,
      hint: _paper == PaperKey.fawranShot
          ? t('Choose the screenshot from the gallery')
          : slip
              ? t('Total easy to read')
              : t('Whole page inside the frame'),
      tall: !slip,
      saved: before != null && (_papers.papers[before]?.isIn ?? false)
          ? _papers.papers[before]!.missing
              ? ''
              : t('{paper} {id} saved',
                  {'paper': paperName(before), 'id': _job.reference})
          : '',
      onClose: _backOrLeave,
      onPhoto: _photo,
      onNoPaper: _paper == PaperKey.fawranShot
          ? null
          : () => setState(() => _step = _Step.lost),
    );
  }

  Widget _numberBox(String label, String number, Color color) => Padding(
        padding: EdgeInsets.only(bottom: 14.h),
        child: SanadCard(
          padding: EdgeInsets.symmetric(vertical: 16.h),
          child: Column(
            children: [
              Text(label, style: papersText(14, SanadColors.muted)),
              Text(localDigits(number),
                  style: papersText(36, color,
                      weight: FontWeight.w700, height: 1.3)),
            ],
          ),
        ),
      );

  Widget _whichNumberPage() {
    final card = _paper == PaperKey.jobCard;
    return PapersPageFrame(
      title: jobTitle(_job, service: false),
      onBack: () => setState(() => _step = _Step.camera),
      bottom: [
        BigRedButton(
          card ? t('Wrong card, take again') : t('Wrong invoice, take again'),
          onPressed: () => setState(() => _step = _Step.camera),
        ),
        PlainButton(
          card
              ? t('Right card, I typed it wrong')
              : t('It is the right invoice'),
          onPressed: () => _save(
            _paper,
            Paper(photo: _photoId, readNumber: _number),
            correctedJobId: card ? _number : null,
          ),
        ),
      ],
      children: [
        BigQuestion(
          card ? t('Is this the right job card?') : t('Is this the right invoice?'),
          under: t('The two numbers are not the same.'),
        ),
        _numberBox(
          card ? t('Red number on the card') : t('Red number on the invoice'),
          _number,
          SanadColors.danger,
        ),
        _numberBox(t('Job ID you typed'), _job.reference, SanadColors.ink),
        // The phone can misread a number; the technician can see the paper.
        UnderlinedLink(
          t('The paper says {id}', {'id': _job.reference}),
          onTap: () =>
              _save(_paper, Paper(photo: _photoId, readNumber: _job.reference)),
        ),
      ],
    );
  }

  Widget _lostPage() => PapersPageFrame(
        title: jobTitle(_job, service: false),
        onBack: () => setState(() => _step = _Step.camera),
        children: [
          SizedBox(height: 16.h),
          BigQuestion(t('Did you lose this paper?'),
              under: t('Finance will see it, and may ask you.')),
          BigChoice(
            icon: Icons.close_rounded,
            label: t('Yes, I lost it'),
            onTap: () => _save(_paper, const Paper(missing: true)),
          ),
          BigChoice(
            icon: Icons.photo_camera_outlined,
            label: t('No, take the photo'),
            onTap: () => setState(() => _step = _Step.camera),
          ),
        ],
      );

  List<String> get _chips => [
        for (final key in PaperKey.values)
          if ((_papers.papers[key]?.isIn ?? false) &&
              !_papers.papers[key]!.missing)
            paperName(key),
      ];

  Widget _fawranPage() => PapersPageFrame(
        title: jobTitle(_job),
        onBack: _backOrLeave,
        children: [
          DoneChips(_chips),
          BigQuestion(t('Paid by Fawran'),
              under: t(
                  'Do you have a screenshot of the transfer? You can skip this.')),
          BigChoice(
            icon: Icons.image_outlined,
            label: t('Add the screenshot'),
            onTap: () => _take(PaperKey.fawranShot),
          ),
          BigChoice(
            icon: Icons.arrow_forward_rounded,
            label: t('Skip'),
            onTap: () {
              _center.update(widget.jobId, _papers, fawranSkipped: true);
              _goOn();
            },
          ),
        ],
      );

  Widget _questionPage() {
    final battery = _job.question == PaperQuestion.battery;
    void bought({bool noReceipt = false}) => _askReceipt(
          from: _Step.question,
          noReceipt: noReceipt,
          batteryFrom: battery ? 'bought' : '',
          bought: battery ? '' : 'yes',
        );
    final receipt = BigChoice(
      icon: Icons.receipt_long_outlined,
      label: battery
          ? t('I bought it, I have a receipt')
          : t('Yes, I have a receipt'),
      onTap: bought,
    );
    return PapersPageFrame(
      title: jobTitle(_job),
      onBack: _backOrLeave,
      children: [
        DoneChips(_chips),
        ...switch (_job.question) {
          PaperQuestion.battery => [
              BigQuestion(t('Where did the battery come from?'),
                  under: t('Tap one')),
              BigChoice(
                icon: Icons.local_shipping_outlined,
                label: t('From my van'),
                onTap: _noneBought,
              ),
              receipt,
            ],
          PaperQuestion.fuel => [
              BigQuestion(t('Did you buy the fuel for this job?'),
                  under: t('Tap one')),
              receipt,
              BigChoice(
                icon: Icons.check_rounded,
                label: t('No'),
                onTap: _noneBought,
              ),
            ],
          PaperQuestion.other => [
              BigQuestion(t('Did you buy anything for this job?'),
                  under: t('A tyre, parts, a garage or a towing bill')),
              BigChoice(
                icon: Icons.check_rounded,
                label: t('No, nothing'),
                onTap: _noneBought,
              ),
              receipt,
            ],
        },
        UnderlinedLink(
          battery
              ? t('I bought it, but I have no receipt')
              : t('Yes, but I have no receipt'),
          onTap: () => bought(noReceipt: true),
        ),
      ],
    );
  }

  (String, bool) _underPaper(Paper paper, {required bool matches}) {
    if (paper.missing) return (t('You don’t have this one'), true);
    final number = paper.readNumber;
    if (number.isEmpty) return (t('Photo added'), false);
    if (number != _job.reference) {
      return (t('Number {id} is not the same', {'id': number}), true);
    }
    return (
      matches
          ? t('Number {id} matches', {'id': number})
          : t('Number {id}', {'id': number}),
      false
    );
  }

  /// The papers and receipts as rows. [change] puts a button on each.
  List<Widget> _paperRows({required bool change}) {
    Widget end(VoidCallback onTap) => change
        ? PlainButton(t('Change'), height: 42, onPressed: onTap)
        : const GreenTick();
    void question() => setState(() => _step = _Step.question);
    final papers = _papers;
    return [
      for (final key in PaperKey.values)
        if (papers.papers[key] case final paper?)
          () {
            final (under, warn) = _underPaper(paper, matches: !change);
            return PaperRow(
              title: paperName(key),
              under: under,
              warn: warn,
              photo: paper.photo,
              icon: Icons.close_rounded,
              onTap: () => _take(key),
              end: end(() => _take(key)),
            );
          }(),
      if (papers.batteryFrom == 'van')
        PaperRow(
          title: t('Battery from my van'),
          under: t('No receipt needed'),
          icon: Icons.local_shipping_outlined,
          onTap: question,
          end: end(question),
        )
      else if (papers.bought == 'no')
        PaperRow(
          title: _job.question == PaperQuestion.fuel
              ? t('No fuel bought')
              : t('Nothing bought'),
          under: t('No receipt needed'),
          icon: Icons.check_rounded,
          onTap: question,
          end: end(question),
        ),
      for (final r in papers.receipts)
        PaperRow(
          title: r.noReceipt ? t('No receipt') : t('Receipt'),
          under:
              '${moneyAmount(r.total, _job.currency)}$moneySep${paidWithName(r.paidWith)}',
          warn: r.noReceipt,
          photo: r.noReceipt ? '' : r.photo,
          onTap: () => _changeReceipt(r),
          end: end(() => _changeReceipt(r)),
        ),
      if (papers.receipts.isNotEmpty && papers.receipts.length < 12)
        PlainButton(
          t('Add another receipt'),
          icon: Icons.add_rounded,
          onPressed: () => _askReceipt(from: _step),
        ),
    ];
  }

  Widget _readyPage() => PapersPageFrame(
        title: jobTitle(_job, service: false),
        onBack: _submitting ? () {} : _leave,
        bottom: [
          BigRedButton(t('Submit'), loading: _submitting, onPressed: _submit),
        ],
        children: [
          BigQuestion(t('All good. Submit it?')),
          ..._paperRows(change: false),
        ],
      );

  Widget _changePage() => PapersPageFrame(
        title: jobTitle(_job, service: false),
        onBack: _leave,
        pill: _draft!.waiting
            ? SanadPill(t('Waiting for internet'), tone: SanadTone.amber)
            : SanadPill(t('Submitted'), tone: SanadTone.green),
        bottom: [BigRedButton(t('Done'), onPressed: _leave)],
        children: [
          BigQuestion(t('Change something?'),
              under: t('You can, until finance checks this job.')),
          ..._paperRows(change: true),
        ],
      );

  Widget _sentBackPage() {
    final key = _papers.papersSentBack.firstOrNull;
    final receipt =
        key == null ? _papers.receiptsSentBack.firstOrNull : null;
    final back = key != null
        ? _papers.papers[key]!.sentBack!
        : receipt?.sentBack ?? const SentBack(reason: 'other');
    final (word, sentence) = sentBackWords(back);
    final onlyTotal = back.reason == 'wrong_total' && receipt != null;
    return PapersPageFrame(
      title: jobTitle(_job, service: false),
      onBack: _backOrLeave,
      pill: SanadPill(t('Sent back'), tone: SanadTone.danger),
      bottom: [
        if (onlyTotal)
          BigRedButton(
            t('Type the total again'),
            icon: Icons.edit_outlined,
            onPressed: () => _askReceipt(
                from: _Step.sentBack,
                again: receipt,
                typeOnly: true,
                noReceipt: receipt.noReceipt),
          )
        else
          BigRedButton(
            t('Take it again'),
            icon: Icons.photo_camera_outlined,
            onPressed: () => key != null
                ? _take(key)
                : _askReceipt(from: _Step.sentBack, again: receipt),
          ),
        PlainButton(
          onlyTotal ? t('Take the photo again') : t('I don’t have the paper any more'),
          onPressed: () {
            if (onlyTotal) {
              _askReceipt(from: _Step.sentBack, again: receipt);
            } else if (key != null) {
              setState(() {
                _paper = key;
                _step = _Step.lost;
              });
            } else {
              _askReceipt(
                  from: _Step.sentBack, again: receipt, noReceipt: true);
            }
          },
        ),
      ],
      children: [
        SanadCard(
          color: SanadColors.redWash,
          borderColor: SanadColors.redLine,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                onlyTotal
                    ? t('Please check the total')
                    : t('Please take this photo again'),
                style: papersText(15, SanadColors.danger,
                    weight: FontWeight.w600, height: 1.4),
              ),
              Text(sentence,
                  style: papersText(14, SanadColors.danger, height: 1.4)),
              if (back.note.isNotEmpty) _note(back.note),
            ],
          ),
        ),
        SizedBox(height: 14.h),
        Text(
          key != null
              ? paperName(key)
              : receipt == null
                  ? ''
                  : '${t('Receipt')}$moneySep${moneyAmount(receipt.total, _job.currency)}',
          style: papersText(15, SanadColors.ink, weight: FontWeight.w600),
        ),
        SizedBox(height: 10.h),
        ClipRRect(
          borderRadius: BorderRadius.circular(SanadRadius.card.r),
          child: SizedBox(
            height: 330.h,
            child: Stack(
              fit: StackFit.expand,
              children: [
                ColoredBox(
                  color: const Color(0xFF24272B),
                  child: PaperPhotoView(
                    key != null
                        ? _papers.papers[key]!.photo
                        : receipt?.photo ?? '',
                    fit: BoxFit.contain,
                  ),
                ),
                PositionedDirectional(
                  top: 10.h,
                  start: 10.w,
                  child: SanadPill(word, tone: SanadTone.danger),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  /// Finance's own words, in the language they were written in.
  Widget _note(String note) {
    final layout = contentLayout(note);
    return Padding(
      padding: EdgeInsets.only(top: 6.h),
      child: Text(
        '"$note"',
        textDirection: layout.direction,
        textAlign: layout.align,
        style: papersText(14, SanadColors.ink, height: 1.4),
      ),
    );
  }

  Widget _donePage() {
    final next = _outcome.next;
    final sent = _outcome.sent;
    final reference = _job.reference;
    return PapersDoneView(
      waiting: !sent,
      title: sent
          ? t('Job {id} submitted', {'id': reference})
          : t('Job {id} is saved', {'id': reference}),
      under: sent
          ? t('Keep the papers and give them to finance.')
          : t('No internet now. The app sends it by itself when you are connected.'),
      buttons: [
        if (next != null) ...[
          BigRedButton(
            t('Next job: {job}', {'job': _shortTitle(next)}),
            onPressed: () => Navigator.of(context).pushReplacement(
              SubmitJobScreen.route(next.id,
                  title: jobTitleOf(next.reference, next.service)),
            ),
          ),
          PlainButton(
            _outcome.left > 0
                ? t('Later, {count} left', {'count': _outcome.left})
                : t('Later'),
            onPressed: () => Navigator.of(context).maybePop(),
          ),
        ] else
          BigRedButton(t('Done'),
              onPressed: () => Navigator.of(context).maybePop()),
      ],
    );
  }

  /// "4823, Fuel Delivery": the button already says "job".
  String _shortTitle(NextJob next) => next.service.isEmpty
      ? next.reference
      : t('{id}, {service}', {
          'id': next.reference,
          'service': serviceName(next.service),
        });
}
