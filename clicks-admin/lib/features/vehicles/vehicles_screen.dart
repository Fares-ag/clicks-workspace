import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/components/admin_list_screen.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/filter_chip_bar.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../technicians/media.dart';
import '../technicians/technician_api.dart';
import 'vehicle_api.dart';
import 'vehicle_form_screen.dart';

/// Vehicle Management, as the website: search, the Active/Inactive filter,
/// the status switch, add, edit and view; Vehicle Configuration (makes and
/// models) for full admins.
class VehiclesScreen extends StatefulWidget {
  const VehiclesScreen({super.key});

  @override
  State<VehiclesScreen> createState() => _VehiclesScreenState();
}

class _VehiclesScreenState extends State<VehiclesScreen> {
  int _generation = 0;

  Future<void> _add() async {
    final saved = await openVehicleForm(context);
    if (saved && mounted) setState(() => _generation++);
  }

  @override
  Widget build(BuildContext context) {
    return AdminListScreen(
      key: ValueKey('vehicles:$_generation'),
      title: 'Vehicles',
      endpoint: VehicleApi.vehicles,
      emptyMessage: 'No vehicles found',
      searchHint: 'Plate, VIN or color',
      filterKey: 'status',
      filterOptions: const [
        FilterChipOption(label: 'All', value: ''),
        FilterChipOption(label: 'Active', value: 'Active'),
        FilterChipOption(label: 'Inactive', value: 'Inactive'),
      ],
      headerActions: [
        // Makes and models are admin pages.
        if (AdminRoles.currentIsFullAdmin) ...[
          IconButton.outlined(
            tooltip: 'Vehicle Configuration',
            onPressed: () => Navigator.of(context).pushNamed('/vehicle-makes'),
            icon: const Icon(Icons.settings_outlined, size: 20),
          ),
          const SizedBox(width: AppSpacing.sm),
        ],
        PrimaryButton(
          label: 'Add',
          compact: true,
          icon: const Icon(Icons.add, size: 18, color: Colors.white),
          onPressed: _add,
        ),
      ],
      cardBuilder:
          (context, item, reload) => VehicleCard(
            key: ValueKey('vehicle-${idOf(item)}'),
            vehicle: item,
            reload: reload,
          ),
    );
  }
}

/// A vehicle's picture, or a car icon.
class VehicleThumb extends StatelessWidget {
  const VehicleThumb({super.key, required this.src, this.size = 52});
  final String src;
  final double size;

  @override
  Widget build(BuildContext context) {
    final image = imageFor(src, width: (size * 3).round());
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: AppColors.primaryTint,
        borderRadius: BorderRadius.circular(AppRadii.md),
      ),
      clipBehavior: Clip.antiAlias,
      child:
          image == null
              ? Icon(
                Icons.directions_car,
                color: AppColors.primary,
                size: size * 0.55,
              )
              : Image(
                image: image,
                fit: BoxFit.cover,
                errorBuilder:
                    (_, __, ___) => Icon(
                      Icons.directions_car,
                      color: AppColors.primary,
                      size: size * 0.55,
                    ),
              ),
    );
  }
}

class VehicleCard extends StatefulWidget {
  const VehicleCard({super.key, required this.vehicle, required this.reload});
  final Map<String, dynamic> vehicle;
  final VoidCallback reload;

  @override
  State<VehicleCard> createState() => _VehicleCardState();
}

class _VehicleCardState extends State<VehicleCard> {
  bool? _override;
  bool _busy = false;

  @override
  void didUpdateWidget(covariant VehicleCard old) {
    super.didUpdateWidget(old);
    if (_override != null &&
        (widget.vehicle['isActive'] != false) == _override) {
      _override = null;
    }
  }

  bool get _active => _override ?? (widget.vehicle['isActive'] != false);

  Future<void> _toggle(bool want) async {
    if (_busy) return;
    setState(() => _busy = true);
    // The wanted state, so a retry or a double tap cannot flip it back.
    final res = await DioHelper.patchData(
      url: VehicleApi.toggleActive(idOf(widget.vehicle)),
      data: {'isActive': want},
    );
    if (!mounted) return;
    final ok = reportResult(
      context,
      res,
      failure: "Failed to change the vehicle's status",
    );
    setState(() {
      _busy = false;
      if (ok) _override = want;
    });
    if (ok) widget.reload();
  }

  Future<void> _edit() async {
    final saved = await openVehicleForm(
      context,
      vehicleId: idOf(widget.vehicle),
    );
    if (saved && mounted) widget.reload();
  }

  @override
  Widget build(BuildContext context) {
    final v = widget.vehicle;
    final id = idOf(v);
    final tech = v['assignedTechnician'];
    final techIdValue = tech is Map ? techId(tech) : '';
    return DispatchCard(
      onTap:
          id.isEmpty
              ? null
              : () => Navigator.of(context).pushNamed('/vehicles/$id'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              VehicleThumb(src: txt(v, 'vehicleImage')),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      vehicleTitle(v),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      txt(v, 'plateNumber'),
                      style: AdminTypography.caption.copyWith(
                        color: AppColors.muted,
                      ),
                    ),
                  ],
                ),
              ),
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
            Icons.pin_outlined,
            txt(v, 'vinNumber').isEmpty ? '' : 'VIN ${txt(v, 'vinNumber')}',
          ),
          InfoLine(Icons.power_settings_new, _active ? 'Active' : 'Inactive'),
          if (tech is Map)
            InkWell(
              onTap:
                  techIdValue.isEmpty
                      ? null
                      : () => Navigator.of(
                        context,
                      ).pushNamed('/technicians/$techIdValue'),
              child: InfoLine(
                Icons.engineering_outlined,
                techName(tech),
                color: AppColors.primary,
              ),
            )
          else
            const InfoLine(Icons.engineering_outlined, 'No Technician'),
          CardActions(
            children: [
              SmallAction(
                label: 'Edit',
                icon: Icons.edit_outlined,
                onPressed: _edit,
              ),
              SmallAction(
                label: 'View',
                icon: Icons.visibility_outlined,
                onPressed:
                    id.isEmpty
                        ? null
                        : () =>
                            Navigator.of(context).pushNamed('/vehicles/$id'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
