import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_info_list.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/constants/job_status_labels.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'client_memberships.dart';
import 'clients_api.dart';
import 'edit_client_sheet.dart';

/// Client Details: personal information, memberships (full admins), the
/// client's recent jobs, and account activity.
class ClientDetailScreen extends StatefulWidget {
  const ClientDetailScreen({super.key, required this.clientId});
  final String clientId;

  @override
  State<ClientDetailScreen> createState() => _ClientDetailScreenState();
}

class _ClientDetailScreenState extends State<ClientDetailScreen> {
  Map<String, dynamic>? _client;
  bool _loading = true;
  String? _error;

  List<Map<String, dynamic>>? _jobs;
  int _jobsTotal = 0;
  String? _jobsError;
  String? _jobsPhone;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await DioHelper.getWithMemory(
      url: ClientsApi.customer(widget.clientId),
      onData: (d) {
        if (!mounted || d is! Map || d['customer'] is! Map) return;
        final c = Map<String, dynamic>.from(d['customer'] as Map);
        setState(() => _client = c);
        _loadJobs(clientText(c, 'phone_number'));
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (DioHelper.isOk(res)) {
        _error = null;
      } else {
        _error =
            res.statusCode == 404
                ? 'This client does not exist, or belongs to another country.'
                : (DioHelper.errorMessage(res) ??
                    'Error loading client details.');
      }
    });
  }

  /// The client's jobs: the jobs list searched by the client's phone.
  /// Loaded once per phone, even though the client arrives twice.
  Future<void> _loadJobs(String phone, {bool force = false}) async {
    if (phone.isEmpty || (!force && phone == _jobsPhone)) return;
    _jobsPhone = phone;
    final res = await DioHelper.getWithMemory(
      url: ClientsApi.jobs,
      query: {'page': 1, 'limit': 10, 'search': phone},
      onData: (d) {
        if (!mounted || d is! Map) return;
        final list = d['jobs'];
        setState(() {
          _jobs =
              list is List
                  ? list
                      .whereType<Map>()
                      .map((e) => Map<String, dynamic>.from(e))
                      .toList()
                  : const [];
          _jobsTotal = int.tryParse('${d['total'] ?? ''}') ?? _jobs!.length;
        });
      },
    );
    if (!mounted) return;
    setState(() {
      _jobsError =
          DioHelper.isOk(res)
              ? null
              : (DioHelper.errorMessage(res) ??
                  'The jobs could not be loaded.');
    });
  }

  Future<void> _refresh() async {
    await Future.wait([
      _load(),
      if (_jobsPhone != null) _loadJobs(_jobsPhone!, force: true),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final c = _client;
    if (c == null) {
      if (_loading) {
        return const Center(child: CircularProgressIndicator(strokeWidth: 2));
      }
      return AdminEmptyState(
        message: _error ?? 'Error loading client details.',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(label: 'Try again', onPressed: _load),
      );
    }
    final name = clientName(c);
    final phone = clientText(c, 'phone_number');
    final email = clientText(c, 'email');
    final clientId = clientText(c, 'client_id');
    final status = clientStatusLabel(c);
    final fullAdmin = AdminRoles.currentIsFullAdmin;
    final deletion =
        c['deletion_request'] is Map
            ? Map<String, dynamic>.from(c['deletion_request'] as Map)
            : null;

    return RefreshIndicator(
      onRefresh: _refresh,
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
            title: name.isEmpty ? 'Client Details' : name,
            subtitle: [
              clientId.isEmpty ? 'Client ID: N/A' : 'Client ID: $clientId',
              if (c['createdAt'] != null)
                'Member since ${QatarDate.formatDay(c['createdAt'])}',
            ].join(' · '),
            trailing: StatusPill(
              label: status,
              status: status == 'Active' ? 'active' : 'cancelled',
            ),
          ),
          if (_error != null) ...[
            const SizedBox(height: AppSpacing.sm),
            Text(
              _error!,
              style: AdminTypography.caption.copyWith(color: AppColors.danger),
            ),
          ],
          const SizedBox(height: AppSpacing.sm),
          CardActions(
            children: [
              if (phone.isNotEmpty) ...[
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  primary: true,
                  onPressed: () => callNumber(context, phone),
                ),
                SmallAction(
                  label: 'WhatsApp',
                  icon: Icons.chat_outlined,
                  onPressed: () => openWhatsApp(context, phone),
                ),
              ],
              SmallAction(
                label: 'Edit',
                icon: Icons.edit_outlined,
                onPressed: () async {
                  if (await showEditClientSheet(context, c)) _load();
                },
              ),
              if (fullAdmin)
                SmallAction(
                  label: status == 'Active' ? 'Block' : 'Unblock',
                  icon:
                      status == 'Active'
                          ? Icons.block
                          : Icons.check_circle_outline,
                  onPressed: () async {
                    if (await toggleClientBlock(context, c)) _load();
                  },
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          AdminCard(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Personal Information', style: AdminTypography.heading),
                const SizedBox(height: AppSpacing.sm),
                AdminInfoList(
                  items: [
                    AdminInfoItem(
                      label: 'First Name',
                      value: clientText(c, 'first_name').ifEmpty('—'),
                    ),
                    AdminInfoItem(
                      label: 'Last Name',
                      value: clientText(c, 'last_name').ifEmpty('—'),
                    ),
                    AdminInfoItem(
                      label: 'Email Address',
                      value: email.ifEmpty('No email'),
                    ),
                    AdminInfoItem(
                      label: 'Phone Number',
                      value: phone.ifEmpty('—'),
                    ),
                    AdminInfoItem(
                      label: 'Client ID',
                      value: clientId.ifEmpty('N/A'),
                    ),
                    AdminInfoItem(label: 'Status', value: status),
                    AdminInfoItem(
                      label: 'Member Since',
                      value: QatarDate.formatDay(c['createdAt']),
                    ),
                  ],
                ),
              ],
            ),
          ),
          if (fullAdmin) ClientMembershipsSection(customerId: widget.clientId),
          _jobsCard(),
          AdminCard(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Account Activity', style: AdminTypography.heading),
                const SizedBox(height: AppSpacing.sm),
                AdminInfoList(
                  items: [
                    AdminInfoItem(
                      label: 'Last Updated',
                      value: QatarDate.formatDay(c['updatedAt']),
                    ),
                    if (deletion?['requested_at'] != null)
                      AdminInfoItem(
                        label: 'Deletion Request',
                        value: QatarDate.formatDay(deletion!['requested_at']),
                      ),
                    if (clientText(deletion, 'reason').isNotEmpty)
                      AdminInfoItem(
                        label: 'Deletion Reason',
                        value: [
                          clientText(deletion, 'reason'),
                          clientText(deletion, 'other_reason'),
                        ].where((s) => s.isNotEmpty).join('\n'),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _jobsCard() {
    final jobs = _jobs;
    return AdminCard(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            jobs != null && _jobsTotal > jobs.length
                ? 'Jobs (latest ${jobs.length} of $_jobsTotal)'
                : 'Jobs',
            style: AdminTypography.heading,
          ),
          const SizedBox(height: 2),
          Text(
            'Jobs booked with this phone number.',
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: AppSpacing.sm),
          if (jobs == null && _jobsError == null)
            const Center(child: CircularProgressIndicator(strokeWidth: 2)),
          if (_jobsError != null)
            Text(
              _jobsError!,
              style: AdminTypography.caption.copyWith(color: AppColors.danger),
            ),
          if (jobs != null && jobs.isEmpty)
            Text('No jobs yet.', style: AdminTypography.body),
          if (jobs != null)
            for (final j in jobs) _jobRow(j),
        ],
      ),
    );
  }

  Widget _jobRow(Map<String, dynamic> j) {
    final id = clientText(j, '_id');
    final status = clientText(j, 'job_status');
    final ref = clientText(j, 'job_reference');
    final type = clientText(j, 'jobType');
    final when = j['dateTime'] ?? j['createdAt'];
    return InkWell(
      onTap:
          id.isEmpty
              ? null
              : () => Navigator.of(context).pushNamed(Routes.jobDetailPath(id)),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    [
                      ref,
                      type,
                    ].where((s) => s.isNotEmpty).join(' · ').ifEmpty('Job'),
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    [
                      QatarDate.formatDateTime(when),
                      if (j['price'] != null) formatQar(j['price']),
                    ].join(' · '),
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ),
            ),
            if (status.isNotEmpty)
              StatusPill(
                label: JobStatusLabels.labelFor(status),
                status: status,
              ),
            const Icon(Icons.chevron_right, color: AppColors.muted),
          ],
        ),
      ),
    );
  }
}

extension on String {
  String ifEmpty(String fallback) => isEmpty ? fallback : this;
}
