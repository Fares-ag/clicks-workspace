import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/filter_chip_bar.dart';
import '../../core/components/primary_button.dart';
import '../../core/cubit/paginated_list_cubit.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import 'ticket_ui.dart';

/// Support Tickets: search, a status filter and a source filter, as on the
/// website. Built on the shared paged list cubit because the website has two
/// filters and [AdminListScreen] has room for one.
class SupportTicketsScreen extends StatefulWidget {
  const SupportTicketsScreen({super.key});

  @override
  State<SupportTicketsScreen> createState() => _SupportTicketsScreenState();
}

class _SupportTicketsScreenState extends State<SupportTicketsScreen> {
  late final PaginatedListCubit _cubit;
  final _scroll = ScrollController();
  StreamSubscription? _reconnectSub;
  StreamSubscription? _ticketSub;
  String _status = '';
  String _source = '';

  @override
  void initState() {
    super.initState();
    _cubit = PaginatedListCubit(endpoint: TicketsApi.tickets, filters: {})
      ..load(refresh: true);
    _scroll.addListener(() {
      if (_scroll.position.extentAfter < 300) _cubit.loadMore();
    });
    _reconnectSub = AdminSocketService.instance.reconnects.listen((_) {
      if (mounted) _cubit.load(refresh: true);
    });
    // A new ticket arrives live, as on the website.
    _ticketSub = AdminSocketService.instance.changes
        .where((c) => c.topic == AdminTopic.supportTickets)
        .listen((_) {
          if (mounted) _cubit.load(refresh: true);
        });
  }

  @override
  void dispose() {
    _reconnectSub?.cancel();
    _ticketSub?.cancel();
    _scroll.dispose();
    _cubit.close();
    super.dispose();
  }

  void _setFilter(String key, String value) {
    setState(() {
      if (key == 'status') {
        _status = value;
      } else {
        _source = value;
      }
    });
    _cubit.setFilter(key, value);
  }

  Future<void> _open(Map<String, dynamic> t) async {
    final id = ticketId(t);
    if (id.isEmpty) return;
    await Navigator.of(context).pushNamed('/support-tickets/$id');
    // A reply or status change there shows here at once.
    if (mounted) _cubit.load(refresh: true);
  }

  @override
  Widget build(BuildContext context) {
    return BlocProvider.value(
      value: _cubit,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
            child: Container(
              padding: const EdgeInsets.all(AppSpacing.sm),
              decoration: AppDecorations.toolbar(),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  AdminSearchField(
                    hint: 'Ticket number, name, phone or email',
                    onChanged: _cubit.searchChanged,
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  FilterChipBar(
                    options: [
                      const FilterChipOption(label: 'All Statuses', value: ''),
                      for (final s in ticketStatuses)
                        FilterChipOption(label: s.$2, value: s.$1),
                    ],
                    selected: _status,
                    onSelected: (v) => _setFilter('status', v),
                  ),
                  const SizedBox(height: 6),
                  FilterChipBar(
                    options: [
                      const FilterChipOption(label: 'All Sources', value: ''),
                      for (final s in ticketSources)
                        FilterChipOption(label: s.$2, value: s.$1),
                    ],
                    selected: _source,
                    onSelected: (v) => _setFilter('source', v),
                  ),
                ],
              ),
            ),
          ),
          Expanded(
            child: BlocBuilder<PaginatedListCubit, PaginatedListState>(
              builder:
                  (context, state) => Column(
                    children: [
                      if (state is PaginatedListError && state.items.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
                          child: Text(
                            state.message,
                            style: AdminTypography.caption.copyWith(
                              color: AppColors.danger,
                            ),
                          ),
                        ),
                      Expanded(
                        child: RefreshIndicator(
                          color: AppColors.primary,
                          onRefresh: () => _cubit.load(refresh: true),
                          child: _list(state),
                        ),
                      ),
                    ],
                  ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _list(PaginatedListState state) {
    final items = state.items;
    if (state is PaginatedListLoading && items.isEmpty) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    if (items.isEmpty) {
      return ListView(
        children: [
          Container(
            margin: const EdgeInsets.symmetric(horizontal: 12),
            decoration: AppDecorations.card(),
            height: 240,
            child: AdminEmptyState(
              message:
                  state is PaginatedListError
                      ? state.message
                      : 'No support tickets',
            ),
          ),
        ],
      );
    }
    final more = items.length < state.total;
    return ListView.separated(
      controller: _scroll,
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 96),
      itemCount: items.length + (more ? 1 : 0),
      separatorBuilder: (_, __) => const SizedBox(height: 10),
      itemBuilder: (context, i) {
        if (i >= items.length) {
          return Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child:
                state is PaginatedListError
                    ? PrimaryButton(
                      label: 'Try again',
                      outlined: true,
                      onPressed: _cubit.loadMore,
                    )
                    : const Center(
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
          );
        }
        return TicketCard(ticket: items[i], onTap: () => _open(items[i]));
      },
    );
  }
}

class TicketCard extends StatelessWidget {
  const TicketCard({super.key, required this.ticket, required this.onTap});
  final Map<String, dynamic> ticket;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final who = TicketSubmitter(ticket);
    final replies = int.tryParse(ticketText(ticket, 'reply_count')) ?? 0;
    final assigned = ticketText(ticket, 'assigned_to_name');
    final message = ticketText(ticket, 'description');
    return DispatchCard(
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                ticketRef(ticket),
                style: AdminTypography.body.copyWith(
                  fontWeight: FontWeight.w700,
                  color: AppColors.primary,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  ticketTopic(ticket),
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              ticketStatusPill(ticketText(ticket, 'status')),
            ],
          ),
          if (message.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                message,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: AdminTypography.body,
              ),
            ),
          InfoLine(
            Icons.person_outline,
            [
              who.name.isEmpty ? '—' : who.name,
              if (who.phone.isNotEmpty)
                who.phone
              else if (who.email.isNotEmpty)
                who.email,
              if (!who.hasAppAccount) 'No app account',
            ].join(' · '),
          ),
          InfoLine(
            Icons.schedule,
            [
              QatarDate.formatShort(ticket['createdAt']),
              ticketSourceLabel(ticketText(ticket, 'source')),
              if (replies > 0) '$replies ${replies == 1 ? 'reply' : 'replies'}',
            ].join(' · '),
          ),
          InfoLine(
            Icons.assignment_ind_outlined,
            'Assigned: ${assigned.isEmpty ? '—' : assigned}',
          ),
          if (who.phone.isNotEmpty)
            CardActions(
              children: [
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  onPressed: () => callNumber(context, who.phone),
                ),
                SmallAction(
                  label: 'WhatsApp',
                  icon: Icons.chat_outlined,
                  onPressed: () => openWhatsApp(context, who.phone),
                ),
              ],
            ),
        ],
      ),
    );
  }
}
