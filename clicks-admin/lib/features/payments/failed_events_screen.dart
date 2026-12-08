import 'dart:convert';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'money_ui.dart';
import 'payments_api.dart';

/// Outbox events (technician credit, partner earnings, ...) that failed
/// every retry. Replay requeues one with a fresh budget and runs it now;
/// handlers are idempotent, so a replay never double-pays.
class FailedEventsScreen extends StatefulWidget {
  const FailedEventsScreen({super.key});

  @override
  State<FailedEventsScreen> createState() => _FailedEventsScreenState();
}

class _FailedEventsScreenState extends State<FailedEventsScreen> {
  String? _replayingId;
  late final PagedLoader _loader = PagedLoader(
    endpoint: PaymentsApi.failedOutbox,
    listKey: 'events',
  )..refresh();

  @override
  void dispose() {
    _loader.dispose();
    super.dispose();
  }

  Future<void> _replay(Map<String, dynamic> event) async {
    final type = textOf(event, 'type');
    final ok = await confirmAction(
      context,
      title: 'Replay this event?',
      message: 'Re-run "$type" now with a fresh retry budget?',
      confirm: 'Replay',
    );
    if (!ok || !mounted) return;
    setState(() => _replayingId = textOf(event, '_id'));
    final res = await DioHelper.postData(
      url: PaymentsApi.replay(textOf(event, '_id')),
    );
    if (!mounted) return;
    setState(() => _replayingId = null);
    if (DioHelper.isOk(res)) {
      final delivered = mapOf(res.data)?['delivered'] == true;
      showToast(
        context,
        delivered
            ? 'Replayed and delivered.'
            : 'Requeued — it did not go through yet; the worker keeps retrying.',
      );
      _loader.refresh();
    } else {
      showToast(
        context,
        paymentError(res, fallback: 'Replay failed'),
        error: true,
      );
    }
  }

  void _view(Map<String, dynamic> event) {
    showMoneySheet<void>(
      context,
      title: textOf(event, 'type'),
      builder: (_) => _PayloadView(event: event),
    );
  }

  @override
  Widget build(BuildContext context) {
    return RefreshWhileOpen(
      onRefresh: _loader.refresh,
      child: PagedCardList(
        loader: _loader,
        emptyMessage: 'No failed events. Everything went through.',
        header: const [
          PageIntro(
            'Background jobs (technician credit, partner earnings, ...) that failed every retry. '
            'Fix the cause, then Replay. Tap a card for the payload.',
          ),
        ],
        cardBuilder: (context, e) {
          final id = textOf(e, '_id');
          return DispatchCard(
            onTap: () => _view(e),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  textOf(e, 'type'),
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  '${QatarDate.formatDateTime(e['created_at'])} · Attempts: ${e['attempts'] ?? 0}',
                  style: AdminTypography.caption,
                ),
                const SizedBox(height: 6),
                Text(
                  textOf(e, 'last_error').isEmpty
                      ? '—'
                      : textOf(e, 'last_error'),
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: AdminTypography.caption.copyWith(
                    color: AppColors.danger,
                  ),
                ),
                CardActions(
                  children: [
                    SmallAction(
                      label: 'Payload',
                      icon: Icons.data_object,
                      onPressed: () => _view(e),
                    ),
                    SmallAction(
                      label: _replayingId == id ? 'Replaying…' : 'Replay',
                      icon: Icons.replay,
                      primary: true,
                      loading: _replayingId == id,
                      onPressed: _replayingId == null ? () => _replay(e) : null,
                    ),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _PayloadView extends StatefulWidget {
  const _PayloadView({required this.event});
  final Map<String, dynamic> event;

  @override
  State<_PayloadView> createState() => _PayloadViewState();
}

class _PayloadViewState extends State<_PayloadView> {
  // Formatted once, not on every build.
  late final String _pretty = () {
    try {
      return const JsonEncoder.withIndent(
        '  ',
      ).convert(widget.event['payload']);
    } catch (_) {
      return '${widget.event['payload'] ?? ''}';
    }
  }();

  @override
  Widget build(BuildContext context) {
    final mono = AdminTypography.caption.copyWith(
      fontFamily: 'monospace',
      fontSize: 12,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Last error',
          style: AdminTypography.body.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 4),
        _box(
          SelectableText(
            textOf(widget.event, 'last_error').isEmpty
                ? '—'
                : textOf(widget.event, 'last_error'),
            style: mono.copyWith(color: AppColors.danger),
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        Text(
          'Payload',
          style: AdminTypography.body.copyWith(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 4),
        _box(
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: SelectableText(
              _pretty,
              style: mono.copyWith(color: AppColors.textPrimary),
            ),
          ),
        ),
      ],
    );
  }

  Widget _box(Widget child) => Container(
    padding: const EdgeInsets.all(10),
    decoration: BoxDecoration(
      color: AppColors.selection,
      borderRadius: BorderRadius.circular(AppRadii.md),
    ),
    child: child,
  );
}
