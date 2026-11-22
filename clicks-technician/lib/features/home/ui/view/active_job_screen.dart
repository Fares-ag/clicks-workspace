import 'package:clicks_technician/core/config/job_fulfill_status.dart';
import 'package:clicks_technician/core/constants/job_status_labels.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/components/vehicle_make_model_fields.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/maps_launcher.dart';
import 'package:clicks_technician/core/helper/phone_launcher.dart';
import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/colors_manager.dart';
import 'package:clicks_technician/core/theme/text_styles.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/complete_job_sheet.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/collect_payment_sheet.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/job_price_field.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/live_job_map.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/waiting_job_strip.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/notifications_popup.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Uber-style map-first Active Job screen.
class ActiveJobScreen extends StatefulWidget {
  const ActiveJobScreen({super.key, required this.cubit});

  final HomeCubit cubit;

  @override
  State<ActiveJobScreen> createState() => _ActiveJobScreenState();
}

class _SheetSizes {
  const _SheetSizes({
    required this.initial,
    required this.min,
    required this.max,
  });

  final double initial;
  final double min;
  final double max;
}

_SheetSizes _sheetSizesFor(String status) {
  switch (status) {
    case 'en_route':
      // Map-first while navigating, but tall enough to show "I've Arrived":
      // at 0.20 the button was below the fold.
      return const _SheetSizes(initial: 0.36, min: 0.18, max: 0.78);
    case 'accepted':
      return const _SheetSizes(initial: 0.34, min: 0.22, max: 0.78);
    case 'arrived':
    case 'in_progress':
      // Price box and the action button both in view without dragging.
      return const _SheetSizes(initial: 0.50, min: 0.22, max: 0.78);
    default:
      return const _SheetSizes(initial: 0.34, min: 0.22, max: 0.78);
  }
}

class _ActiveJobScreenState extends State<ActiveJobScreen> {
  final DraggableScrollableController _sheetController =
      DraggableScrollableController();
  String? _lastStatus;

  /// A price typed but not saved yet; Start Job and Collect Payment save it.
  final PriceDraftController _priceDraft = PriceDraftController();

  HomeCubit get cubit => widget.cubit;

  bool get _canEditPrice {
    final status = cubit.jobStatus;
    final paid = cubit.activeJob?['payment_status']?.toString() == 'paid';
    return (status == 'arrived' || status == 'in_progress') && !paid;
  }

  Future<String?> _savePrice(double price) async {
    final ok = await cubit.updateJobDetails({'price': price});
    if (ok) return null;
    return cubit.lastActionError ??
        'Could not update the price. Check your connection and try again.';
  }

  /// The job this screen was opened for. If that job leaves the technician's
  /// list (cancelled, reassigned, closed by the office) the screen closes.
  /// It used to carry on with whatever job the app picked next, under a new
  /// customer name and price, with no word about the change.
  String? _pinnedJobId;
  bool _closing = false;

  void _closeIfJobGone() {
    if (_closing || !mounted) return;
    if (cubit.jobId == _pinnedJobId) return;
    // The technician completed it: the Complete screen says so, then closes
    // both screens.
    if (cubit.lastCompletedJobId == _pinnedJobId) return;
    _closing = true;
    // Also closes any sheet, dialog or the Complete screen opened from here.
    // The shell then explains what happened.
    Navigator.of(context).popUntil((route) => route.isFirst);
  }

  @override
  void initState() {
    super.initState();
    _pinnedJobId = cubit.jobId;
    _lastStatus = cubit.jobStatus;
    if (cubit.jobStatus == 'en_route') {
      WidgetsBinding.instance.addPostFrameCallback((_) => _collapseIfEnRoute());
    }
  }

  @override
  void didUpdateWidget(ActiveJobScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    _collapseIfEnRoute();
  }

