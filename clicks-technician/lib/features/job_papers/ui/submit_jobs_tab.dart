import 'dart:async';

import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_parts.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/paper_models.dart';
import '../data/papers_api.dart';
import '../logic/papers_center.dart';
import 'papers_parts.dart';
import 'skipped_number_screen.dart';
import 'submit_job_screen.dart';
import 'van_receipt_screen.dart';

/// "Submit jobs": the jobs whose papers are still to send, the ones finance
/// sent back, and the ones that are in. Sits in the Activity tab.
class SubmitJobsTab extends StatefulWidget {
  const SubmitJobsTab({super.key, this.visible = true, this.first});

  final bool visible;

  /// The list to open on.
  final PapersTab? first;

  @override
  State<SubmitJobsTab> createState() => _SubmitJobsTabState();
}

class _SubmitJobsTabState extends State<SubmitJobsTab> {
  final _center = PapersCenter.instance;
  late PapersTab _tab = widget.first ?? PapersTab.toSubmit;

  List<PapersEntry> _entries = const [];
  List<VanReceipt> _van = const [];
  List<int> _questions = const [];
  int _total = 0;
  int _page = 1;
  bool _loading = true;
  bool _more = false;
  String _error = '';
  int _asked = 0;

  /// Reads again when something was sent or finance answered.
  int _seenWaiting = 0;

  @override
  void initState() {
    super.initState();
    _center.addListener(_changed);
    unawaited(_load());
  }

  @override
  void didUpdateWidget(covariant SubmitJobsTab old) {
    super.didUpdateWidget(old);
    if (widget.visible && !old.visible) {
      unawaited(_center.refresh());
      unawaited(_load(quiet: true));
    }
  }

  @override
  void dispose() {
    _center.removeListener(_changed);
    super.dispose();
  }

  void _changed() {
    if (!mounted) return;
    final waiting =
        _center.waitingEntries.length + _center.waitingVanReceipts.length;
    final sent = waiting < _seenWaiting;
    _seenWaiting = waiting;
    setState(() {});
    if (sent) unawaited(_load(quiet: true));
  }

  Future<void> _load({bool quiet = false}) async {
    final asked = ++_asked;
    final tab = _tab;
    if (!quiet) {
      setState(() {
        _loading = true;
        _error = '';
      });
    }
    final results = await Future.wait<Object>([
      _center.tab(tab),
      if (tab != PapersTab.toSubmit) PapersApi.vanReceipts(),
      if (tab == PapersTab.toSubmit) PapersApi.questions(),
    ]);
    if (!mounted || asked != _asked) return;
    final page = results[0] as PapersAnswer<PapersPage>;
    setState(() {
      _loading = false;
      if (page.ok) {
        _entries = page.value!.entries;
        _total = page.value!.total;
        _page = 1;
        _error = '';
      } else if (!quiet) {
        _entries = const [];
        _error = page.message;
      }
      if (results[1] case PapersAnswer<List<VanReceipt>>(:final value?)) {
        _van = value;
      } else if (results[1] case PapersAnswer<List<int>>(:final value?)) {
        _questions = value;
      }
    });
  }

  Future<void> _loadMore() async {
    if (_more) return;
    setState(() => _more = true);
    final asked = _asked;
    final answer = await _center.tab(_tab, page: _page + 1);
    if (!mounted) return;
    setState(() {
      _more = false;
      if (asked != _asked || !answer.ok) return;
      _page += 1;
      final have = {for (final e in _entries) e.job.id};
      _entries = [
        ..._entries,
        for (final e in answer.value!.entries)
          if (!have.contains(e.job.id)) e,
      ];
    });
  }

  void _choose(PapersTab tab) {
    if (tab == _tab) return;
    setState(() {
      _tab = tab;
      _entries = const [];
    });
    unawaited(_load());
  }

  Future<void> _go(Route<void> route) async {
    await Navigator.of(context).push(route);
    if (!mounted) return;
    unawaited(_center.refresh());
    unawaited(_load(quiet: true));
  }

  void _open(PaperJob job) =>
      unawaited(_go(SubmitJobScreen.route(job.id, title: jobTitle(job))));

