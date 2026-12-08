import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/constants/job_status_labels.dart';
import '../../core/helper/job_location_display.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'media.dart';
import 'technician_actions.dart';
import 'technician_api.dart';
import 'technician_form_screen.dart';
import 'technician_sheets.dart';

/// Technician Details, as the website: profile, application status,
/// documents (scans and changes for admins), cash balance and settlement
/// (admins), job counts (money for admins), recent jobs and settlements.
class TechnicianDetailScreen extends StatefulWidget {
  const TechnicianDetailScreen({super.key, required this.technicianId});
  final String technicianId;

  @override
  State<TechnicianDetailScreen> createState() => _TechnicianDetailScreenState();
}

class _TechnicianDetailScreenState extends State<TechnicianDetailScreen> {
  final bool _full = AdminRoles.currentIsFullAdmin;

  Map<String, dynamic>? _tech;
  Map<String, dynamic> _files = const {};
  Map<String, dynamic> _stats = const {};
  List<Map<String, dynamic>> _jobs = const [];
  List<Map<String, dynamic>> _settlements = const [];
  bool _loading = true;
  String? _error;

  String get _id => widget.technicianId;

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  static Map<String, dynamic> _map(dynamic data, String key) =>
      data is Map && data[key] is Map
          ? Map<String, dynamic>.from(data[key] as Map)
          : <String, dynamic>{};

  static List<Map<String, dynamic>> _list(dynamic data, String key) =>
      data is Map && data[key] is List
          ? (data[key] as List)
              .whereType<Map>()
              .map((e) => Map<String, dynamic>.from(e))
              .toList()
          : <Map<String, dynamic>>[];

  /// Every section at once; each shows what this session last saw first.
  Future<void> _loadAll() => Future.wait([
    _loadRecord(),
    _loadFiles(),
    _loadStats(),
    _loadJobs(),
    if (_full) _loadSettlements(),
  ]);