  void _collapseIfEnRoute() {
    final status = cubit.jobStatus;
    if (status == 'en_route' && _lastStatus != 'en_route') {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || !_sheetController.isAttached) return;
        _sheetController.animateTo(
          _sheetSizesFor(status).initial,
          duration: const Duration(milliseconds: 320),
          curve: Curves.easeOutCubic,
        );
      });
    }
    _lastStatus = status;
  }

  @override
  void dispose() {
    _sheetController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // This screen is pushed as its own route (openActiveJobScreen), so no
    // parent BlocConsumer rebuilds it any more. Subscribe to the cubit here or
    // every action (Start En Route, Arrived, Start Job, payment, complete)
    // succeeds on the API but the sheet keeps showing the previous status.
    return BlocConsumer<HomeCubit, HomeState>(
      bloc: cubit,
      listener: (context, state) {
        if (state is HomeLoaded) {
          _closeIfJobGone();
          _collapseIfEnRoute();
        }
      },
      builder: (context, _) {
        // GPS ticks update the van and the start-distance label without
        // rebuilding Home or the shell.
        return ValueListenableBuilder<int>(
          valueListenable: cubit.locationUiTick,
          builder: (context, _, __) => _buildScreen(context),
        );
      },
    );
  }

  Widget _buildScreen(BuildContext context) {
    if (cubit.jobId != _pinnedJobId) {
      // The job is gone and this screen is on its way out.
      return const Scaffold(backgroundColor: Color(0xFFE8EEF2));
    }
    final status = cubit.jobStatus;
    final unpaid = cubit.activeJob?['payment_status'] != 'paid';
    final title = switch (status) {
      'arrived' => 'You have Arrived!',
      'in_progress' => unpaid ? 'Collect Payment' : 'Job In Progress',
      'completed' => unpaid ? 'Collect Payment' : 'Job Completed',
      'en_route' => JobStatusLabels.labelFor('en_route'),
      _ => 'Active Job',
    };
    final media = MediaQuery.of(context);
    final sizes = _sheetSizesFor(status);
    final bottomPad = (media.size.height * sizes.initial).clamp(140.0, 280.0);
    final compactEnRoute = status == 'en_route';

    return Scaffold(
      backgroundColor: const Color(0xFFE8EEF2),
      body: Stack(
        fit: StackFit.expand,
        children: [
          LiveJobMap(
            jobId: cubit.jobId,
            locationLabel: cubit.jobLocation,
            techLat: cubit.lastLatitude,
            techLng: cubit.lastLongitude,
            bottomPadding: bottomPad,
          ),
          // Pinned to the top. Unpositioned in this Stack it filled the screen
          // and its row sat in the middle of the map.
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: SafeArea(
            bottom: false,
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: 12.w, vertical: 8.h),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
              Row(
                children: [
                  if (Navigator.canPop(context))
                    InkWell(
                      onTap: () => Navigator.of(context).pop(),
                      borderRadius: BorderRadius.circular(999),
                      child: Container(
                        padding: EdgeInsets.all(10.w),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          shape: BoxShape.circle,
                          boxShadow: [
                            BoxShadow(
                              color: Colors.black.withValues(alpha: 0.08),
                              blurRadius: 8,
                            ),
                          ],
                        ),
                        child: Icon(Icons.arrow_back_rounded, size: 20.sp),
                      ),
                    ),
                  if (Navigator.canPop(context)) SizedBox(width: 8.w),
                  Container(
                    padding:
                        EdgeInsets.symmetric(horizontal: 12.w, vertical: 8.h),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(999),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withValues(alpha: 0.08),
                          blurRadius: 8,
                        ),
                      ],
                    ),
                    child: Text(
                      JobDisplay.statusLabel(status),
                      style: TextStyles.font12RegularGrey.copyWith(
                        color: ColorsManager.mainColor,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const Spacer(),
                  InkWell(
                    onTap: () async {
                      await showNotificationsPopup(context);
                      if (context.mounted) {
                        context.read<HomeCubit>().fetchHomeMeta();
                      }
                    },
                    borderRadius: BorderRadius.circular(999),
                    child: Container(
                      padding: EdgeInsets.all(10.w),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        shape: BoxShape.circle,
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.08),
                            blurRadius: 8,
                          ),
                        ],
                      ),
                      child: Icon(Icons.notifications_none_rounded, size: 20.sp),
                    ),
                  ),
                ],
              ),
                  SizedBox(height: 8.h),
                  WaitingJobStrip(cubit: cubit),
                ],
              ),
            ),
          ),
          ),
          DraggableScrollableSheet(
            controller: _sheetController,
            initialChildSize: sizes.initial,
            minChildSize: sizes.min,
            maxChildSize: sizes.max,
            snap: true,
            snapSizes: compactEnRoute
                ? [sizes.min, 0.42, sizes.max]
                : [sizes.min, sizes.initial, sizes.max],
            builder: (context, scrollController) {
              return Container(
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius:
                      BorderRadius.vertical(top: Radius.circular(22.r)),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.16),
                      blurRadius: 24,
                      offset: const Offset(0, -4),
                    ),
                  ],
                ),
                child: ListView(
                  controller: scrollController,
                  padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 20.h),
                  children: [
                    Center(
                      child: Container(
                        width: 40.w,
                        height: 4.h,
                        margin: EdgeInsets.only(bottom: 12.h),
                        decoration: BoxDecoration(
                          color: const Color(0xFFD0D5DD),
                          borderRadius: BorderRadius.circular(999),
                        ),
                      ),
                    ),
                    Text(
                      title,
                      style: TextStyles.font16RegularBlack.copyWith(
                        fontWeight: FontWeight.bold,
                        fontSize: 20.sp,
                      ),
                    ),
                    SizedBox(height: 4.h),
                    Text(
                      cubit.customerName,
                      style: TextStyles.font14RegularGrey.copyWith(
                        color: const Color(0xFF344054),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (cubit.customerPhone.isNotEmpty) ...[
                      SizedBox(height: 2.h),
                      Text(
                        cubit.customerPhone,
                        style: TextStyles.font12RegularGrey,
                      ),
                    ],
                    SizedBox(height: 16.h),
                    JobPriceField(
                      // One box per job: a draft never carries to another job.
                      key: ValueKey('price-${cubit.jobId}'),
                      savedPrice: cubit.jobPrice,
                      canEdit: _canEditPrice,
                      draft: _priceDraft,
                      onSave: _savePrice,
                      onNotice: (message, {required isError}) => isError
                          ? AppSnackBars.errorSnackBar(message)
                          : AppSnackBars.successSnackBar(message),
                    ),
                    SizedBox(height: 14.h),
                    _Actions(cubit: cubit, priceDraft: _priceDraft),
                    SizedBox(height: 10.h),
                    _HoldRequestPanel(cubit: cubit),
                    if (compactEnRoute) ...[
                      SizedBox(height: 10.h),
                      Text(
                        'Swipe up for job details',
                        textAlign: TextAlign.center,
                        style: TextStyles.font12RegularGrey.copyWith(
                          color: const Color(0xFF98A2B3),
                        ),
                      ),
                    ],
                    SizedBox(height: 16.h),
                    Text(
                      'Job details',
                      style: TextStyles.font12RegularGrey.copyWith(
                        fontWeight: FontWeight.w700,
                        color: const Color(0xFF667085),
                      ),
                    ),
                    SizedBox(height: 8.h),
                    _ClientBlock(cubit: cubit),
                    SizedBox(height: 10.h),
                    _VehicleBlock(cubit: cubit),
                    SizedBox(height: 10.h),
                    _LocationBlock(cubit: cubit),
                  ],
                ),
              );
            },
          ),
        ],
      ),
    );
  }
}

