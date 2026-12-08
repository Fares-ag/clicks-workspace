import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_info_list.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/helper/cache_helper.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'ticket_ui.dart';

/// One support ticket: the conversation, replying (to the app, or by email
/// for a website visitor), internal notes, status and assignee.
class TicketDetailScreen extends StatefulWidget {
  const TicketDetailScreen({super.key, required this.ticketId});
  final String ticketId;

  @override
  State<TicketDetailScreen> createState() => _TicketDetailScreenState();
}

class _TicketDetailScreenState extends State<TicketDetailScreen> {
  Map<String, dynamic>? _ticket;
  List<Map<String, dynamic>> _assignees = const [];
  bool _loading = true;
  int? _loadStatus;
  String? _loadError;

  final _reply = TextEditingController();
  final _note = TextEditingController();
  String _newStatus = '';
  String _assignee = '';

  /// What is being saved: 'status', 'assign', 'reply', 'note'.
  String? _busy;

  /// A warning from the server stays on the page (e.g. "call them").
  String? _warning;
  StreamSubscription? _reconnectSub;

  late final String _myId = () {
    final p = CacheHelper.getUserProfileSync();
    return '${p?['id'] ?? p?['_id'] ?? ''}';
  }();

  @override
  void initState() {
    super.initState();
    _load();
    _reconnectSub = AdminSocketService.instance.reconnects.listen((_) {
      if (mounted) _loadTicket();
    });
  }

  @override
  void dispose() {
    _reconnectSub?.cancel();
    _reply.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    await Future.wait([_loadTicket(), _loadAssignees()]);
  }

