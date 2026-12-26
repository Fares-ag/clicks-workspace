import 'dart:async';

import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_parts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/paper_models.dart';
import '../logic/papers_center.dart';
import 'papers_parts.dart';
import 'receipt_flow.dart';

/// A receipt that belongs to no job: batteries in bulk, petrol. A photo and
/// three taps; finance does the rest.
class VanReceiptScreen extends StatefulWidget {
  const VanReceiptScreen({super.key, this.again});

  /// Sent back by finance.
  final VanReceipt? again;

  static Route<void> route({VanReceipt? again}) => MaterialPageRoute<void>(
        settings: const RouteSettings(name: 'van-receipt'),
        builder: (_) => VanReceiptScreen(again: again),
      );

  @override
  State<VanReceiptScreen> createState() => _VanReceiptScreenState();
}

enum _Page { why, flow, sending, done }

class _VanReceiptScreenState extends State<VanReceiptScreen> {
  late _Page _page = widget.again == null ? _Page.flow : _Page.why;
  bool _sent = true;

  void _leave() => Navigator.of(context).pop();

  Future<void> _done(ReceiptAnswer a) async {
    final again = widget.again;
    setState(() => _page = _Page.sending);
    final sent = await PapersCenter.instance.addVanReceipt(VanReceipt(
      id: again?.id ?? '',
      clientId: again?.clientId ?? PapersCenter.newId(),
      kind: again?.kind ?? a.vanKind ?? VanKind.other,
      photo: a.photo,
      total: a.total,
      currency: again?.currency ?? '',
      read: a.read,
      paidWith: a.paidWith,
      shop: a.paper.shop,
      receiptNo: a.paper.receiptNo,
      date: a.paper.date,
    ));
    if (!mounted) return;
    setState(() {
      _sent = sent;
      _page = _Page.done;
    });
  }

  @override
  Widget build(BuildContext context) {
    final again = widget.again;
    switch (_page) {
      case _Page.why:
        final back = again!.sentBack ?? const SentBack(reason: 'other');
        final (word, sentence) = sentBackWords(back);
        final layout = contentLayout(back.note);
        return PapersPageFrame(
          title: t('Van receipt'),
          pill: SanadPill(t('Sent back'), tone: SanadTone.danger),
          bottom: [
            BigRedButton(
              t('Take it again'),
              icon: Icons.photo_camera_outlined,
              onPressed: () => setState(() => _page = _Page.flow),
            ),
          ],
          children: [
            SanadCard(
              color: SanadColors.redWash,
              borderColor: SanadColors.redLine,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(t('Please take this photo again'),
                      style: papersText(15, SanadColors.danger,
                          weight: FontWeight.w600, height: 1.4)),
                  Text(sentence,
                      style:
                          papersText(14, SanadColors.danger, height: 1.4)),
                  if (back.note.isNotEmpty)
                    Padding(
                      padding: EdgeInsets.only(top: 6.h),
                      child: Text('"${back.note}"',
                          textDirection: layout.direction,
                          textAlign: layout.align,
                          style: papersText(14, SanadColors.ink, height: 1.4)),
                    ),
                ],
              ),
            ),
            SizedBox(height: 14.h),
            Text(
              '${vanKindName(again.kind)}$moneySep${moneyAmount(again.total, again.currency)}',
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
                      child: PaperPhotoView(again.photo, fit: BoxFit.contain),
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
      case _Page.flow:
        return ReceiptFlow(
          van: true,
          keep: again == null
              ? null
              : PaperReceipt(
                  clientId: again.clientId,
                  kind: ReceiptKind.other,
                  total: again.total,
                  photo: again.photo,
                  paidWith: again.paidWith,
                ),
          onLeave: again == null
              ? _leave
              : () => setState(() => _page = _Page.why),
          onDone: (a) => unawaited(_done(a)),
        );
      case _Page.sending:
        return const PopScope(
          canPop: false,
          child: Scaffold(
            backgroundColor: SanadColors.ground,
            body: Center(
                child: CircularProgressIndicator(color: SanadColors.red)),
          ),
        );
      case _Page.done:
        return PapersDoneView(
          waiting: !_sent,
          title: _sent
              ? t('Van receipt sent')
              : t('Van receipt is saved'),
          under: _sent
              ? t('Keep the paper and give it to finance.')
              : t('No internet now. The app sends it by itself when you are connected.'),
          buttons: [BigRedButton(t('Done'), onPressed: _leave)],
        );
    }
  }
}
