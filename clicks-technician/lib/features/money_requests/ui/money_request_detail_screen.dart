import 'dart:convert';

import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/money_request.dart';
import '../logic/money_requests_cubit.dart';
import 'money_request_parts.dart';

/// One request: how much, where it is, what finance said.
class MoneyRequestDetailScreen extends StatelessWidget {
  const MoneyRequestDetailScreen({
    super.key,
    required this.requestId,
    this.initial,
  });

  final String requestId;
  final MoneyRequest? initial;

  static Route<void> route(String requestId, {MoneyRequest? initial}) =>
      MaterialPageRoute<void>(
        builder: (_) =>
            MoneyRequestDetailScreen(requestId: requestId, initial: initial),
      );

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (_) => MoneyDetailCubit(requestId, initial: initial)..load(),
      child: const _DetailView(),
    );
  }
}

class _DetailView extends StatelessWidget {
  const _DetailView();

  Future<void> _cancel(BuildContext context) async {
    final cubit = context.read<MoneyDetailCubit>();
    final sure = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(t('Cancel this request?')),
        content: Text(t('Finance will not see it any more.')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(t('Keep it')),
          ),
          TextButton(
            style: TextButton.styleFrom(foregroundColor: SanadColors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(t('Cancel request')),
          ),
        ],
      ),
    );
    if (sure != true) return;
    final ok = await cubit.cancel();
    if (ok) {
      AppSnackBars.successSnackBar(t('Request cancelled.'));
    } else {
      final error = cubit.state.actionError;
      if (error != null) AppSnackBars.errorSnackBar(error);
      cubit.clearActionError();
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<MoneyDetailCubit>().state;
    final request = state.request;

    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(
        title: t('Money request'),
        actions: [
          if (request != null) ...[
            SanadPill(statusLabel(request.status),
                tone: statusTone(request.status)),
            SizedBox(width: 4.w),
          ],
        ],
      ),
      body: request == null
          ? _Empty(
              loading: state.loading || state.error == null,
              error: state.error,
              onRetry: () => context.read<MoneyDetailCubit>().load(),
            )
          : RefreshIndicator(
              color: SanadColors.red,
              onRefresh: () => context.read<MoneyDetailCubit>().load(),
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: EdgeInsets.fromLTRB(16.w, 4.h, 16.w, 24.h),
                children: [
                  _AmountCard(request: request),
                  SizedBox(height: 14.h),
                  _Steps(request: request),
                  SizedBox(height: 14.h),
                  _Details(request: request),
                ],
              ),
            ),
      bottomNavigationBar: request != null && request.canCancel
          ? SafeArea(
              child: Padding(
                padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 12.h),
                child: AppButton(
                  label: t('Cancel request'),
                  isLoading: state.cancelling,
                  onPressed: state.cancelling ? null : () => _cancel(context),
                  margin: 0,
                  width: double.infinity,
                  bgColor: Colors.white,
                  textColor: SanadColors.red,
                  borderColor: SanadColors.red,
                  height: SanadSizes.buttonHeight.h,
                ),
              ),
            )
          : null,
    );
  }
}

class _Empty extends StatelessWidget {
  const _Empty({required this.loading, required this.error, required this.onRetry});

  final bool loading;
  final String? error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    if (loading) {
      return const Center(
          child: CircularProgressIndicator(color: SanadColors.red));
    }
    return ListView(
      padding: EdgeInsets.all(16.w),
      children: [
        SizedBox(height: 100.h),
        Text(
          error ?? '',
          textAlign: TextAlign.center,
          style: moneyText(14, SanadColors.muted),
        ),
        SizedBox(height: 12.h),
        Center(
          child: TextButton(onPressed: onRetry, child: Text(t('Retry'))),
        ),
      ],
    );
  }
}

/// The red block: the amount that counts now, and what it means.
class _AmountCard extends StatelessWidget {
  const _AmountCard({required this.request});

  final MoneyRequest request;

  @override
  Widget build(BuildContext context) {
    final heading = switch (request.status) {
      MoneyStatus.waiting => t('Waiting for finance'),
      MoneyStatus.approved => t('Approved. Finance is sending it.'),
      MoneyStatus.sent => t('Sent to you by Fawran'),
      MoneyStatus.refused => t('Refused by finance'),
      MoneyStatus.cancelled => t('You cancelled this request'),
    };
    final finished = request.status == MoneyStatus.refused ||
        request.status == MoneyStatus.cancelled;
    return Container(
      padding: EdgeInsets.all(16.w),
      decoration: BoxDecoration(
        color: finished ? SanadColors.muted : SanadColors.red,
        borderRadius: BorderRadius.circular(SanadRadius.card.r),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(heading,
              style: moneyText(13, Colors.white.withValues(alpha: 0.92),
                  weight: FontWeight.w500)),
          SizedBox(height: 2.h),
          Text(
            moneyAmount(request.currentAmount, request.currency),
            style: moneyText(30, Colors.white,
                weight: FontWeight.w700, height: 1.3),
          ),
          if (request.amountChanged)
            Text(
              t('You asked for {amount}',
                  {'amount': moneyAmount(request.amountRequested, request.currency)}),
              style: moneyText(13, Colors.white.withValues(alpha: 0.92)),
            ),
        ],
      ),
    );
  }
}

