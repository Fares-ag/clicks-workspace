import 'dart:io';
import 'dart:typed_data';

import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_parts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/paper_models.dart';
import '../logic/paper_reader.dart';
import '../logic/papers_center.dart';
import '../logic/receipt_text.dart';
import 'paper_camera.dart';
import 'papers_parts.dart';

/// What one receipt says once every question about it is answered.
class ReceiptAnswer {
  const ReceiptAnswer({
    required this.total,
    required this.read,
    required this.paidWith,
    this.photo = '',
    this.kind,
    this.vanKind,
    this.paper = const ReadPaper(),
  });

  /// '' when there is no receipt.
  final String photo;
  final num total;
  final bool read;
  final PaidWith paidWith;
  final ReceiptKind? kind;
  final VanKind? vanKind;
  final ReadPaper paper;
}

enum _At { camera, what, total, type, who }

/// One receipt from the photo to "whose money": for a job and for the van,
/// with a receipt or without. Nothing is kept until the last answer, so
/// going back changes nothing.
class ReceiptFlow extends StatefulWidget {
  const ReceiptFlow({
    super.key,
    required this.onDone,
    required this.onLeave,
    this.jobId = '',
    this.van = false,
    this.noReceipt = false,
    this.kind,
    this.keep,
    this.typeOnly = false,
  });

  final void Function(ReceiptAnswer answer) onDone;

  /// Back from the first page.
  final VoidCallback onLeave;
  final String jobId;
  final bool van;

  /// "I bought it, but I have no receipt": only the cost is asked.
  final bool noReceipt;

  /// Known from the job (a battery, the fuel); null asks "What did you buy?".
  final ReceiptKind? kind;

  /// An earlier receipt being photographed again: what it was for and whose
  /// money stay as they are.
  final PaperReceipt? keep;

  /// Only the total of [keep] is changed.
  final bool typeOnly;

  @override
  State<ReceiptFlow> createState() => _ReceiptFlowState();
}

class _ReceiptFlowState extends State<ReceiptFlow> {
  late _At _at = widget.noReceipt || widget.typeOnly
      ? (widget.noReceipt && _asksWhat ? _At.what : _At.type)
      : _At.camera;

  Uint8List? _small;
  ReadPaper _paper = const ReadPaper();
  late ReceiptKind? _kind = widget.kind ?? widget.keep?.kind;
  VanKind? _vanKind;
  String _typed = '';
  num? _total;
  bool _read = false;
  bool _saving = false;

  bool get _asksWhat => widget.van
      ? widget.keep == null
      : widget.kind == null && widget.keep == null;

  String get _title => widget.noReceipt
      ? t('No receipt')
      : widget.van
          ? t('Van receipt')
          : t('Receipt');

  Future<void> _photo(String path) async {
    final file = File(path);
    // Both at once: the reading takes about as long as the shrinking.
    final small = file.readAsBytes().then(shrinkPhoto);
    final paper = await PaperReader.receipt(path);
    final bytes = await small;
    if (!mounted) return;
    if (bytes == null) {
      AppSnackBars.errorSnackBar(
          t('The photo did not work. Please take it again.'));
      return;
    }
    setState(() {
      _small = bytes;
      _paper = paper;
      _total = null;
      _typed = '';
      _at = _asksWhat ? _At.what : _afterWhat;
    });
  }

  _At get _afterWhat =>
      !widget.noReceipt && _paper.total != null ? _At.total : _At.type;

  void _back() {
    setState(() {
      switch (_at) {
        case _At.camera:
          widget.onLeave();
        case _At.what:
          if (widget.noReceipt) {
            widget.onLeave();
          } else {
            _at = _At.camera;
          }
        case _At.total:
          _at = _asksWhat ? _At.what : _At.camera;
        case _At.type:
          if (widget.typeOnly || (widget.noReceipt && !_asksWhat)) {
            widget.onLeave();
          } else if (!widget.noReceipt && _paper.total != null) {
            _at = _At.total;
          } else {
            _at = _asksWhat ? _At.what : _At.camera;
          }
        case _At.who:
          _at = _read ? _At.total : _At.type;
      }
    });
  }

  void _gotTotal(num total, {required bool read}) {
    _total = total;
    _read = read;
    final keep = widget.keep;
    if (keep != null) {
      _finish(keep.paidWith);
    } else {
      setState(() => _at = _At.who);
    }
  }

