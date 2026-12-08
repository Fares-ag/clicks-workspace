import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_info_list.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../technicians/media.dart';
import '../technicians/technician_actions.dart';
import '../technicians/technician_api.dart';
import 'vehicle_api.dart';
import 'vehicle_form_screen.dart';
import 'vehicles_screen.dart' show VehicleThumb;

/// Vehicle Details, as the website: the vehicle, its technician (unassign,
/// assign or change), its information and the Estimara (car registration).
class VehicleDetailScreen extends StatefulWidget {
  const VehicleDetailScreen({super.key, required this.vehicleId});
  final String vehicleId;

  @override
  State<VehicleDetailScreen> createState() => _VehicleDetailScreenState();
}

class _VehicleDetailScreenState extends State<VehicleDetailScreen> {
  Map<String, dynamic>? _vehicle;
  bool _loading = true;
  bool _unassigning = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    TechnicianPhotos.ensureLoaded();
    _load();
  }

  Future<void> _load() async {
    final res = await DioHelper.getWithMemory(
      url: VehicleApi.vehicle(widget.vehicleId),
      onData: (d) {
        if (mounted && d is Map && d['vehicle'] is Map) {
          setState(
            () => _vehicle = Map<String, dynamic>.from(d['vehicle'] as Map),
          );
        }
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(res) && _vehicle == null) {
        _error =
            DioHelper.errorMessage(res) ?? 'Error loading vehicle details.';
      }
    });
  }

  Future<void> _edit() async {
    final saved = await openVehicleForm(context, vehicleId: widget.vehicleId);
    if (saved && mounted) await _load();
  }

  Future<void> _unassign() async {
    final ok = await confirmAction(
      context,
      title: 'Unassign Technician',
      message:
          'Are you sure you want to unassign this technician from the vehicle?',
      confirm: 'Unassign',
      danger: true,
    );
    if (!ok || !mounted) return;
    setState(() => _unassigning = true);
    final res = await DioHelper.patchData(
      url: VehicleApi.unassignTechnician(widget.vehicleId),
    );
    if (!mounted) return;
    setState(() => _unassigning = false);
    if (reportResult(
      context,
      res,
      success:
          'The technician has been successfully unassigned from this vehicle.',
      failure: 'Failed to unassign technician',
    )) {
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final v = _vehicle;
    if (v == null) {
      if (_loading) {
        return const Center(child: CircularProgressIndicator(strokeWidth: 2));
      }
      return AdminEmptyState(
        message: _error ?? 'Error loading vehicle details.',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(label: 'Try again', onPressed: _load),
      );
    }
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _load,
      child: ListView(
        padding: kPagePadding,
        children: [
          // The top bar already says "Vehicle Details": no second heading;
          // Active / Inactive sits on the Vehicle card.
          _vehicleCard(v),
          const SizedBox(height: AppSpacing.md),
          _technicianCard(v),
          const SizedBox(height: AppSpacing.md),
          _infoCard(v),
          const SizedBox(height: AppSpacing.md),
          _registrationCard(v),
        ],
      ),
    );
  }

  Widget _title(String text, {Widget? trailing}) => Padding(
    padding: const EdgeInsets.only(bottom: AppSpacing.sm),
    child: Row(
      children: [
        Expanded(child: Text(text, style: AdminTypography.heading)),
        if (trailing != null) trailing,
      ],
    ),
  );

  Widget _vehicleCard(Map v) {
    final image = txt(v, 'vehicleImage');
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _title(
            'Vehicle',
            trailing: Text(
              v['isActive'] == false ? 'Inactive' : 'Active',
              style: AdminTypography.caption.copyWith(
                fontWeight: FontWeight.w700,
                color:
                    v['isActive'] == false
                        ? AppColors.muted
                        : AppColors.success,
              ),
            ),
          ),
          Row(
            children: [
              GestureDetector(
                onTap:
                    image.isEmpty
                        ? null
                        : () => showDocumentViewer(
                          context,
                          title: vehicleTitle(v),
                          src: image,
                        ),
                child: VehicleThumb(src: image, size: 72),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(vehicleTitle(v), style: AdminTypography.heading),
                    Text(
                      txt(v, 'plateNumber'),
                      style: AdminTypography.body.copyWith(
                        color: AppColors.muted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _technicianCard(Map v) {
    final tech = v['assignedTechnician'];
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _title('Assigned Technician'),
          if (tech is Map) ...[
            InkWell(
              onTap:
                  techId(tech).isEmpty
                      ? null
                      : () => Navigator.of(
                        context,
                      ).pushNamed('/technicians/${techId(tech)}'),
              child: Row(
                children: [
                  TechAvatar(technician: tech, size: 48),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          techName(tech),
                          style: AdminTypography.body.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        if (txt(tech, 'email').isNotEmpty)
                          Text(
                            txt(tech, 'email'),
                            style: AdminTypography.caption.copyWith(
                              color: AppColors.muted,
                            ),
                          ),
                        if (txt(tech, 'phone').isNotEmpty)
                          Text(
                            txt(tech, 'phone'),
                            style: AdminTypography.caption.copyWith(
                              color: AppColors.muted,
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            CardActions(
              children: [
                if (txt(tech, 'phone').isNotEmpty)
                  SmallAction(
                    label: 'Call',
                    icon: Icons.call,
                    onPressed: () => callNumber(context, txt(tech, 'phone')),
                  ),
                SmallAction(
                  label: 'Unassign technician',
                  icon: Icons.link_off,
                  loading: _unassigning,
                  onPressed: _unassign,
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            PrimaryButton(
              label: 'Update Assigned Technician',
              onPressed: _edit,
            ),
          ] else ...[
            Text(
              'No technician assigned',
              style: AdminTypography.body.copyWith(color: AppColors.muted),
            ),
            const SizedBox(height: AppSpacing.sm),
            PrimaryButton(label: 'Assign Technician', onPressed: _edit),
          ],
        ],
      ),
    );
  }

  Widget _infoCard(Map v) {
    String or(String s) => s.isEmpty ? 'N/A' : s;
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _title(
            'Vehicle Information',
            trailing: SmallAction(
              label: 'Edit',
              icon: Icons.edit_outlined,
              onPressed: _edit,
            ),
          ),
          AdminInfoList(
            items: [
              AdminInfoItem(label: 'Make', value: or(makeName(v))),
              AdminInfoItem(label: 'Model', value: or(modelName(v))),
              AdminInfoItem(label: 'Year', value: or(txt(v, 'year'))),
              AdminInfoItem(
                label: 'Plate Number',
                value: or(txt(v, 'plateNumber')),
              ),
              AdminInfoItem(
                label: 'VIN Number',
                value: or(txt(v, 'vinNumber')),
              ),
              AdminInfoItem(label: 'Color', value: or(txt(v, 'color'))),
            ],
          ),
        ],
      ),
    );
  }

  Widget _document(String label, String name, String src) {
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            label,
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: 4),
          src.isEmpty
              ? Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.selection,
                  borderRadius: BorderRadius.circular(AppRadii.md),
                ),
                child: Text(
                  'No document uploaded',
                  style: AdminTypography.caption,
                ),
              )
              : Material(
                color: AppColors.primaryTint,
                borderRadius: BorderRadius.circular(AppRadii.md),
                child: InkWell(
                  borderRadius: BorderRadius.circular(AppRadii.md),
                  onTap:
                      () => showDocumentViewer(context, title: name, src: src),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.image_outlined,
                          color: AppColors.primary,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(name, style: AdminTypography.body),
                        ),
                        Text(
                          'Tap to view',
                          style: AdminTypography.caption.copyWith(
                            color: AppColors.primary,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
        ],
      ),
    );
  }

  Widget _registrationCard(Map v) {
    final raw = v['estimaraExpiration'];
    final has = dayOf(raw).isNotEmpty;
    final valid = stillValid(raw);
    return AdminCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _title('Car Registration'),
          _document(
            'Car Registration (Estimara Front)',
            'Estimara Front',
            txt(v, 'estimaraFront'),
          ),
          _document(
            'Car Registration (Estimara Back)',
            'Estimara Back',
            txt(v, 'estimaraBack'),
          ),
          Row(
            children: [
              Text('Valid until ', style: AdminTypography.caption),
              Text(
                has ? QatarDate.formatDay(raw) : 'Not set',
                style: AdminTypography.caption.copyWith(
                  fontWeight: FontWeight.w700,
                  color:
                      !has
                          ? AppColors.muted
                          : (valid ? AppColors.success : AppColors.danger),
                ),
              ),
              const Spacer(),
              TextButton(
                onPressed: _edit,
                child: const Text('Update Document'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