/// Asked → approved → sent, with the time of each step done.
class _Steps extends StatelessWidget {
  const _Steps({required this.request});

  final MoneyRequest request;

  @override
  Widget build(BuildContext context) {
    final r = request;
    final steps = <_Step>[
      _Step(
        title: t('You asked'),
        when: [moneyWhen(r.createdAt), moneyAmount(r.amountRequested, r.currency)]
            .where((s) => s.isNotEmpty)
            .join(moneySep),
        state: _StepState.done,
      ),
    ];
    switch (r.status) {
      case MoneyStatus.waiting:
        steps
          ..add(_Step(title: t('Finance approves'), state: _StepState.next))
          ..add(_Step(title: t('Sent by Fawran'), state: _StepState.next));
      case MoneyStatus.approved:
      case MoneyStatus.sent:
        steps.add(_Step(
          title: t('Finance approved {amount}', {
            'amount': moneyAmount(r.amountApproved ?? r.currentAmount, r.currency),
          }),
          when: moneyWhen(r.approvedAt),
          quote: r.financeNote,
          state: _StepState.done,
        ));
        steps.add(r.status == MoneyStatus.sent
            ? _Step(
                title: t('Sent by Fawran'),
                when: [
                  moneyWhen(r.sentAt),
                  if (r.fawranReference.isNotEmpty)
                    t('Reference {ref}', {'ref': ltrCode(r.fawranReference)}),
                  // The reference on its own line: it is what the
                  // technician checks against the bank app.
                ].where((s) => s.isNotEmpty).join('\n'),
                state: _StepState.done,
              )
            : _Step(title: t('Sent by Fawran'), state: _StepState.next));
      case MoneyStatus.refused:
        if (r.approvedAt != null) {
          steps.add(_Step(
            title: t('Finance approved {amount}', {
              'amount': moneyAmount(r.amountApproved ?? r.amountRequested, r.currency),
            }),
            when: moneyWhen(r.approvedAt),
            quote: r.financeNote,
            state: _StepState.done,
          ));
        }
        steps.add(_Step(
          title: t('Finance refused it'),
          when: moneyWhen(r.refusedAt),
          quote: r.refusedReason,
          state: _StepState.stopped,
        ));
      case MoneyStatus.cancelled:
        steps.add(_Step(
          title: t('You cancelled it'),
          when: moneyWhen(r.cancelledAt),
          state: _StepState.stopped,
        ));
    }
    return SanadCard(
      padding: EdgeInsets.all(14.w),
      child: Column(
        children: [
          for (var i = 0; i < steps.length; i++)
            _StepRow(step: steps[i], last: i == steps.length - 1),
        ],
      ),
    );
  }
}

enum _StepState { done, next, stopped }

class _Step {
  const _Step({
    required this.title,
    required this.state,
    this.when = '',
    this.quote = '',
  });

  final String title;
  final String when;

  /// Finance's own words (a note or the reason), shown in a box.
  final String quote;
  final _StepState state;
}

class _StepRow extends StatelessWidget {
  const _StepRow({required this.step, required this.last});