class _ClientBlock extends StatelessWidget {
  const _ClientBlock({required this.cubit});
  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    return _InfoCard(
      title: 'Client',
      onEdit: () => _showClientSheet(context),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(cubit.customerName,
              style: TextStyles.font14RegularGrey
                  .copyWith(color: Colors.black87, fontWeight: FontWeight.w600)),
          if (cubit.customerPhone.isNotEmpty) ...[
            SizedBox(height: 4.h),
            InkWell(
              onTap: () async {
                final ok = await launchTel(cubit.customerPhone);
                if (!ok) {
                  AppSnackBars.errorSnackBar('Could not open dialer');
                }
              },
              child: Row(
                children: [
                  Icon(Icons.phone_outlined,
                      size: 16.sp, color: ColorsManager.mainColor),
                  SizedBox(width: 6.w),
                  Text(
                    cubit.customerPhone,
                    style: TextStyles.font14RegularGrey.copyWith(
                      color: ColorsManager.mainColor,
                      decoration: TextDecoration.underline,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  void _showClientSheet(BuildContext context) {
    final canEdit =
        cubit.jobStatus == 'arrived' || cubit.jobStatus == 'in_progress';
    final nameCtrl = TextEditingController(text: cubit.customerName);
    final phoneCtrl = TextEditingController(text: cubit.customerPhone);
    final issueCtrl = TextEditingController(text: cubit.jobIssue);
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: EdgeInsets.fromLTRB(
              20.w, 20.h, 20.w, MediaQuery.of(ctx).viewInsets.bottom + 20.h),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Client details',
                  style: TextStyles.font16RegularBlack
                      .copyWith(fontWeight: FontWeight.bold)),
              SizedBox(height: 16.h),
              if (!canEdit) ...[
                Text('Name: ${cubit.customerName}',
                    style: TextStyles.font14RegularGrey
                        .copyWith(color: Colors.black87)),
                SizedBox(height: 8.h),
                Text('Phone: ${cubit.customerPhone}',
                    style: TextStyles.font14RegularGrey
                        .copyWith(color: Colors.black87)),
                SizedBox(height: 8.h),
                Text('Issue: ${cubit.jobIssue}',
                    style: TextStyles.font14RegularGrey
                        .copyWith(color: Colors.black87)),
                SizedBox(height: 12.h),
                Text('Editable after you arrive',
                    style: TextStyles.font12RegularGrey),
              ] else ...[
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(labelText: 'Name'),
                ),
                SizedBox(height: 8.h),
                TextField(
                  controller: phoneCtrl,
                  decoration: const InputDecoration(labelText: 'Phone'),
                ),
                SizedBox(height: 8.h),
                TextField(
                  controller: issueCtrl,
                  decoration: const InputDecoration(labelText: 'Issue'),
                  maxLines: 2,
                ),
                SizedBox(height: 12.h),
                AppButton(
                  onPressed: () async {
                    final ok = await cubit.updateJobDetails({
                      'clientName': nameCtrl.text.trim(),
                      'clientMobileNumber': phoneCtrl.text.trim(),
                      'issue': issueCtrl.text.trim(),
                    });
                    if (!ok) {
                      // Stay open: closing here threw away what was typed.
                      AppSnackBars.errorSnackBar(
                        cubit.lastActionError ??
                            'Could not save. Check your connection and try again.',
                      );
                      return;
                    }
                    if (ctx.mounted) Navigator.pop(ctx);
                    if (cubit.signatureClearedBanner) {
                      // ignore: use_build_context_synchronously
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: Text(
                            'Customer must sign again after job edits',
                          ),
                        ),
                      );
                    }
                  },
                  label: 'Save',
                  margin: 0,
                  bgColor: ColorsManager.mainColor,
                  textColor: Colors.white,
                  height: 44.h,
                  radius: 10.r,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _VehicleBlock extends StatelessWidget {
  const _VehicleBlock({required this.cubit});
  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    final job = cubit.activeJob ?? <String, dynamic>{};
    return _InfoCard(
      title: 'Vehicle',
      onEdit: () => _showVehicleSheet(context, job),
      child: Text(
        JobDisplay.vehicleLine(job),
        style: TextStyles.font14RegularGrey
            .copyWith(color: Colors.black87, fontWeight: FontWeight.w500),
      ),
    );
  }

  void _showVehicleSheet(BuildContext context, Map<String, dynamic> job) {
    final canEdit =
        cubit.jobStatus == 'arrived' || cubit.jobStatus == 'in_progress';
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
      ),
      builder: (ctx) => _VehicleEditSheet(
        cubit: cubit,
        job: job,
        canEdit: canEdit,
      ),
    );
  }
}

class _VehicleEditSheet extends StatefulWidget {
  const _VehicleEditSheet({
    required this.cubit,
    required this.job,
    required this.canEdit,
  });

  final HomeCubit cubit;
  final Map<String, dynamic> job;
  final bool canEdit;

  @override
  State<_VehicleEditSheet> createState() => _VehicleEditSheetState();
}

class _VehicleEditSheetState extends State<_VehicleEditSheet> {
  final _vehicleKey = GlobalKey<VehicleMakeModelFieldsState>();
  final _makeCtrl = TextEditingController();
  final _modelCtrl = TextEditingController();
  final _yearCtrl = TextEditingController();
  final _plateCtrl = TextEditingController();
  final _vinCtrl = TextEditingController();
  bool _useCatalog = true;

  @override
  void initState() {
    super.initState();
    final job = widget.job;
    _makeCtrl.text = (job['vehicleMake'] ?? '').toString();
    _modelCtrl.text = (job['vehicleModel'] ?? '').toString();
    _yearCtrl.text = job['vehicleYear']?.toString() ?? '';
    _plateCtrl.text = (job['licensePlate'] ?? '').toString();
    _vinCtrl.text = (job['vinNumber'] ?? '').toString();
  }

  @override
  void dispose() {
    _makeCtrl.dispose();
    _modelCtrl.dispose();
    _yearCtrl.dispose();
    _plateCtrl.dispose();
    _vinCtrl.dispose();
    super.dispose();
  }

  InputDecoration _deco(String label) => InputDecoration(labelText: label);

  Future<void> _save() async {
    final vs = _vehicleKey.currentState;
    final make = _useCatalog && vs != null ? vs.make : _makeCtrl.text.trim();
    final model = _useCatalog && vs != null ? vs.model : _modelCtrl.text.trim();
    if (make.isEmpty || model.isEmpty) {
      AppSnackBars.errorSnackBar('Select make and model');
      return;
    }

    final ok = await widget.cubit.updateJobDetails({
      'vehicleMake': make,
      'vehicleModel': model,
      if (_yearCtrl.text.trim().isNotEmpty)
        'vehicleYear': int.tryParse(_yearCtrl.text.trim()),
      'licensePlate': _plateCtrl.text.trim(),
      'vinNumber': _vinCtrl.text.trim(),
    });
    if (!mounted) return;
    if (!ok) {
      // Stay open: closing here threw away what was typed.
      AppSnackBars.errorSnackBar(
        widget.cubit.lastActionError ??
            'Could not save. Check your connection and try again.',
      );
      return;
    }
    Navigator.pop(context);
    if (widget.cubit.signatureClearedBanner) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Customer must sign again after job edits')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final job = widget.job;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          20.w,
          20.h,
          20.w,
          MediaQuery.of(context).viewInsets.bottom + 20.h,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Vehicle details',
              style: TextStyles.font16RegularBlack
                  .copyWith(fontWeight: FontWeight.bold),
            ),
            SizedBox(height: 16.h),
            if (!widget.canEdit) ...[
              Text(
                JobDisplay.vehicleLine(job),
                style: TextStyles.font14RegularGrey.copyWith(color: Colors.black87),
              ),
              SizedBox(height: 12.h),
              Text('Editable after you arrive', style: TextStyles.font12RegularGrey),
            ] else ...[
              VehicleMakeModelFields(
                key: _vehicleKey,
                initialMake: (job['vehicleMake'] ?? '').toString(),
                initialModel: (job['vehicleModel'] ?? '').toString(),
                onCatalogReady: (ok) => setState(() => _useCatalog = ok),
              ),
              if (!_useCatalog)
                VehicleMakeModelTextFields(
                  makeController: _makeCtrl,
                  modelController: _modelCtrl,
                ),
              TextField(
                controller: _yearCtrl,
                decoration: _deco('Year'),
                keyboardType: TextInputType.number,
              ),
              SizedBox(height: 12.h),
              TextField(
                controller: _plateCtrl,
                decoration: _deco('Plate'),
              ),
              SizedBox(height: 12.h),
              TextField(
                controller: _vinCtrl,
                decoration: _deco('VIN'),
              ),
              SizedBox(height: 12.h),
              AppButton(
                onPressed: _save,
                label: 'Save',
                margin: 0,
                bgColor: ColorsManager.mainColor,
                textColor: Colors.white,
                height: 44.h,
                radius: 10.r,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _LocationBlock extends StatelessWidget {
  const _LocationBlock({required this.cubit});
  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    return _InfoCard(
      title: 'Location',
      trailing: TextButton.icon(
        onPressed: () async {
          final coords = cubit.jobLatLng();
          final ok = await openJobLocationInMaps(
            cubit.jobLocation,
            lat: coords?.lat,
            lng: coords?.lng,
          );
          if (!ok) AppSnackBars.errorSnackBar('Could not open maps');
        },
        icon: Icon(Icons.navigation_outlined,
            size: 16.sp, color: ColorsManager.mainColor),
        label: Text('Navigate',
            style: TextStyles.font12RegularGrey
                .copyWith(color: ColorsManager.mainColor)),
      ),
      child: Text(
        cubit.jobLocation,
        style: TextStyles.font14RegularGrey.copyWith(color: Colors.black87),
      ),
    );
  }
}

class _HoldRequestPanel extends StatefulWidget {
  const _HoldRequestPanel({required this.cubit});

  final HomeCubit cubit;

  @override
  State<_HoldRequestPanel> createState() => _HoldRequestPanelState();
}

class _HoldRequestPanelState extends State<_HoldRequestPanel> {
  bool _submitting = false;

  HomeCubit get cubit => widget.cubit;

  Future<void> _submitRequest() async {
    final reason = await showDialog<String>(
      context: context,
      builder: (_) => const HoldReasonDialog(),
    );
    if (reason == null || reason.isEmpty || !mounted) return;

    setState(() => _submitting = true);
    final ok = await cubit.requestJobHold(reason);
    if (!mounted) return;
    setState(() => _submitting = false);
    if (ok) {
      AppSnackBars.successSnackBar('Hold request sent to dispatch');
    } else {
      AppSnackBars.errorSnackBar(
        cubit.lastActionError ?? 'Could not submit hold request',
      );
    }
  }

  Future<void> _cancelRequest() async {
    setState(() => _submitting = true);
    final ok = await cubit.cancelHoldRequest();
    if (!mounted) return;
    setState(() => _submitting = false);
    if (ok) {
      AppSnackBars.successSnackBar('Hold request cancelled');
    } else {
      AppSnackBars.errorSnackBar(
        cubit.lastActionError ?? 'Could not cancel hold request',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    if (cubit.jobStatus == 'on_hold') {
      final reason = cubit.activeJob?['hold_reason']?.toString() ?? '';
      return Container(
        width: double.infinity,
        padding: EdgeInsets.all(12.w),
        decoration: BoxDecoration(
          color: const Color(0xFFFFF7ED),
          borderRadius: BorderRadius.circular(10.r),
          border: Border.all(color: const Color(0xFFFDB022)),
        ),
        child: Text(
          reason.isEmpty
              ? 'This job is on hold. Contact dispatch to resume.'
              : 'On hold: $reason',
          style: TextStyles.font12RegularGrey.copyWith(
            color: const Color(0xFFB54708),
          ),
        ),
      );
    }

    final holdStatus = cubit.holdRequestStatus;
    if (holdStatus == 'pending') {
      final reason = cubit.holdRequest?['reason']?.toString() ?? '';
      return Container(
        width: double.infinity,
        padding: EdgeInsets.all(12.w),
        decoration: BoxDecoration(
          color: const Color(0xFFEFF8FF),
          borderRadius: BorderRadius.circular(10.r),
          border: Border.all(color: const Color(0xFF84CAFF)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Hold requested — waiting for dispatch approval',
              style: TextStyles.font12RegularGrey.copyWith(
                fontWeight: FontWeight.w700,
                color: const Color(0xFF175CD3),
              ),
            ),
            if (reason.isNotEmpty) ...[
              SizedBox(height: 6.h),
              Text(reason, style: TextStyles.font12RegularGrey),
            ],
            SizedBox(height: 8.h),
            TextButton(
              onPressed: _submitting ? null : _cancelRequest,
              child: const Text('Cancel request'),
            ),
          ],
        ),
      );
    }

    if (holdStatus == 'rejected') {
      final note = cubit.holdRequest?['decision_note']?.toString() ?? '';
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            width: double.infinity,
            padding: EdgeInsets.all(12.w),
            decoration: BoxDecoration(
              color: const Color(0xFFFEF3F2),
              borderRadius: BorderRadius.circular(10.r),
              border: Border.all(color: const Color(0xFFFDA29B)),
            ),
            child: Text(
              note.isEmpty
                  ? 'Dispatch declined your hold request.'
                  : 'Hold request declined: $note',
              style: TextStyles.font12RegularGrey.copyWith(
                color: const Color(0xFFB42318),
              ),
            ),
          ),
          if (cubit.canRequestHold) ...[
            SizedBox(height: 8.h),
            AppButton(
              isLoading: _submitting,
              onPressed: _submitting ? null : _submitRequest,
              label: 'Request hold again',
              margin: 0,
              width: double.infinity,
              bgColor: Colors.white,
              textColor: ColorsManager.mainColor,
              borderColor: ColorsManager.mainColor,
              height: 44.h,
              radius: 10.r,
            ),
          ],
        ],
      );
    }

    if (!cubit.canRequestHold) return const SizedBox.shrink();

    return AppButton(
      isLoading: _submitting,
      onPressed: _submitting ? null : _submitRequest,
      label: 'Request hold',
      margin: 0,
      width: double.infinity,
      bgColor: Colors.white,
      textColor: ColorsManager.mainColor,
      borderColor: ColorsManager.mainColor,
      height: 44.h,
      radius: 10.r,
    );
  }
}

class _InfoCard extends StatelessWidget {
  const _InfoCard({
    required this.title,
    required this.child,
    this.onEdit,
    this.trailing,
  });

  final String title;
  final Widget child;
  final VoidCallback? onEdit;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: EdgeInsets.all(12.w),
      decoration: BoxDecoration(
        color: ColorsManager.scaffoldColor,
        borderRadius: BorderRadius.circular(12.r),
        border: Border.all(color: ColorsManager.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: TextStyles.font12RegularGrey
                      .copyWith(fontWeight: FontWeight.w600),
                ),
              ),
              if (trailing != null) trailing!,
              if (onEdit != null)
                IconButton(
                  onPressed: onEdit,
                  icon: Icon(Icons.edit_outlined,
                      size: 18.sp, color: ColorsManager.mainColor),
                  visualDensity: VisualDensity.compact,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(),
                ),
            ],
          ),
          SizedBox(height: 6.h),
          child,
        ],
      ),
    );
  }
}