  Future<void> _finish(PaidWith paidWith) async {
    if (_saving) return;
    _saving = true;
    try {
      var photo = widget.typeOnly ? widget.keep?.photo ?? '' : '';
      final small = _small;
      if (small != null && !widget.noReceipt) {
        photo = await PapersCenter.instance
            .addPhoto(small, kind: 'receipt', jobId: widget.jobId);
      }
      if (!mounted) return;
      widget.onDone(ReceiptAnswer(
        photo: photo,
        total: _total!,
        read: _read,
        paidWith: paidWith,
        kind: _kind,
        vanKind: _vanKind,
        paper: _paper,
      ));
    } catch (_) {
      AppSnackBars.errorSnackBar(
          t('The photo did not work. Please take it again.'));
    } finally {
      _saving = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _back();
      },
      child: switch (_at) {
        _At.camera => PaperCamera(
            title: _title,
            hint: t('Total easy to read'),
            tall: false,
            onClose: widget.onLeave,
            onPhoto: _photo,
          ),
        _At.what => _what(),
        _At.total => _isThisTheTotal(),
        _At.type => _type(),
        _At.who => _who(),
      },
    );
  }

  Widget _what() {
    void chose(VoidCallback set) => setState(() {
          set();
          _at = _afterWhat;
        });
    return PapersPageFrame(
      title: _title,
      onBack: _back,
      children: [
        BigQuestion(t('What did you buy?'), under: t('Tap one')),
        if (widget.van)
          for (final (kind, icon) in const [
            (VanKind.batteries, Icons.battery_charging_full_rounded),
            (VanKind.petrol, Icons.local_gas_station_outlined),
            (VanKind.other, Icons.more_horiz_rounded),
          ])
            BigChoice(
              icon: icon,
              label: vanKindName(kind),
              height: 112,
              onTap: () => chose(() => _vanKind = kind),
            )
        else
          for (final pair in const [
            [ReceiptKind.battery, ReceiptKind.tyre],
            [ReceiptKind.carKey, ReceiptKind.sparePart],
            [ReceiptKind.garage, ReceiptKind.other],
          ])
            Padding(
              padding: EdgeInsets.only(bottom: 12.h),
              child: Row(
                children: [
                  for (final kind in pair) ...[
                    if (kind != pair.first) SizedBox(width: 12.w),
                    Expanded(
                      child: GridChoice(
                        icon: receiptKindIcon(kind),
                        label: receiptKindName(kind),
                        onTap: () => chose(() => _kind = kind),
                      ),
                    ),
                  ],
                ],
              ),
            ),
      ],
    );
  }

  Widget _takeAgain() => PlainButton(t('Take again'),
      height: 42, onPressed: () => setState(() => _at = _At.camera));

  Widget _isThisTheTotal() {
    final total = _paper.total ?? 0;
    return PapersPageFrame(
      title: _title,
      onBack: _back,
      bottom: [
        BigRedButton(t('Yes'), onPressed: () => _gotTotal(total, read: true)),
        PlainButton(t('No, change it'),
            onPressed: () => setState(() {
                  _typed = '';
                  _at = _At.type;
                })),
      ],
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(SanadRadius.card.r),
          child: SizedBox(
            height: 310.h,
            child: Stack(
              fit: StackFit.expand,
              children: [
                Image.memory(_small!, fit: BoxFit.cover, gaplessPlayback: true),
                PositionedDirectional(
                    top: 10.h, end: 10.w, child: _takeAgain()),
              ],
            ),
          ),
        ),
        SizedBox(height: 20.h),
        Text(t('Is this the total?'),
            textAlign: TextAlign.center,
            style:
                papersText(17, SanadColors.ink, weight: FontWeight.w600)),
        Text(moneyAmount(total),
            textAlign: TextAlign.center,
            style: papersText(42, SanadColors.ink,
                weight: FontWeight.w700, height: 1.35)),
      ],
    );
  }

  Widget _type() {
    final amount = typedAmount(_typed);
    final keep = widget.keep;
    return PapersPageFrame(
      title: _title,
      onBack: _back,
      keypad: NumberKeys(
          value: _typed, onChanged: (v) => setState(() => _typed = v)),
      children: [
        if (widget.noReceipt)
          BigQuestion(t('What did it cost?'),
              under: t('Finance may ask you about it.'))
        else
          Padding(
            padding: EdgeInsets.only(bottom: 14.h),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(14.r),
                  child: SizedBox(
                    width: 112.w,
                    height: 134.h,
                    child: _small != null
                        ? Image.memory(_small!,
                            fit: BoxFit.cover, gaplessPlayback: true)
                        : PaperPhotoView(keep?.photo ?? ''),
                  ),
                ),
                SizedBox(width: 14.w),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(t('Type the total'),
                          style: papersText(20, SanadColors.ink,
                              weight: FontWeight.w700, height: 1.3)),
                      SizedBox(height: 2.h),
                      Text(
                        _paper.total == null && !widget.typeOnly
                            ? t('The app can’t read this one.')
                            : t('As it is on the receipt.'),
                        style: papersText(13.5, SanadColors.muted,
                            height: 1.4),
                      ),
                      if (!widget.typeOnly) ...[
                        SizedBox(height: 8.h),
                        SizedBox(width: double.infinity, child: _takeAgain()),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
        AmountBox(_typed),
        SizedBox(height: 14.h),
        BigRedButton(
          t('Save'),
          onPressed:
              amount == null ? null : () => _gotTotal(amount, read: false),
        ),
      ],
    );
  }

  Widget _who() {
    return PapersPageFrame(
      title: _title,
      onBack: _back,
      children: [
        BigQuestion(t('Whose money did you use?'), under: t('Tap one')),
        for (final (paid, icon, under) in [
          (
            PaidWith.customerCash,
            Icons.payments_outlined,
            t('Money you collected on jobs')
          ),
          (
            PaidWith.company,
            Icons.account_balance_wallet_outlined,
            t('They sent it for this')
          ),
          (
            PaidWith.own,
            Icons.person_outline_rounded,
            t('Finance gives it back to you')
          ),
        ])
          BigChoice(
            icon: icon,
            label: paidWithName(paid),
            under: under,
            height: 104,
            onTap: () => _finish(paid),
          ),
      ],
    );
  }
}