  Future<void> _loadRecord() async {
    final res = await DioHelper.getWithMemory(
      url: TechApi.technician(_id),
      query: const {'files': '0'},
      onData: (d) {
        if (mounted && d is Map && d['technician'] is Map) {
          setState(() => _tech = _map(d, 'technician'));
        }
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(res) && _tech == null) {
        _error =
            DioHelper.errorMessage(res) ?? 'Error loading technician details.';
      }
    });
  }

  // Pictures and scans come apart from the record, so the page does not wait for them.
  Future<void> _loadFiles() => DioHelper.getWithMemory(
    url: TechApi.files(_id),
    onData: (d) {
      if (mounted) setState(() => _files = _map(d, 'files'));
    },
  );

  Future<void> _loadStats() => DioHelper.getWithMemory(
    url: TechApi.stats(_id),
    onData: (d) {
      if (mounted) setState(() => _stats = _map(d, 'stats'));
    },
  );

  Future<void> _loadJobs() => DioHelper.getWithMemory(
    url: TechApi.recentJobs(_id),
    query: const {'limit': 10},
    onData: (d) {
      if (mounted) setState(() => _jobs = _list(d, 'jobs'));
    },
  );

  Future<void> _loadSettlements() => DioHelper.getWithMemory(
    url: TechApi.settlements(_id),
    query: const {'limit': 10},
    onData: (d) {
      if (mounted) setState(() => _settlements = _list(d, 'settlements'));
    },
  );

  Future<void> _edit() async {
    final saved = await openTechnicianForm(context, technicianId: _id);
    if (saved && mounted) {
      TechnicianPhotos.ensureLoaded(force: true);
      await Future.wait([_loadRecord(), _loadFiles()]);
    }
  }

  Future<void> _updateDocument(bool workPermit) async {
    final ok = await showUpdateDocumentsSheet(
      context,
      technicianId: _id,
      workPermit: workPermit,
    );
    if (ok && mounted) {
      showToast(context, 'Documents updated');
      await Future.wait([_loadRecord(), _loadFiles()]);
    }
  }

  Future<void> _settle() async {
    final ok = await showSettleBalanceSheet(
      context,
      technicianId: _id,
      currentBalance: toNum(_stats['cashBalance']) ?? 0,
    );
    if (ok && mounted) await Future.wait([_loadStats(), _loadSettlements()]);
  }

  Future<void> _approve() async {
    final t = _tech;
    if (t == null) return;
    final ok = await showApproveApplicationSheet(
      context,
      technician: t,
      files: _files,
    );
    if (ok && mounted) await _loadRecord();
  }

  Future<void> _assignVehicle() async {
    final t = _tech;
    if (t == null) return;
    final ok = await assignVehicleFlow(context, t);
    if (ok && mounted) await Future.wait([_loadRecord(), _loadStats()]);
  }

  @override
  Widget build(BuildContext context) {
    final t = _tech;
    if (t == null) {
      if (_loading) {
        return const Center(child: CircularProgressIndicator(strokeWidth: 2));
      }
      return AdminEmptyState(
        message: _error ?? 'Error loading technician details.',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(label: 'Try again', onPressed: _loadAll),
      );
    }
    final status = txt(t, 'currentStatus');
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _loadAll,
      child: ListView(
        padding: kPagePadding,
        children: [
          // The top bar already says "Technician Details": no second
          // heading; the status sits on the profile card.
          _profile(t, status),
          if (txt(_files, 'homeHeroUrl').isNotEmpty) ...[
            const SizedBox(height: AppSpacing.md),
            _homeHero(txt(_files, 'homeHeroUrl')),
          ],
          const SizedBox(height: AppSpacing.md),
          _documents(t),
          if (_full) ...[const SizedBox(height: AppSpacing.md), _cash()],
          const SizedBox(height: AppSpacing.md),
          _jobCounts(),
          const SizedBox(height: AppSpacing.md),
          _recentJobs(),
          if (_full) ...[
            const SizedBox(height: AppSpacing.md),
            _settlementList(),
          ],
        ],
      ),
    );
  }

  Widget _sectionTitle(String text) => Padding(
    padding: const EdgeInsets.only(bottom: AppSpacing.sm),
    child: Text(text, style: AdminTypography.heading),
  );

  Widget _profile(Map<String, dynamic> t, String status) {
    final expertise =
        ((t['expertise'] as List?) ?? const [])
            .map((e) => e.toString())
            .toList();
    final phone = txt(t, 'phone');
    final email = txt(t, 'email');
    final application = txt(t, 'applicationStatus');
    final vehicle = t['assignedVehicle'];
    final photo = txt(_files, 'profilePicture');
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              GestureDetector(
                onTap:
                    photo.isEmpty
                        ? null
                        : () => showDocumentViewer(
                          context,
                          title: techName(t),
                          src: photo,
                        ),
                child: TechAvatar(
                  technician: {
                    ...t,
                    if (photo.isNotEmpty) 'profilePicture': photo,
                  },
                  size: 64,
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(techName(t), style: AdminTypography.heading),
                    if (email.isNotEmpty)
                      Text(
                        email,
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.muted,
                        ),
                      ),
                    if (phone.isNotEmpty)
                      Text(
                        phone,
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.muted,
                        ),
                      ),
                  ],
                ),
              ),
              if (status.isNotEmpty) StatusPill(label: status),
            ],
          ),
          if (expertise.isNotEmpty) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final x in expertise)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.selection,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(x, style: AdminTypography.caption),
                  ),
              ],
            ),
          ],
          const SizedBox(height: 12),
          Row(
            children: [
              Text(
                'Application Status',
                style: AdminTypography.label.copyWith(color: AppColors.muted),
              ),
              const SizedBox(width: 8),
              if (application.isNotEmpty) StatusPill(label: application),
            ],
          ),
          if (txt(t, 'rejectionReason').isNotEmpty)
            InfoLine(
              Icons.info_outline,
              'Reason: ${txt(t, 'rejectionReason')}',
              color: AppColors.danger,
            ),
          InfoLine(
            Icons.directions_car_outlined,
            vehicle is Map ? vehicleLabel(vehicle) : 'No Vehicle',
          ),
          InfoLine(
            Icons.power_settings_new,
            t['isActive'] == false
                ? 'Deactivated — locked out of the app'
                : 'Active — can sign in and take jobs',
          ),
          CardActions(
            children: [
              if (phone.isNotEmpty)
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  onPressed: () => callNumber(context, phone),
                ),
              SmallAction(
                label: 'Edit',
                icon: Icons.edit_outlined,
                onPressed: _edit,
              ),
              SmallAction(
                label: 'Assign vehicle',
                icon: Icons.directions_car,
                onPressed: _assignVehicle,
              ),
              // The activity log is an admin page.
              if (_full)
                SmallAction(
                  label: 'View activity log',
                  icon: Icons.history,
                  onPressed:
                      () => Navigator.of(
                        context,
                      ).pushNamed('/technician-logs?technician=$_id'),
                ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _homeHero(String src) {
    final image = imageFor(src, width: 900);
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Home hero (technician app)', style: AdminTypography.label),
          const SizedBox(height: 8),
          if (image != null)
            ClipRRect(
              borderRadius: BorderRadius.circular(AppRadii.md),
              child: Image(image: image, height: 160, fit: BoxFit.cover),
            ),
        ],
      ),
    );
  }

  Widget _documentRow(String field) {
    final label = kDocumentLabels[field]!;
    final src = txt(_files, field);
    final onFile =
        _tech?['documentsOnFile'] is Map &&
        (_tech!['documentsOnFile'] as Map)[field] == true;
    // The scan arrives a moment after the page; "on file" already says there is one.
    final present = src.isNotEmpty || onFile;
    final text =
        present ? (_full ? 'Document uploaded' : 'On file') : 'No document';
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: AdminTypography.caption.copyWith(
                    color: AppColors.muted,
                  ),
                ),
                Text(text, style: AdminTypography.body),
              ],
            ),
          ),
          if (_full && src.isNotEmpty)
            TextButton(
              onPressed:
                  () => showDocumentViewer(context, title: label, src: src),
              child: const Text('View'),
            ),
        ],
      ),
    );
  }

  Widget _validUntil(dynamic raw, VoidCallback onUpdate) {
    final has = dayOf(raw).isNotEmpty;
    final valid = stillValid(raw);
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        children: [
          Text('Valid Until: ', style: AdminTypography.caption),
          Text(
            has ? QatarDate.formatDay(raw) : 'N/A',
            style: AdminTypography.caption.copyWith(
              fontWeight: FontWeight.w700,
              color:
                  !has
                      ? AppColors.muted
                      : (valid ? AppColors.success : AppColors.danger),
            ),
          ),
          const Spacer(),
          if (_full)
            TextButton(
              onPressed: onUpdate,
              child: const Text('Update Document'),
            ),
        ],
      ),
    );
  }

  Widget _documents(Map<String, dynamic> t) {
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _sectionTitle('Documents'),
          _documentRow('workPermitFront'),
          _documentRow('workPermitBack'),
          _validUntil(t['workPermitExpiration'], () => _updateDocument(true)),
          const Divider(height: 1, color: AppColors.border),
          const SizedBox(height: 10),
          _documentRow('drivingLicenseFront'),
          _documentRow('drivingLicenseBack'),
          _validUntil(
            t['drivingLicenseExpiration'],
            () => _updateDocument(false),
          ),
          // Approving or rejecting an application is an admin's decision.
          if (_full)
            PrimaryButton(label: 'Approve Application', onPressed: _approve),
        ],
      ),
    );
  }

  Widget _cash() {
    final balance = toNum(_stats['cashBalance']) ?? 0;
    final share = (balance / 10000).clamp(0, 1).toDouble();
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _sectionTitle('Cash Balance'),
          Text(
            'Current Balance',
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          Text(
            qr(balance),
            style: AdminTypography.pageTitle.copyWith(color: AppColors.primary),
          ),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(999),
            child: LinearProgressIndicator(
              value: share,
              minHeight: 10,
              backgroundColor: AppColors.border,
              color: const Color(0xFFEA4949),
            ),
          ),
          const SizedBox(height: 4),
          Text(
            'of QR 10,000',
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: AppSpacing.md),
          PrimaryButton(
            label: 'Settle Cash Balance',
            outlined: true,
            onPressed: _settle,
          ),
        ],
      ),
    );
  }

  Widget _tile(IconData icon, String title, String value, {String? note}) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(AppRadii.lg),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 18, color: AppColors.primary),
              const SizedBox(width: 6),
              Expanded(child: Text(title, style: AdminTypography.caption)),
            ],
          ),
          const SizedBox(height: 6),
          Text(value, style: AdminTypography.heading),
          if (note != null)
            Text(
              note,
              style: AdminTypography.caption.copyWith(
                color: AppColors.muted,
                fontSize: 11,
              ),
            ),
        ],
      ),
    );
  }

  Widget _grid(List<Widget> tiles) {
    return LayoutBuilder(
      builder: (context, c) {
        final w = (c.maxWidth - 10) / 2;
        return Wrap(
          spacing: 10,
          runSpacing: 10,
          children: [for (final t in tiles) SizedBox(width: w, child: t)],
        );
      },
    );
  }

  Widget _jobCounts() {
    final s = _stats;
    // A job's cost is known once finance has audited it.
    final note =
        s['financeAuditedJobs'] != null
            ? '${s['financeAuditedJobs']} of ${s['totalCompletedJobs'] ?? 0} completed jobs audited by finance'
            : null;
    String money(String k) => txt(s, k).isEmpty ? 'QR 0' : txt(s, k);
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _sectionTitle('Total Number of Jobs'),
          _grid([
            _tile(
              Icons.task_alt,
              'Total Completed Jobs',
              '${s['totalCompletedJobs'] ?? 0}',
            ),
            _tile(
              Icons.directions_car,
              'Ongoing Jobs',
              '${s['ongoingJobs'] ?? 0}',
            ),
            _tile(
              Icons.local_shipping_outlined,
              'Assigned Vehicles',
              '${s['assignedVehicles'] ?? 0}',
            ),
            if (_full) ...[
              _tile(
                Icons.trending_down,
                'Total Cost (audited jobs)',
                money('totalCost'),
                note: note,
              ),
              _tile(
                Icons.sell_outlined,
                'Total Price (completed jobs)',
                money('totalPrice'),
              ),
              _tile(
                Icons.trending_up,
                'Total Profit (audited jobs)',
                money('totalProfit'),
                note: note,
              ),
            ],
          ]),
        ],
      ),
    );
  }

  Widget _recentJobs() {
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _sectionTitle('Recent Jobs'),
          if (_jobs.isEmpty)
            Padding(
              padding: const EdgeInsets.all(AppSpacing.md),
              child: Text(
                'No recent jobs found',
                textAlign: TextAlign.center,
                style: AdminTypography.caption,
              ),
            ),
          for (final job in _jobs) _jobRow(job),
        ],
      ),
    );
  }

  Widget _jobRow(Map<String, dynamic> job) {
    final ref = txt(job, 'job_reference');
    final rawId = txt(job, '_id');
    final display =
        ref.isNotEmpty
            ? ref
            : (rawId.isNotEmpty
                ? '#${rawId.substring(rawId.length > 6 ? rawId.length - 6 : 0)}'
                : 'N/A');
    final key = txt(job, 'job_status');
    final label =
        txt(job, 'status').isNotEmpty
            ? txt(job, 'status')
            : JobStatusLabels.labelFor(key);
    final profit = job['profit'];
    final profitNum = amountOf(profit);
    return InkWell(
      onTap:
          rawId.isEmpty
              ? null
              : () =>
                  Navigator.of(context).pushNamed(Routes.jobDetailPath(rawId)),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 10),
        decoration: const BoxDecoration(
          border: Border(top: BorderSide(color: AppColors.border)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    display,
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                StatusPill(label: label, status: key.isEmpty ? label : key),
              ],
            ),
            InfoLine(Icons.schedule, QatarDate.formatDateTime(job['date'])),
            InfoLine(Icons.place_outlined, formatJobLocationDisplay(job)),
            InfoLine(
              Icons.sell_outlined,
              'Price: ${txt(job, 'price').isEmpty ? '—' : txt(job, 'price')}',
            ),
            if (_full) ...[
              InfoLine(
                Icons.receipt_long_outlined,
                'Cost: ${job['cost'] ?? 'Not audited'}',
              ),
              InfoLine(
                Icons.trending_up,
                'Profit: ${profit ?? 'Not audited'}',
                color:
                    profit == null
                        ? null
                        : ((profitNum ?? 0) < 0
                            ? AppColors.danger
                            : AppColors.success),
                bold: profit != null,
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _settlementList() {
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // The server sends this technician's confirmed job receipts here
          // (GET /technicians/:id/settlements), not cash settlements: those
          // are closed in the finance portal.
          _sectionTitle('Recent paid receipts'),
          if (_settlements.isEmpty)
            Padding(
              padding: const EdgeInsets.all(AppSpacing.md),
              child: Text(
                'No paid receipts yet',
                textAlign: TextAlign.center,
                style: AdminTypography.caption,
              ),
            ),
          for (final row in _settlements)
            Container(
              padding: const EdgeInsets.symmetric(vertical: 10),
              decoration: const BoxDecoration(
                border: Border(top: BorderSide(color: AppColors.border)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          txt(row, 'amount'),
                          style: AdminTypography.body.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        Text(
                          QatarDate.formatDateTime(row['date']),
                          style: AdminTypography.caption,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