  final _Step step;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final (color, icon) = switch (step.state) {
      _StepState.done => (SanadColors.green, Icons.check_rounded),
      _StepState.stopped => (SanadColors.danger, Icons.close_rounded),
      _StepState.next => (SanadColors.fieldLine, null),
    };
    final layout = contentLayout(step.quote);
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Column(
            children: [
              Container(
                width: 22.r,
                height: 22.r,
                decoration: BoxDecoration(
                  color: step.state == _StepState.next ? Colors.white : color,
                  shape: BoxShape.circle,
                  border: Border.all(color: color, width: 2),
                ),
                child: icon == null
                    ? null
                    : Icon(icon, size: 14.r, color: Colors.white),
              ),
              if (!last)
                Expanded(
                  child: Container(
                    width: 2,
                    margin: EdgeInsets.symmetric(vertical: 2.h),
                    color: step.state == _StepState.done
                        ? SanadColors.green
                        : SanadColors.line,
                  ),
                ),
            ],
          ),
          SizedBox(width: 12.w),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: last ? 0 : 14.h, top: 1.h),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    step.title,
                    style: moneyText(
                      14,
                      step.state == _StepState.next
                          ? SanadColors.faint
                          : SanadColors.ink,
                      weight: FontWeight.w600,
                    ),
                  ),
                  if (step.when.isNotEmpty)
                    Text(step.when, style: moneyText(12, SanadColors.muted)),
                  if (step.quote.isNotEmpty) ...[
                    SizedBox(height: 6.h),
                    Container(
                      width: double.infinity,
                      padding: EdgeInsets.symmetric(
                          horizontal: 10.w, vertical: 8.h),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(10.r),
                        border: Border.all(color: SanadColors.line),
                      ),
                      // Finance's words: in the language they wrote them in.
                      child: Text(
                        step.quote,
                        textDirection: layout.direction,
                        textAlign: layout.align,
                        style: moneyText(13, SanadColors.ink, height: 1.35),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Details extends StatelessWidget {
  const _Details({required this.request});

  final MoneyRequest request;

  @override
  Widget build(BuildContext context) {
    final r = request;
    final rows = <Widget>[];
    void add(String label, String value, {Widget? widget}) {
      rows.add(SanadKeyValue(label, value, valueWidget: widget));
    }

    add(t('Request'), ltrCode(r.label));
    add(
      t('For'),
      r.purpose == MoneyPurpose.jobPart && r.jobReference.isNotEmpty
          ? t('Part for job {id}', {'id': ltrCode(r.jobReference)})
          : purposeLabel(r.purpose, fromJob: false),
    );
    if (r.shop.isNotEmpty) add(t('Shop'), r.shop);
    if (r.note.isNotEmpty) {
      final layout = contentLayout(r.note);
      add(
        t('Your note'),
        r.note,
        widget: Text(
          r.note,
          textDirection: layout.direction,
          textAlign: TextAlign.end,
          style: moneyText(14, SanadColors.ink, height: 1.35),
        ),
      );
    }
    if (r.hasPhoto) {
      add(
        t('Photo'),
        '',
        widget: TextButton.icon(
          style: TextButton.styleFrom(
            foregroundColor: SanadColors.red,
            padding: EdgeInsets.zero,
            minimumSize: Size(0, 28.h),
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          ),
          onPressed: () => _showPhoto(context),
          icon: Icon(Icons.image_outlined, size: 18.r),
          label: Text(t('View photo'),
              style: moneyText(14, SanadColors.red, weight: FontWeight.w600)),
        ),
      );
    }
    // The last row has no line under it.
    final last = rows.removeLast() as SanadKeyValue;
    rows.add(SanadKeyValue(last.label, last.value,
        valueWidget: last.valueWidget, last: true));
    return SanadCard(
      padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 2.h),
      child: Column(children: rows),
    );
  }

  Future<void> _showPhoto(BuildContext context) async {
    final cubit = context.read<MoneyDetailCubit>();
    // ignore: discarded_futures
    cubit.loadPhoto();
    await showDialog<void>(
      context: context,
      builder: (ctx) => BlocProvider.value(
        value: cubit,
        child: Dialog(
          clipBehavior: Clip.antiAlias,
          child: BlocBuilder<MoneyDetailCubit, MoneyDetailState>(
            builder: (ctx, state) {
              final photo = state.photo;
              if (photo == null) {
                return SizedBox(
                  height: 200.h,
                  child: Center(
                    child: state.photoLoading
                        ? const CircularProgressIndicator(
                            color: SanadColors.red)
                        : Text(state.photoError ?? t('Could not load the photo.'),
                            style: moneyText(14, SanadColors.muted)),
                  ),
                );
              }
              return InteractiveViewer(child: _photoImage(photo));
            },
          ),
        ),
      ),
    );
  }
}

/// A data URL is drawn from its bytes; a web address is fetched.
Widget _photoImage(String photo) {
  final broken = SizedBox(
    height: 200.h,
    child: Center(
        child: Text(t('Could not load the photo.'),
            style: moneyText(14, SanadColors.muted))),
  );
  if (photo.startsWith('data:')) {
    final comma = photo.indexOf(',');
    try {
      final bytes = base64Decode(photo.substring(comma + 1));
      return Image.memory(bytes,
          fit: BoxFit.contain, errorBuilder: (_, __, ___) => broken);
    } catch (_) {
      return broken;
    }
  }
  return Image.network(photo,
      fit: BoxFit.contain, errorBuilder: (_, __, ___) => broken);
}