  Future<void> _loadTicket() async {
    final res = await DioHelper.getWithMemory(
      url: TicketsApi.ticket(widget.ticketId),
      onData: _showTicketFrom,
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      _loadStatus = res.statusCode;
      _loadError =
          DioHelper.isOk(res)
              ? null
              : (DioHelper.errorMessage(res) ??
                  'The ticket could not be loaded.');
    });
  }

  Future<void> _loadAssignees() async {
    await DioHelper.getWithMemory(
      url: TicketsApi.assignees,
      onData: (d) {
        if (!mounted || d is! Map || d['assignees'] is! List) return;
        setState(() {
          _assignees =
              (d['assignees'] as List)
                  .whereType<Map>()
                  .map((e) => Map<String, dynamic>.from(e))
                  .toList();
        });
      },
    );
  }

  /// Every change answers with the whole ticket: show it at once.
  void _showTicketFrom(dynamic data) {
    if (!mounted || data is! Map || data['ticket'] is! Map) return;
    final t = Map<String, dynamic>.from(data['ticket'] as Map);
    setState(() {
      _ticket = t;
      // Follow the ticket when it changes on the server.
      _newStatus =
          ticketText(t, 'status').isEmpty ? 'pending' : ticketText(t, 'status');
      _assignee = ticketText(t, 'assigned_to');
    });
  }

  /// Runs a change; shows the server's warning, a success line, or its
  /// error. Returns true when it worked.
  Future<bool> _run(
    String busy,
    Future<Response> Function() call, {
    required String failure,
    required String success,
  }) async {
    setState(() {
      _busy = busy;
      _warning = null;
    });
    final res = await call();
    if (!mounted) return false;
    setState(() => _busy = null);
    if (!DioHelper.isOk(res)) {
      showToast(context, DioHelper.errorMessage(res) ?? failure, error: true);
      return false;
    }
    _showTicketFrom(res.data);
    final data = res.data;
    final warning =
        data is Map
            ? ticketText(Map<String, dynamic>.from(data), 'warning')
            : '';
    if (warning.isNotEmpty) {
      setState(() => _warning = warning);
    } else {
      showToast(context, success);
    }
    return true;
  }

  void _updateStatus() {
    final t = _ticket;
    if (t == null || _newStatus == ticketText(t, 'status')) return;
    _run(
      'status',
      () => DioHelper.patchData(
        url: TicketsApi.update(widget.ticketId),
        data: {'status': _newStatus},
      ),
      failure: 'The status could not be changed.',
      success: 'Status changed.',
    );
  }

  void _assign(String to) {
    final t = _ticket;
    if (t == null || ticketText(t, 'assigned_to') == to) return;
    _run(
      'assign',
      () => DioHelper.patchData(
        url: TicketsApi.update(widget.ticketId),
        data: {'assigned_to': to.isEmpty ? null : to},
      ),
      failure: 'The ticket could not be assigned.',
      success: to.isEmpty ? 'Ticket unassigned.' : 'Ticket assigned.',
    );
  }

  Future<void> _sendReply({String? status}) async {
    final message = _reply.text.trim();
    if (message.isEmpty) {
      showToast(context, 'Write the reply first.', error: true);
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    final app = _ticket?['has_app_account'] == true;
    final ok = await _run(
      'reply',
      () => DioHelper.postData(
        url: TicketsApi.replies(widget.ticketId),
        data: {'message': message, if (status != null) 'status': status},
      ),
      failure: 'The reply could not be sent.',
      success:
          app ? "Reply sent to the customer's app." : 'Reply sent by email.',
    );
    if (ok) _reply.clear();
  }

  Future<void> _addNote() async {
    final message = _note.text.trim();
    if (message.isEmpty) return;
    FocusManager.instance.primaryFocus?.unfocus();
    final ok = await _run(
      'note',
      () => DioHelper.postData(
        url: TicketsApi.notes(widget.ticketId),
        data: {'message': message},
      ),
      failure: 'The note could not be saved.',
      success: 'Note saved.',
    );
    if (ok) _note.clear();
  }

  @override
  Widget build(BuildContext context) {
    final t = _ticket;
    if (t == null) {
      if (_loading) {
        return const Center(child: CircularProgressIndicator(strokeWidth: 2));
      }
      final notFound = _loadStatus == 404;
      return AdminEmptyState(
        message:
            notFound
                ? 'This ticket does not exist, or belongs to another country.'
                : (_loadError ?? 'The ticket could not be loaded.'),
        iconAsset: 'assets/icons/warning.svg',
        action:
            notFound
                ? null
                : PrimaryButton(label: 'Try again', onPressed: _load),
      );
    }

    final who = TicketSubmitter(t);
    final role = AdminRoles.currentRole();
    final canOpenClient =
        who.customerId.isNotEmpty && AdminRoles.canAccessPath(role, '/clients');
    final jobId = ticketText(t, 'job_id');
    final canOpenJob =
        jobId.isNotEmpty && AdminRoles.canAccessPath(role, '/jobs');
    final status = ticketText(t, 'status');

    return RefreshIndicator(
      onRefresh: _load,
      child: AdminPageContent(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.xxl,
        ),
        children: [
          AdminDetailHeader(
            showBack: false,
            title: 'Ticket ${ticketRef(t)}',
            subtitle:
                'Submitted ${QatarDate.formatDateTime(t['createdAt'])} · ${ticketSourceLabel(ticketText(t, 'source'))}',
            trailing: ticketStatusPill(status),
          ),
          if (_loadError != null) ...[
            const SizedBox(height: AppSpacing.sm),
            Text(
              _loadError!,
              style: AdminTypography.caption.copyWith(color: AppColors.danger),
            ),
          ],
          if (_warning != null) ...[
            const SizedBox(height: AppSpacing.sm),
            _WarningBox(
              text: _warning!,
              onClose: () => setState(() => _warning = null),
            ),
          ],
          const SizedBox(height: AppSpacing.md),
          _submitterCard(t, who, canOpenClient, canOpenJob, jobId),
          _conversationCard(t, who),
          _replyCard(who),
          _statusCard(t),
          _assignCard(t),
          _notesCard(t),
          _infoCard(t),
        ],
      ),
    );
  }

  Widget _section(String title, List<Widget> children, {String? hint}) {
    return AdminCard(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: AdminTypography.heading),
          if (hint != null) ...[
            const SizedBox(height: 4),
            Text(
              hint,
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
          ],
          const SizedBox(height: AppSpacing.sm),
          ...children,
        ],
      ),
    );
  }

  Widget _submitterCard(
    Map<String, dynamic> t,
    TicketSubmitter who,
    bool canOpenClient,
    bool canOpenJob,
    String jobId,
  ) {
    return _section('Submitter', [
      AdminInfoList(
        items: [
          AdminInfoItem(
            label: 'Name',
            value: who.name.isEmpty ? '—' : who.name,
          ),
          AdminInfoItem(
            label: 'Phone',
            value: who.phone.isEmpty ? '—' : who.phone,
          ),
          AdminInfoItem(
            label: 'Email',
            value: who.email.isEmpty ? '—' : who.email,
          ),
          AdminInfoItem(
            label: 'App account',
            value:
                who.hasAppAccount
                    ? (who.clientId.isNotEmpty ? who.clientId : 'Yes')
                    : 'No (website visitor)',
          ),
          AdminInfoItem(
            label: 'Topic',
            value: ticketTopic(t).isEmpty ? '—' : ticketTopic(t),
          ),
        ],
      ),
      CardActions(
        children: [
          if (who.phone.isNotEmpty) ...[
            SmallAction(
              label: 'Call',
              icon: Icons.call,
              primary: true,
              onPressed: () => callNumber(context, who.phone),
            ),
            SmallAction(
              label: 'WhatsApp',
              icon: Icons.chat_outlined,
              onPressed: () => openWhatsApp(context, who.phone),
            ),
          ],
          if (who.email.isNotEmpty)
            SmallAction(
              label: 'Email',
              icon: Icons.mail_outline,
              onPressed: () => _email(who.email, t),
            ),
          if (canOpenClient)
            SmallAction(
              label: 'Open client',
              icon: Icons.person_search_outlined,
              onPressed:
                  () => Navigator.of(
                    context,
                  ).pushNamed('/clients/${who.customerId}'),
            ),
          if (canOpenJob)
            SmallAction(
              label: 'Open the job',
              icon: Icons.work_outline,
              onPressed:
                  () => Navigator.of(
                    context,
                  ).pushNamed(Routes.jobDetailPath(jobId)),
            ),
        ],
      ),
    ]);
  }

  Future<void> _email(String email, Map<String, dynamic> t) async {
    final ok = await launchUrl(
      Uri(
        scheme: 'mailto',
        path: email,
        query:
            'subject=${Uri.encodeComponent('Your support request ${ticketRef(t)}')}',
      ),
    );
    if (!ok && mounted) {
      showToast(context, 'No email app on this phone', error: true);
    }
  }

  Widget _bubble({
    required String author,
    required dynamic at,
    required String message,
    required _Side side,
  }) {
    final (bg, border, align) = switch (side) {
      _Side.customer => (
        AppColors.surface,
        AppColors.border,
        CrossAxisAlignment.start,
      ),
      _Side.staff => (
        AppColors.primaryTint,
        AppColors.primaryLine,
        CrossAxisAlignment.end,
      ),
      _Side.note => (
        const Color(0xFFFFFAEB),
        const Color(0xFFFEC84B),
        CrossAxisAlignment.stretch,
      ),
    };
    return Column(
      crossAxisAlignment: align,
      children: [
        Container(
          margin: EdgeInsets.only(
            bottom: AppSpacing.sm,
            left: side == _Side.staff ? 32 : 0,
            right: side == _Side.customer ? 32 : 0,
          ),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: bg,
            border: Border.all(color: border),
            borderRadius: BorderRadius.circular(AppRadii.lg),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                author,
                style: AdminTypography.caption.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              Text(
                QatarDate.formatDateTime(at),
                style: AdminTypography.caption.copyWith(
                  color: AppColors.muted,
                  fontSize: 11,
                ),
              ),
              const SizedBox(height: 4),
              SelectableText(message, style: AdminTypography.body),
            ],
          ),
        ),
      ],
    );
  }

  Widget _conversationCard(Map<String, dynamic> t, TicketSubmitter who) {
    final replies = sortedByCreated(t['replies']);
    final customerName = who.name.isEmpty ? 'Customer' : who.name;
    return _section('Conversation', [
      _bubble(
        author: customerName,
        at: t['createdAt'],
        message: ticketText(t, 'description'),
        side: _Side.customer,
      ),
      for (final r in replies)
        if (ticketText(r, 'author_type') == 'admin')
          _bubble(
            author:
                '${ticketText(r, 'author_name').isEmpty ? 'Support' : ticketText(r, 'author_name')} (staff)',
            at: r['created_at'],
            message: ticketText(r, 'message'),
            side: _Side.staff,
          )
        else
          _bubble(
            author:
                ticketText(r, 'author_name').isEmpty
                    ? customerName
                    : ticketText(r, 'author_name'),
            at: r['created_at'],
            message: ticketText(r, 'message'),
            side: _Side.customer,
          ),
    ]);
  }

  Widget _replyCard(TicketSubmitter who) {
    String? hint;
    if (!who.hasAppAccount) {
      hint =
          'This person wrote from the website and has no app account.'
          '${who.email.isNotEmpty ? ' The reply goes by email to ${who.email}. If email cannot be sent you will be told to call them.' : ' They have no email either, so call them.'}';
    }
    final busy = _busy == 'reply';
    return _section('Reply to the customer', [
      ValueListenableBuilder<TextEditingValue>(
        valueListenable: _reply,
        builder: (context, value, _) {
          final empty = value.text.trim().isEmpty;
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: _reply,
                minLines: 3,
                maxLines: 8,
                maxLength: 4000,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  hintText: 'Write the reply the customer will see...',
                ),
              ),
              CardActions(
                children: [
                  SmallAction(
                    label: busy ? 'Sending...' : 'Send reply',
                    icon: Icons.send,
                    primary: true,
                    loading: busy,
                    onPressed: empty || _busy != null ? null : _sendReply,
                  ),
                  SmallAction(
                    label: 'Send and mark resolved',
                    icon: Icons.task_alt,
                    onPressed:
                        empty || _busy != null
                            ? null
                            : () => _sendReply(status: 'resolved'),
                  ),
                ],
              ),
            ],
          );
        },
      ),
    ], hint: hint);
  }

  Widget _statusCard(Map<String, dynamic> t) {
    final current = ticketText(t, 'status');
    final busy = _busy == 'status';
    return _section('Status', [
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final s in ticketStatuses)
            ChoiceChip(
              label: Text(s.$2),
              selected: _newStatus == s.$1,
              onSelected:
                  _busy != null
                      ? null
                      : (_) => setState(() => _newStatus = s.$1),
            ),
        ],
      ),
      const SizedBox(height: AppSpacing.sm),
      PrimaryButton(
        label: busy ? 'Saving...' : 'Update Status',
        loading: busy,
        onPressed:
            _busy != null || _newStatus == current ? null : _updateStatus,
      ),
    ]);
  }

  Widget _assignCard(Map<String, dynamic> t) {
    final assignedTo = ticketText(t, 'assigned_to');
    final assignedToMe = _myId.isNotEmpty && assignedTo == _myId;
    final now =
        assignedTo.isEmpty
            ? 'Nobody'
            : (ticketText(t, 'assigned_to_name').isEmpty
                ? 'Someone'
                : ticketText(t, 'assigned_to_name'));
    final ids = _assignees.map((a) => '${a['id']}').toList();
    final busy = _busy == 'assign';
    return _section('Assigned to', [
      AdminInfoList(
        items: [
          AdminInfoItem(
            label: 'Now',
            value: '$now${assignedToMe ? ' (you)' : ''}',
          ),
        ],
      ),
      if (!assignedToMe && _myId.isNotEmpty)
        CardActions(
          children: [
            SmallAction(
              label: 'Assign to me',
              icon: Icons.person_add_alt_1_outlined,
              loading: busy,
              onPressed: _busy != null ? null : () => _assign(_myId),
            ),
          ],
        ),
      if (_assignees.isNotEmpty) ...[
        const SizedBox(height: AppSpacing.sm),
        DropdownButtonFormField<String>(
          key: ValueKey('assignee:$assignedTo:${ids.length}'),
          initialValue: ids.contains(_assignee) ? _assignee : '',
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Assign to'),
          items: [
            const DropdownMenuItem(value: '', child: Text('Nobody')),
            for (final a in _assignees)
              DropdownMenuItem(
                value: '${a['id']}',
                child: Text(
                  '${ticketText(a, 'name').isEmpty ? 'Unnamed' : ticketText(a, 'name')} (${ticketText(a, 'role')})',
                  overflow: TextOverflow.ellipsis,
                ),
              ),
          ],
          onChanged: (v) => setState(() => _assignee = v ?? ''),
        ),
        const SizedBox(height: AppSpacing.sm),
        PrimaryButton(
          label: _assignee.isEmpty ? 'Unassign' : 'Assign',
          outlined: true,
          onPressed:
              _busy != null || _assignee == assignedTo
                  ? null
                  : () => _assign(_assignee),
        ),
      ],
    ]);
  }

  Widget _notesCard(Map<String, dynamic> t) {
    final notes = sortedByCreated(t['internal_notes']);
    final busy = _busy == 'note';
    return _section(
      'Internal notes',
      [
        for (final n in notes)
          _bubble(
            author:
                ticketText(n, 'author_name').isEmpty
                    ? 'Staff'
                    : ticketText(n, 'author_name'),
            at: n['created_at'],
            message: ticketText(n, 'message'),
            side: _Side.note,
          ),
        ValueListenableBuilder<TextEditingValue>(
          valueListenable: _note,
          builder:
              (context, value, _) => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TextField(
                    controller: _note,
                    minLines: 2,
                    maxLines: 6,
                    maxLength: 4000,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: const InputDecoration(
                      hintText: 'Add an internal note about this ticket...',
                    ),
                  ),
                  Align(
                    alignment: Alignment.centerRight,
                    child: SmallAction(
                      label: busy ? 'Saving...' : 'Add note',
                      icon: Icons.note_add_outlined,
                      loading: busy,
                      onPressed:
                          value.text.trim().isEmpty || _busy != null
                              ? null
                              : _addNote,
                    ),
                  ),
                ],
              ),
        ),
      ],
      hint: 'Only staff see these. They are never sent to the customer.',
    );
  }

  Widget _infoCard(Map<String, dynamic> t) {
    return _section('Ticket Information', [
      AdminInfoList(
        items: [
          AdminInfoItem(label: 'Ticket', value: ticketRef(t)),
          AdminInfoItem(
            label: 'Source',
            value: ticketSourceLabel(ticketText(t, 'source')),
          ),
          AdminInfoItem(
            label: 'Created',
            value: QatarDate.formatDay(t['createdAt']),
          ),
          AdminInfoItem(
            label: 'Updated',
            value: QatarDate.formatDay(t['updatedAt']),
          ),
          AdminInfoItem(
            label: 'Last reply',
            value: QatarDate.formatDateTime(t['last_reply_at']),
          ),
          if (t['resolved_at'] != null)
            AdminInfoItem(
              label: 'Resolved',
              value: QatarDate.formatDateTime(t['resolved_at']),
            ),
        ],
      ),
    ]);
  }
}

enum _Side { customer, staff, note }

class _WarningBox extends StatelessWidget {
  const _WarningBox({required this.text, required this.onClose});
  final String text;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
      decoration: BoxDecoration(
        color: const Color(0xFFFFFAEB),
        border: Border.all(color: const Color(0xFFFEC84B)),
        borderRadius: BorderRadius.circular(AppRadii.md),
      ),
      child: Row(
        children: [
          const Icon(Icons.warning_amber_rounded, color: Color(0xFFB54708)),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: AdminTypography.body.copyWith(
                color: const Color(0xFFB54708),
              ),
            ),
          ),
          IconButton(
            tooltip: 'Dismiss',
            icon: const Icon(Icons.close, size: 18),
            onPressed: onClose,
          ),
        ],
      ),
    );
  }
}