  @override
  Widget build(BuildContext context) {
    final counts = _center.summary;
    return Scaffold(
      backgroundColor: SanadColors.ground,
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: EdgeInsets.fromLTRB(16.w, 14.h, 16.w, 12.h),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      t('Submit jobs'),
                      style: papersText(23, SanadColors.ink,
                          weight: FontWeight.w700, height: 1.2),
                    ),
                  ),
                  SizedBox(width: 10.w),
                  PlainButton(
                    t('Van receipt'),
                    icon: Icons.add_rounded,
                    height: 42,
                    onPressed: () => unawaited(_go(VanReceiptScreen.route())),
                  ),
                ],
              ),
            ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: EdgeInsets.symmetric(horizontal: 16.w),
              child: Row(
                children: [
                  for (final (tab, label, count) in [
                    (PapersTab.toSubmit, t('To submit'), counts.toSubmit),
                    (PapersTab.sentBack, t('Sent back'), counts.sentBack),
                    (PapersTab.submitted, t('Submitted'), 0),
                  ]) ...[
                    _TabPill(
                      label: count > 0 ? '$label ${localDigits('$count')}' : label,
                      selected: tab == _tab,
                      onTap: () => _choose(tab),
                    ),
                    SizedBox(width: 8.w),
                  ],
                ],
              ),
            ),
            SizedBox(height: 12.h),
            Expanded(
              child: RefreshIndicator(
                color: SanadColors.red,
                onRefresh: () async {
                  await _center.refresh();
                  await _load(quiet: true);
                },
                child: ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 20.h),
                  children: _loading ? _waitingPage() : _list(counts),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _waitingPage() => [
        SizedBox(height: 120.h),
        const Center(child: CircularProgressIndicator(color: SanadColors.red)),
      ];

  Widget _middle(String text) => Padding(
        padding: EdgeInsets.symmetric(vertical: 70.h, horizontal: 20.w),
        child: Text(text,
            textAlign: TextAlign.center,
            style: papersText(15, SanadColors.muted, height: 1.5)),
      );

  List<Widget> _list(PapersSummary counts) {
    final failed = _error.isNotEmpty
        ? <Widget>[
            _middle(_error),
            PlainButton(t('Try again'), onPressed: () => unawaited(_load())),
          ]
        : null;
    final more = [
      if (_entries.isNotEmpty && _page * 30 < _total)
        PlainButton(
          _more ? t('One moment…') : t('Show more'),
          onPressed: _more ? null : () => unawaited(_loadMore()),
        ),
    ];
    switch (_tab) {
      case PapersTab.toSubmit:
        return [
          for (final number in _questions) _questionCard(number),
          if (failed != null)
            ...failed
          else if (_entries.isEmpty)
            _middle(t('Nothing to submit. Well done.'))
          else ...[
            _strip(),
            for (final e in _entries) _toSubmitRow(e),
            ...more,
            SizedBox(height: 6.h),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(Icons.storefront_outlined,
                    size: 20.r, color: SanadColors.muted),
                SizedBox(width: 10.w),
                Expanded(
                  child: Text(
                    t('You can also take the papers to finance at the office.'),
                    style: papersText(13.5, SanadColors.muted, height: 1.45),
                  ),
                ),
              ],
            ),
          ],
        ];
      case PapersTab.sentBack:
        final waiting = {for (final v in _center.waitingVanReceipts) v.id};
        final van = [
          for (final v in _van)
            if (v.status == 'sent_back' && !waiting.contains(v.id)) v,
        ];
        return [
          if (failed != null)
            ...failed
          else if (_entries.isEmpty && van.isEmpty)
            _middle(t('Nothing was sent back.'))
          else ...[
            for (final e in _entries) _sentBackRow(e),
            for (final v in van)
              _row(
                title: t('Van receipt, {amount}',
                    {'amount': moneyAmount(v.total, v.currency)}),
                under: sentBackWords(v.sentBack ?? const SentBack(reason: ''))
                    .$2,
                button: t('Take again'),
                onTap: () =>
                    unawaited(_go(VanReceiptScreen.route(again: v))),
              ),
            ...more,
          ],
        ];
      case PapersTab.submitted:
        final waiting = _center.waitingEntries;
        final van = [
          ..._center.waitingVanReceipts,
          for (final v in _van)
            if (v.status != 'sent_back') v,
        ];
        return [
          if (counts.originals > 0) _originalsCard(counts.originals),
          for (final e in waiting) _submittedCard(e, waiting: true),
          if (failed != null)
            ...failed
          else if (_entries.isEmpty && waiting.isEmpty && van.isEmpty)
            _middle(t('Nothing here yet.'))
          else ...[
            for (final e in _entries) _submittedCard(e),
            ...more,
            if (van.isNotEmpty) ...[
              Padding(
                padding: EdgeInsets.only(top: 12.h, bottom: 8.h),
                child: Text(t('Van receipts'),
                    style: papersText(15, SanadColors.ink,
                        weight: FontWeight.w700)),
              ),
              for (final v in van.take(10)) _vanCard(v),
            ],
          ],
        ];
    }
  }

  Widget _strip() => Container(
        margin: EdgeInsets.only(bottom: 12.h),
        padding: EdgeInsets.symmetric(horizontal: 12.w, vertical: 10.h),
        decoration: BoxDecoration(
          color: SanadColors.amberBg,
          borderRadius: BorderRadius.circular(SanadRadius.button.r),
        ),
        child: Row(
          children: [
            Icon(Icons.schedule_rounded, size: 19.r, color: SanadColors.amber),
            SizedBox(width: 9.w),
            Expanded(
              child: Text(
                t('Submit all before your next settlement'),
                style: papersText(13.5, SanadColors.amber,
                    weight: FontWeight.w600, height: 1.35),
              ),
            ),
          ],
        ),
      );

  Widget _questionCard(int number) => Padding(
        padding: EdgeInsets.only(bottom: 12.h),
        child: SanadCard(
          color: SanadColors.redWash,
          borderColor: SanadColors.redLine,
          onTap: () => unawaited(_go(SkippedNumberScreen.route(number))),
          child: Row(
            children: [
              Icon(Icons.help_outline_rounded,
                  size: 24.r, color: SanadColors.red),
              SizedBox(width: 11.w),
              Expanded(
                child: Text(
                  t('What happened to job card {number}?', {'number': number}),
                  style: papersText(14.5, SanadColors.red,
                      weight: FontWeight.w600, height: 1.4),
                ),
              ),
              Icon(Icons.chevron_right_rounded,
                  color: SanadColors.red, size: 22.r),
            ],
          ),
        ),
      );

  Widget _row({
    required String title,
    required String under,
    required String button,
    required VoidCallback onTap,
  }) =>
      Padding(
        padding: EdgeInsets.only(bottom: 12.h),
        child: SanadCard(
          onTap: onTap,
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title,
                        style: papersText(15, SanadColors.ink,
                            weight: FontWeight.w600, height: 1.4)),
                    Text(under,
                        style:
                            papersText(12.5, SanadColors.muted, height: 1.4)),
                  ],
                ),
              ),
              SizedBox(width: 10.w),
              Container(
                padding: EdgeInsets.symmetric(horizontal: 16.w, vertical: 8.h),
                decoration: BoxDecoration(
                  color: SanadColors.red,
                  borderRadius: BorderRadius.circular(SanadRadius.round),
                ),
                child: Text(button,
                    style: papersText(13.5, Colors.white,
                        weight: FontWeight.w600)),
              ),
            ],
          ),
        ),
      );

  String _origin(PaperJob job) => switch (job.origin) {
        'own' => t('You added it'),
        'office' => t('Office job'),
        _ => t('Online job'),
      };

  Widget _toSubmitRow(PapersEntry e) {
    final started = e.papers.papers.isNotEmpty || e.papers.questionAnswered;
    return _row(
      title: jobTitle(e.job),
      under: '${paperDay(e.job.completedAt)}$moneySep${_origin(e.job)}',
      button: started ? t('Finish') : t('Submit'),
      onTap: () => _open(e.job),
    );
  }

  Widget _sentBackRow(PapersEntry e) {
    final key = e.papers.papersSentBack.firstOrNull;
    final back = key != null
        ? e.papers.papers[key]!.sentBack
        : e.papers.receiptsSentBack.firstOrNull?.sentBack;
    final what = key != null ? paperName(key) : t('Receipt');
    return _row(
      title: jobTitle(e.job),
      under: '$what$moneySep${sentBackWords(back ?? const SentBack(reason: '')).$1}',
      button: t('Take again'),
      onTap: () => _open(e.job),
    );
  }

  Widget _originalsCard(int jobs) => Padding(
        padding: EdgeInsets.only(bottom: 12.h),
        child: SanadCard(
          child: Row(
            children: [
              Icon(Icons.receipt_long_outlined,
                  size: 24.r, color: SanadColors.red),
              SizedBox(width: 12.w),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(t('Bring the originals to finance'),
                        style: papersText(14.5, SanadColors.ink,
                            weight: FontWeight.w600, height: 1.4)),
                    Text(
                      jobs == 1
                          ? t('Job card, invoice and receipts, for 1 job')
                          : t('Job cards, invoices and receipts, for {count} jobs',
                              {'count': jobs}),
                      style:
                          papersText(12.5, SanadColors.muted, height: 1.4),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      );

  Widget _state(IconData icon, String text, Color color) => Padding(
        padding: EdgeInsets.only(top: 6.h),
        child: Row(
          children: [
            Icon(icon, size: 17.r, color: color),
            SizedBox(width: 9.w),
            Expanded(
              child: Text(text,
                  style: papersText(13, color, weight: FontWeight.w600)),
            ),
          ],
        ),
      );

  String _whatIsIn(PapersState papers) {
    final receipts = papers.receipts.where((r) => !r.noReceipt).length;
    final slip = papers.papers.containsKey(PaperKey.cardSlip);
    if (receipts == 0) {
      return slip ? t('Job card, invoice and card slip') : t('Job card and invoice');
    }
    if (slip) return t('Job card, invoice, card slip and receipt');
    return t('Job card, invoice and receipt');
  }

  Widget _submittedCard(PapersEntry e, {bool waiting = false}) {
    final papers = e.papers;
    final canChange = papers.canChange;
    return Padding(
      padding: EdgeInsets.only(bottom: 12.h),
      child: SanadCard(
        onTap: canChange ? () => _open(e.job) : null,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(jobTitle(e.job),
                      style: papersText(15, SanadColors.ink,
                          weight: FontWeight.w600, height: 1.4)),
                ),
                SizedBox(width: 8.w),
                if (canChange)
                  Text(
                    t('Change'),
                    style: papersText(13.5, SanadColors.red,
                            weight: FontWeight.w600)
                        .copyWith(
                      decoration: TextDecoration.underline,
                      decorationColor: SanadColors.red,
                    ),
                  ),
              ],
            ),
            Text(
              [
                paperDay(e.job.completedAt),
                if (!papers.handedIn) _whatIsIn(papers),
              ].join(moneySep),
              style: papersText(12.5, SanadColors.muted, height: 1.4),
            ),
            if (waiting)
              _state(Icons.phone_android_rounded,
                  t('Waiting for internet. It sends by itself.'),
                  SanadColors.amber)
            else if (papers.handedIn)
              _state(Icons.check_rounded, t('Handed in at the office'),
                  SanadColors.green)
            else
              _state(Icons.check_rounded, t('Sent in the app'),
                  SanadColors.green),
            if (papers.originalsReceived)
              _state(Icons.check_rounded, t('Finance has the originals'),
                  SanadColors.green)
            else if (!papers.handedIn)
              _state(Icons.schedule_rounded,
                  t('Original papers still with you'), SanadColors.amber),
          ],
        ),
      ),
    );
  }

  Widget _vanCard(VanReceipt v) {
    final waiting = _center.waitingVanReceipts.contains(v);
    return Padding(
      padding: EdgeInsets.only(bottom: 12.h),
      child: SanadCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${vanKindName(v.kind)}$moneySep${moneyAmount(v.total, v.currency)}',
              style: papersText(15, SanadColors.ink,
                  weight: FontWeight.w600, height: 1.4),
            ),
            if (v.sentAt != null)
              Text(paperDay(v.sentAt),
                  style: papersText(12.5, SanadColors.muted, height: 1.4)),
            if (waiting)
              _state(
                  Icons.phone_android_rounded,
                  t('Waiting for internet. It sends by itself.'),
                  SanadColors.amber)
            else if (v.status == 'counted')
              _state(Icons.check_rounded, t('Finance has checked it'),
                  SanadColors.green)
            else
              _state(Icons.check_rounded, t('Sent in the app'),
                  SanadColors.green),
          ],
        ),
      ),
    );
  }
}

class _TabPill extends StatelessWidget {
  const _TabPill(
      {required this.label, required this.selected, required this.onTap});

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(SanadRadius.round),
      side: BorderSide(
          color: selected ? SanadColors.red : SanadColors.fieldLine),
    );
    return Material(
      color: selected ? SanadColors.red : SanadColors.ground,
      shape: shape,
      child: InkWell(
        customBorder: shape,
        onTap: onTap,
        child: Container(
          height: 42.h,
          alignment: Alignment.center,
          padding: EdgeInsets.symmetric(horizontal: 14.w),
          child: Text(
            label,
            style: papersText(13, selected ? Colors.white : SanadColors.ink,
                weight: FontWeight.w600),
          ),
        ),
      ),
    );
  }
}
