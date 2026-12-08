import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_info_list.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/constants/job_types.dart';
import '../../core/helper/job_origin.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'lead_list_query.dart';
import 'leads_screen.dart' show leadStatusBadge;

/// The pipeline steps an open lead can be moved between (any direction).
const _pipelineSteps = <(String, String)>[
  ('new', 'New'),
  ('contacted', 'Contacted'),
  ('qualified', 'Qualified'),
];

class LeadDetailScreen extends StatefulWidget {
  const LeadDetailScreen({super.key, required this.leadId});
  final String leadId;

  @override
  State<LeadDetailScreen> createState() => _LeadDetailScreenState();
}

class _LeadDetailScreenState extends State<LeadDetailScreen> {
  Map<String, dynamic>? _lead;
  bool _loading = true;
  String? _busy;
  String? _error;
  StreamSubscription? _sub;

  @override
  void initState() {
    super.initState();
    _load();
    _sub = AdminSocketService.instance.changes
        .where((c) => c.topic == AdminTopic.leads)
        .listen((c) {
          final sr = _lead?['service_request_id']?.toString();
          if (c.id == null ||
              c.id == widget.leadId ||
              (sr != null && c.id == sr)) {
            _load();
          }
        });
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    // Speed: on first open, show the lead as last seen while it refreshes.
    if (_lead == null) {
      final seen = DioHelper.remembered(EndPoints.lead(widget.leadId));
      if (seen != null && seen.data is Map) {
        final data = seen.data as Map;
        setState(() {
          _loading = false;
          _lead = Map<String, dynamic>.from((data['lead'] ?? data) as Map);
        });
      }
    }
    final res = await DioHelper.getData(url: EndPoints.lead(widget.leadId));
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (DioHelper.isOk(res) && res.data is Map) {
        final data = res.data as Map;
        _lead = Map<String, dynamic>.from((data['lead'] ?? data) as Map);
        _error = null;
      } else if (_lead == null) {
        _error = DioHelper.errorMessage(res) ?? 'Lead not found';
      }
    });
  }

  Future<void> _setStatus(String status) async {
    setState(() => _busy = status);
    final res = await DioHelper.patchData(
      url: EndPoints.lead(widget.leadId),
      data: {'status': status},
    );
    if (!mounted) return;
    setState(() => _busy = null);
    if (reportResult(
      context,
      res,
      success: 'Status set to ${leadStatusLabel(status)}',
    )) {
      _load();
    }
  }

  Future<void> _markLost() async {
    final reason = await askText(
      context,
      title: 'Mark lead lost',
      label: 'Lost reason*',
      hint: 'e.g. price, no answer, competitor',
      confirm: 'Confirm Lost',
      maxLines: 2,
    );
    if (reason == null || !mounted) return;
    setState(() => _busy = 'lost');
    final res = await DioHelper.postData(
      url: EndPoints.leadLost(widget.leadId),
      data: {'lost_reason': reason},
    );
    if (!mounted) return;
    setState(() => _busy = null);
    if (reportResult(context, res, success: 'Lead marked lost')) _load();
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _lead == null) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    final lead = _lead;
    if (lead == null) {
      return AdminEmptyState(
        message: _error ?? 'Lead not found',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(label: 'Try again', onPressed: _load),
      );
    }
    String s(String k) => (lead[k] ?? '').toString().trim();
    final status = s('status');
    final open = isOpenLeadStatus(status);
    final lost = status == 'lost';
    final convertible = open || lost;
    final jobId = s('job_id');
    final phone = s('clientMobileNumber');
    final vehicle = [
      s('vehicleYear'),
      s('vehicleMake'),
      s('vehicleModel'),
      s('licensePlate'),
    ].where((v) => v.isNotEmpty && v != 'null').join(' ');
    final sourceName = jobSourceName(lead);
    final serviceType = s('serviceType');
    final suggested = s('suggestedJobType');
    final ref = shortRef(
      s('lead_id').isNotEmpty ? s('lead_id') : widget.leadId,
    );

    return RefreshIndicator(
      onRefresh: _load,
      child: AdminPageContent(
        children: [
          AdminDetailHeader(
            showBack: false,
            title: 'Lead $ref',
            subtitle: [
              if (s('clientName').isNotEmpty) s('clientName'),
              if (s('businessName').isNotEmpty) s('businessName'),
              if (lead['createdAt'] != null)
                'Received ${QatarDate.formatShort(lead['createdAt'])}',
            ].join(' · '),
            trailing: leadStatusBadge(status),
          ),
          const SizedBox(height: AppSpacing.md),
          CardActions(
            children: [
              SmallAction(
                label: 'Call',
                icon: Icons.call,
                primary: true,
                onPressed:
                    phone.isEmpty ? null : () => callNumber(context, phone),
              ),
              SmallAction(
                label: 'WhatsApp',
                icon: Icons.chat_outlined,
                onPressed:
                    phone.isEmpty ? null : () => openWhatsApp(context, phone),
              ),
              if (s('location').isNotEmpty)
                SmallAction(
                  label: 'Map',
                  icon: Icons.map_outlined,
                  onPressed: () => openMaps(context, query: s('location')),
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          AdminCard(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Summary', style: AdminTypography.heading),
                const SizedBox(height: AppSpacing.sm),
                AdminInfoList(
                  items: [
                    AdminInfoItem(
                      label: 'Status',
                      value: leadStatusLabel(status),
                    ),
                    AdminInfoItem(
                      label: 'Customer',
                      value: [
                        s('clientName'),
                        phone,
                      ].where((v) => v.isNotEmpty).join(' — ').ifEmpty('—'),
                    ),
                    if (s('clientEmail').isNotEmpty)
                      AdminInfoItem(label: 'Email', value: s('clientEmail')),
                    AdminInfoItem(
                      label: 'Inquiry',
                      value: s('inquiry').ifEmpty('—'),
                    ),
                    if (s('internalNotes').isNotEmpty)
                      AdminInfoItem(
                        label: 'Internal notes',
                        value: s('internalNotes'),
                      ),
                    AdminInfoItem(
                      label: 'Source',
                      value: [
                        sourceName,
                        s('subSource'),
                      ].where((v) => v.isNotEmpty).join(' / ').ifEmpty('—'),
                    ),
                    if (s('location').isNotEmpty)
                      AdminInfoItem(label: 'Location', value: s('location')),
                    if (s('location_label').isNotEmpty)
                      AdminInfoItem(
                        label: 'Address for the technician',
                        value: s('location_label'),
                      ),
                    if (s('customer_note').isNotEmpty)
                      AdminInfoItem(
                        label: 'Note for the technician',
                        value: s('customer_note'),
                      ),
                    if (lead['preferredDateTime'] != null)
                      AdminInfoItem(
                        label: 'Preferred time',
                        value:
                            '${QatarDate.formatDateTime(lead['preferredDateTime'])} (Qatar time)',
                      )
                    else if (s('timing') == 'immediate')
                      const AdminInfoItem(label: 'When', value: 'Now'),
                    if (vehicle.isNotEmpty)
                      AdminInfoItem(label: 'Vehicle', value: vehicle),
                    if (serviceType.isNotEmpty)
                      AdminInfoItem(
                        label: 'Service type',
                        value:
                            suggested.isNotEmpty && suggested != serviceType
                                ? '${jobTypeLabel(serviceType)} (becomes a ${jobTypeLabel(suggested)} job)'
                                : jobTypeLabel(serviceType),
                      ),
                    if (s('service_request_id').isNotEmpty)
                      const AdminInfoItem(
                        label: 'Booked',
                        value: 'In the customer app',
                      ),
                    if (lost && s('lost_reason').isNotEmpty)
                      AdminInfoItem(
                        label: 'Lost reason',
                        value: s('lost_reason'),
                      ),
                  ],
                ),
              ],
            ),
          ),
          if (jobId.isNotEmpty) ...[
            PrimaryButton(
              label: 'View job',
              outlined: convertible,
              onPressed:
                  () => Navigator.of(
                    context,
                  ).pushNamed(Routes.jobDetailPath(jobId)),
            ),
            const SizedBox(height: AppSpacing.sm),
          ],
          if (open) ...[
            Text('Pipeline status', style: AdminTypography.label),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final step in _pipelineSteps)
                  ChoiceChip(
                    label: Text(step.$2),
                    selected: status == step.$1,
                    onSelected:
                        _busy != null || status == step.$1
                            ? null
                            : (_) => _setStatus(step.$1),
                  ),
                if (_busy != null && _busy != 'lost')
                  const Padding(
                    padding: EdgeInsets.all(8),
                    child: SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: AppSpacing.md),
          ],
          if (lost)
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.sm),
              child: Text(
                'Lost lead — converting creates a job and reopens it.',
                style: AdminTypography.caption.copyWith(
                  color: AppColors.textMuted,
                ),
              ),
            ),
          if (convertible) ...[
            PrimaryButton(
              label: 'Convert to Job',
              onPressed:
                  _busy != null
                      ? null
                      : () async {
                        await Navigator.of(
                          context,
                        ).pushNamed(Routes.leadConvertPath(widget.leadId));
                        if (mounted) _load();
                      },
            ),
            CardActions(
              children: [
                SmallAction(
                  label: 'Edit lead',
                  icon: Icons.edit_outlined,
                  onPressed:
                      _busy == null
                          ? () async {
                            final changed = await Navigator.of(
                              context,
                            ).pushNamed(Routes.leadEditPath(widget.leadId));
                            if (changed == true && mounted) _load();
                          }
                          : null,
                ),
                if (open)
                  SmallAction(
                    label: 'Mark Lost',
                    icon: Icons.block,
                    loading: _busy == 'lost',
                    onPressed: _busy == null ? _markLost : null,
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

extension on String {
  String ifEmpty(String fallback) => isEmpty ? fallback : this;
}