class _Actions extends StatelessWidget {
  const _Actions({required this.cubit, required this.priceDraft});
  final HomeCubit cubit;
  final PriceDraftController priceDraft;

  @override
  Widget build(BuildContext context) {
    return _primaryAction(context);
  }

  Widget _primaryAction(BuildContext context) {
    switch (cubit.jobStatus) {
      case 'assigned':
        return AppButton(
          isLoading: cubit.isLoadingAction,
          onPressed: cubit.isLoadingAction ? null : cubit.acceptJob,
          label: 'Accept Job',
          margin: 0,
          width: double.infinity,
          bgColor: ColorsManager.mainColor,
          textColor: Colors.white,
          height: 48.h,
          radius: 10.r,
        );
      case 'accepted':
        return AppButton(
          isLoading: cubit.isLoadingAction,
          onPressed: cubit.isLoadingAction ? null : cubit.startEnRoute,
          label: 'Start En Route',
          margin: 0,
          width: double.infinity,
          bgColor: ColorsManager.mainColor,
          textColor: Colors.white,
          height: 48.h,
          radius: 10.r,
        );
      case 'en_route':
        return AppButton(
          isLoading: cubit.isLoadingAction,
          onPressed: cubit.isLoadingAction ? null : cubit.markArrived,
          label: "I've Arrived",
          margin: 0,
          width: double.infinity,
          bgColor: ColorsManager.mainColor,
          textColor: Colors.white,
          height: 48.h,
          radius: 10.r,
        );
      case 'arrived':
        final near = cubit.canStartJob;
        final ownJob = cubit.isOwnCreatedJob;
        final dist = cubit.distanceToJobMeters;
        final distLabel = ownJob
            ? 'Ready to start (GPS not required for your job)'
            : dist == null
                ? 'Waiting for GPS…'
                : near
                    ? 'You are near the job location'
                    : 'Move within ${HomeCubit.startMaxMeters.toInt()}m to start (${dist.round()}m away)';
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              distLabel,
              textAlign: TextAlign.center,
              style: TextStyles.font12RegularGrey.copyWith(
                color: near ? const Color(0xFF12B76A) : ColorsManager.greyColor,
              ),
            ),
            SizedBox(height: 8.h),
            AppButton(
              isLoading: cubit.isLoadingAction || cubit.isLocating,
              onPressed: cubit.isLoadingAction || cubit.isLocating || !near
                  ? null
                  : () async {
                      // A typed price is saved first, never dropped.
                      if (!await priceDraft.flush()) return;
                      await cubit.startJob();
                      if (!context.mounted) return;
                      if (cubit.lastActionError != null) {
                        AppSnackBars.errorSnackBar(cubit.lastActionError!);
                      }
                    },
              label: 'Start Job',
              margin: 0,
              width: double.infinity,
              bgColor: ColorsManager.mainColor,
              textColor: Colors.white,
              height: 48.h,
              radius: 10.r,
            ),
          ],
        );
      case 'in_progress':
        final paid = cubit.activeJob?['payment_status'] == 'paid';
        if (!paid) {
          return AppButton(
            isLoading: cubit.isLoadingAction,
            onPressed: cubit.isLoadingAction
                ? null
                : () async {
                    // Collect what is on screen: save a typed price first.
                    if (!await priceDraft.flush()) return;
                    if (!context.mounted) return;
                    _showPayment(context);
                  },
            label: 'Collect Payment',
            margin: 0,
            width: double.infinity,
            bgColor: ColorsManager.mainColor,
            textColor: Colors.white,
            height: 48.h,
            radius: 10.r,
          );
        }
        return AppButton(
          isLoading: cubit.isLoadingAction,
          onPressed: cubit.isLoadingAction
              ? null
              : () => _openComplete(context),
          label: 'Complete Job',
          margin: 0,
          width: double.infinity,
          bgColor: ColorsManager.mainColor,
          textColor: Colors.white,
          height: 48.h,
          radius: 10.r,
        );
      case 'completed':
        if (cubit.activeJob?['payment_status'] != 'paid') {
          // The office completed the job before payment was recorded. The
          // server accepts the payment; this screen used to offer no button,
          // and "Continue to payment" in Activity led back to it.
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'The office closed this job. Record the payment to finish it.',
                textAlign: TextAlign.center,
                style: TextStyles.font12RegularGrey,
              ),
              SizedBox(height: 8.h),
              AppButton(
                isLoading: cubit.isLoadingAction,
                onPressed:
                    cubit.isLoadingAction ? null : () => _showPayment(context),
                label: 'Collect Payment',
                margin: 0,
                width: double.infinity,
                bgColor: ColorsManager.mainColor,
                textColor: Colors.white,
                height: 48.h,
                radius: 10.r,
              ),
            ],
          );
        }
        return Text(
          'Job completed',
          style: TextStyles.font14RegularGrey,
          textAlign: TextAlign.center,
        );
      case 'on_hold':
        return Text(
          'On hold — contact dispatch to resume',
          style: TextStyles.font14RegularGrey,
          textAlign: TextAlign.center,
        );
      default:
        return const SizedBox.shrink();
    }
  }

  void _openComplete(BuildContext context) {
    if (cubit.activeJob?['payment_status']?.toString() != 'paid') {
      AppSnackBars.errorSnackBar(
        'Collect payment before completing the job',
      );
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => BlocProvider.value(
          value: cubit,
          child: BeginTasksScreen(cubit: cubit),
        ),
      ),
    );
  }

  void _showPayment(BuildContext context) {
    // job.price alone drops the distance / night / repairs fees, but the receipt
    // the server issues on confirmPayment uses the computed total — collect that
    // same number. fetchJobTotal falls back to job.price if the call fails.
    showCollectPaymentSheet(
      context,
      total: cubit.fetchJobTotal(),
      onConfirm: (method, {required cancelCard}) => cubit.confirmPayment(
        paymentMethod: method,
        cancelCard: cancelCard,
      ),
      onRecheck: cubit.recheckCardPayment,
    );
  }
}

