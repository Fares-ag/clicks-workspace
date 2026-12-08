import 'package:flutter/material.dart';

import '../../core/auth/admin_roles.dart';
import '../../core/components/admin_list_screen.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'media.dart';
import 'technician_actions.dart';
import 'technician_api.dart';
import 'technician_form_screen.dart';

/// Technician Management, as the website: search, filter by Status and
/// Application, the activation switch, assign a vehicle, edit and view.
/// Adding a technician is for full admins.
class TechniciansScreen extends StatefulWidget {
  const TechniciansScreen({super.key});

  @override
  State<TechniciansScreen> createState() => _TechniciansScreenState();
}

class _TechniciansScreenState extends State<TechniciansScreen> {
  String _status = '';
  String _application = '';
  // Bumped after an add, so the list reads again from the top.
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    TechnicianPhotos.ensureLoaded();
  }

  Future<void> _openFilter() async {
    final picked = await showModalBottomSheet<(String, String)>(
      context: context,
      useSafeArea: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadii.xl)),
      ),
      builder: (_) => _FilterSheet(status: _status, application: _application),
    );
    if (picked == null || !mounted) return;
    setState(() {
      _status = picked.$1;
      _application = picked.$2;
    });
  }

  Future<void> _add() async {
    final saved = await openTechnicianForm(context);
    if (saved && mounted) {
      TechnicianPhotos.ensureLoaded(force: true);
      setState(() => _generation++);
    }
  }

  @override
  Widget build(BuildContext context) {
    final active = (_status.isEmpty ? 0 : 1) + (_application.isEmpty ? 0 : 1);
    return AdminListScreen(
      key: ValueKey('techs:$_status:$_application:$_generation'),
      title: 'Technicians',
      endpoint: TechApi.technicians,
      emptyMessage: 'No technicians found',
      searchHint: 'Search...',
      extraQuery: {
        if (_status.isNotEmpty) 'currentStatus': _status,
        if (_application.isNotEmpty) 'applicationStatus': _application,
      },
      headerActions: [
        Badge(
          isLabelVisible: active > 0,
          label: Text('$active'),
          backgroundColor: AppColors.primary,
          child: IconButton.outlined(
            tooltip: 'Filter',
            onPressed: _openFilter,
            icon: const Icon(Icons.tune, size: 20),
          ),
        ),
        // Adding a technician (password, documents) is for admins.
        if (AdminRoles.currentIsFullAdmin) ...[
          const SizedBox(width: AppSpacing.sm),
          PrimaryButton(
            label: 'Add',
            compact: true,
            icon: const Icon(Icons.add, size: 18, color: Colors.white),
            onPressed: _add,
          ),
        ],
      ],
      cardBuilder:
          (context, item, reload) => TechnicianCard(
            key: ValueKey('tech-${techId(item)}'),
            tech: item,
            reload: reload,
          ),
    );
  }
}

class _FilterSheet extends StatefulWidget {
  const _FilterSheet({required this.status, required this.application});
  final String status;
  final String application;

  @override
  State<_FilterSheet> createState() => _FilterSheetState();
}

class _FilterSheetState extends State<_FilterSheet> {
  late String _status = widget.status;
  late String _application = widget.application;

  Widget _choices(
    String label,
    List<String> options,
    String value,
    ValueChanged<String> onPick,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: AdminTypography.label),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final o in ['', ...options])
              ChoiceChip(
                label: Text(o.isEmpty ? 'All' : o),
                selected: value == o,
                onSelected: (_) => onPick(o),
              ),
          ],
        ),
        const SizedBox(height: AppSpacing.md),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Filter', style: AdminTypography.heading),
          const SizedBox(height: 4),
          Text('Select your filter by:', style: AdminTypography.caption),
          const SizedBox(height: AppSpacing.md),
          _choices(
            'Status',
            const ['Online', 'Offline'],
            _status,
            (v) => setState(() => _status = v),
          ),
          _choices(
            'Application',
            const ['Approved', 'Pending', 'Rejected'],
            _application,
            (v) => setState(() => _application = v),
          ),
          PrimaryButton(
            label: 'Apply',
            onPressed: () => Navigator.pop(context, (_status, _application)),
          ),
        ],
      ),
    );
  }
}

/// One technician: photo, name, phone, Application and Current Status,
/// the activation switch and the assigned vehicle.
class TechnicianCard extends StatefulWidget {
  const TechnicianCard({super.key, required this.tech, required this.reload});
  final Map<String, dynamic> tech;
  final VoidCallback reload;

  @override
  State<TechnicianCard> createState() => _TechnicianCardState();
}

class _TechnicianCardState extends State<TechnicianCard> {
  // What the server last said about activation. The list is cached on the
  // server, so straight after a change it can still show the old value.
  bool? _activeOverride;
  bool _busy = false;
  bool _assigning = false;

  @override
  void didUpdateWidget(covariant TechnicianCard old) {
    super.didUpdateWidget(old);
    // Drop the override once the list has caught up.
    if (_activeOverride != null &&
        (widget.tech['isActive'] != false) == _activeOverride) {
      _activeOverride = null;
    }
  }

  bool get _active => _activeOverride ?? (widget.tech['isActive'] != false);

  Future<void> _toggle(bool want) async {
    if (_busy) return;
    setState(() => _busy = true);
    final saved = await setTechnicianActive(context, widget.tech, want);
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (saved != null) _activeOverride = saved;
    });
  }

  Future<void> _assign() async {
    setState(() => _assigning = true);
    final changed = await assignVehicleFlow(context, widget.tech);
    if (!mounted) return;
    setState(() => _assigning = false);
    if (changed) widget.reload();
  }

  Future<void> _edit() async {
    final saved = await openTechnicianForm(
      context,
      technicianId: techId(widget.tech),
    );
    if (saved && mounted) {
      TechnicianPhotos.ensureLoaded(force: true);
      widget.reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.tech;
    final id = techId(t);
    final status = txt(t, 'currentStatus');
    final application = txt(t, 'applicationStatus');
    final vehicle = t['assignedVehicle'];
    final phone = txt(t, 'phone');
    return DispatchCard(
      onTap:
          id.isEmpty
              ? null
              : () => Navigator.of(context).pushNamed('/technicians/$id'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              TechAvatar(technician: t, size: 44),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      techName(t),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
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
          const SizedBox(height: 8),
          Row(
            children: [
              Text(
                'Application ',
                style: AdminTypography.caption.copyWith(color: AppColors.muted),
              ),
              if (application.isNotEmpty) StatusPill(label: application),
              const Spacer(),
              Text(
                _active ? 'Active' : 'Deactivated',
                style: AdminTypography.caption.copyWith(
                  color: _active ? AppColors.success : AppColors.muted,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(width: 4),
              _busy
                  ? const Padding(
                    padding: EdgeInsets.all(12),
                    child: SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                  )
                  : Switch(
                    value: _active,
                    activeThumbColor: Colors.white,
                    activeTrackColor: AppColors.success,
                    onChanged: _toggle,
                  ),
            ],
          ),
          InfoLine(
            Icons.directions_car_outlined,
            vehicle is Map ? vehicleLabel(vehicle) : 'No Vehicle',
          ),
          CardActions(
            children: [
              SmallAction(
                label: 'Assign vehicle',
                icon: Icons.directions_car,
                loading: _assigning,
                onPressed: _assign,
              ),
              SmallAction(
                label: 'Edit',
                icon: Icons.edit_outlined,
                onPressed: _edit,
              ),
              if (phone.isNotEmpty)
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  onPressed: () => callNumber(context, phone),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