/// Asks why the job should go on hold. It owns its text box, so the box is
/// thrown away only after the dialog has finished closing: disposing it as
/// soon as the dialog returned (as before) broke the closing animation.
class HoldReasonDialog extends StatefulWidget {
  const HoldReasonDialog({super.key});

  @override
  State<HoldReasonDialog> createState() => _HoldReasonDialogState();
}

class _HoldReasonDialogState extends State<HoldReasonDialog> {
  final _reason = TextEditingController();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(SanadRadius.field.r),
      borderSide: const BorderSide(color: SanadColors.fieldLine),
    );
    return AlertDialog(
      title: const Text('Request hold'),
      content: TextField(
        controller: _reason,
        maxLines: 4,
        style: TextStyle(fontFamily: 'Poppins', fontSize: 14.sp),
        decoration: InputDecoration(
          hintText: 'Why should this job be put on hold?',
          hintStyle: TextStyle(
            fontFamily: 'Poppins',
            fontSize: 14.sp,
            color: SanadColors.faint,
          ),
          border: border,
          enabledBorder: border,
          focusedBorder: border.copyWith(
            borderSide: const BorderSide(color: SanadColors.red, width: 1.2),
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            final text = _reason.text.trim();
            if (text.isEmpty) return;
            Navigator.pop(context, text);
          },
          child: const Text('Submit'),
        ),
      ],
    );
  }
}
