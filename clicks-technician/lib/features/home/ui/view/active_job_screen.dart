import 'package:clicks_technician/core/config/job_reveal.dart';
import 'package:clicks_technician/core/constants/job_status_labels.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/components/vehicle_make_model_fields.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/maps_launcher.dart';
import 'package:clicks_technician/core/helper/phone_launcher.dart';
import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/complete_job_sheet.dart';
import 'package:clicks_technician/features/home/ui/view/job_display.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/collect_payment_sheet.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/job_eta_line.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/job_price_field.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/live_job_map.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/waiting_job_strip.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/notifications_popup.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_form_screen.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_parts.dart'
    show moneyIcon;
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

  /// The same heights raised by [fraction] of the screen. The sheet runs to
  /// the bottom edge, under the phone's gesture bar, so each height is
  /// measured from above that bar.
  _SheetSizes liftedBy(double fraction) => _SheetSizes(
        initial: (initial + fraction).clamp(0.0, max),
        min: (min + fraction).clamp(0.0, max),
        max: max,
      );
}

_SheetSizes _sheetSizesFor(String status) {
  switch (status) {
    case 'en_route':
      // Map-first while navigating, but tall enough to show the price and
      // how far the customer is: at 0.20 they were below the fold.
      return const _SheetSizes(initial: 0.43, min: 0.18, max: 0.78);
    case 'accepted':
      // The price line and Start En Route both in view.
      return const _SheetSizes(initial: 0.38, min: 0.22, max: 0.78);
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

  /// From the arrival on (and for a job held or closed after it): the
  /// price box. Before that the price is one read-only line.
  bool get _atCustomer {
    final status = cubit.jobStatus;
    return status != 'accepted' && status != 'en_route';
  }

  Future<String?> _savePrice(double price) async {
    final ok = await cubit.updateJobDetails({'price': price});
    if (ok) return null;
    return cubit.lastActionError ??
        t('Could not update the price. Check your connection and try again.');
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

  /// The app marked the arrival because the phone reached the customer's
  /// place: say so once, so the new stage is not a surprise.
  void _sayIfArrivedByGps() {
    if (cubit.autoArrivedJobId == null) return;
    if (cubit.autoArrivedJobId != _pinnedJobId) return;
    cubit.autoArrivedJobId = null;
    AppSnackBars.successSnackBar(t("You've arrived. Marked by GPS."));
  }

  @override
  void initState() {
    super.initState();
    _pinnedJobId = cubit.jobId;
    _lastStatus = cubit.jobStatus;
    if (cubit.jobStatus == 'en_route') {
      WidgetsBinding.instance.addPostFrameCallback((_) => _resizeForStatus());
    }
  }

  @override
  void didUpdateWidget(ActiveJobScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    _resizeForStatus();
  }

  /// Each stage has a sheet height that keeps its main button in view, but a
  /// sheet only takes its starting height once. It used to move for "en
  /// route" alone, so after "I've Arrived" it stayed at the en-route height
  /// with Start Job half under the bottom of the screen.
  void _resizeForStatus() {
    final status = cubit.jobStatus;
    if (status != _lastStatus) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || !_sheetController.isAttached) return;
        final target = _sizesFor(context, status).initial;
        // En route folds the sheet down for the map. Any other stage only
        // grows it: a sheet the technician pulled up stays where it is.
        if (status != 'en_route' && _sheetController.size >= target) return;
        _sheetController.animateTo(
          target,
          duration: const Duration(milliseconds: 320),
          curve: Curves.easeOutCubic,
        );
      });
    }
    _lastStatus = status;
  }

  /// The stage's sheet heights, clear of the phone's bottom bar.
  static _SheetSizes _sizesFor(BuildContext context, String status) {
    final media = MediaQuery.of(context);
    final height = media.size.height;
    return _sheetSizesFor(status).liftedBy(
      height > 0 ? media.viewPadding.bottom / height : 0,
    );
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
          _resizeForStatus();
          _sayIfArrivedByGps();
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
      'arrived' => t('You have Arrived!'),
      'in_progress' => unpaid ? t('Collect Payment') : t('Job In Progress'),
      'completed' => unpaid ? t('Collect Payment') : t('Job Completed'),
      'en_route' => JobStatusLabels.labelFor('en_route'),
      _ => t('Active Job'),
    };
    final media = MediaQuery.of(context);
    final sizes = _sizesFor(context, status);
    // The en-route middle stop, lifted the same way.
    final enRouteMid = (sizes.initial + 0.06).clamp(sizes.initial, sizes.max);
    // What the sheet covers when it opens. The map keeps its pins and its
    // two round buttons above that: capped at 280 they sat behind the
    // sheet on a tall phone.
    final bottomPad = (media.size.height * sizes.initial)
        .clamp(140.0, media.size.height * 0.6);
    final compactEnRoute = status == 'en_route';
    // The place shows from Start En Route on, the price once accepted.
    final showLocation = cubit.locationVisibleFor();
    final showPrice = cubit.priceVisibleFor();

    return Scaffold(
      backgroundColor: const Color(0xFFE8EEF2),
      body: Stack(
        fit: StackFit.expand,
        children: [
          // No map at all until Start En Route (owner, 27 Nov 2026): a map of
          // the technician alone still says where they are and invites
          // guessing. From en route on it shows the customer and the road.
          if (showLocation)
            LiveJobMap(
              jobId: cubit.jobId,
              locationLabel: cubit.jobLocation,
              techLat: cubit.lastLatitude,
              techLng: cubit.lastLongitude,
              bottomPadding: bottomPad,
            )
          else
            _MapHiddenPanel(bottomPadding: bottomPad),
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
                    _MapIconButton(
                      icon: Icons.arrow_back_rounded,
                      onPressed: () => Navigator.of(context).pop(),
                    ),
                  if (Navigator.canPop(context)) SizedBox(width: 8.w),
                  _StatusChip(label: JobDisplay.statusLabel(status)),
                  const Spacer(),
                  _MapIconButton(
                    icon: Icons.notifications_none_rounded,
                    onPressed: () async {
                      await showNotificationsPopup(context);
                      if (context.mounted) {
                        context.read<HomeCubit>().fetchHomeMeta();
                      }
                    },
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
                ? [sizes.min, enRouteMid, sizes.max]
                : [sizes.min, sizes.initial, sizes.max],
            builder: (context, scrollController) {
              return Container(
                decoration: BoxDecoration(
                  color: SanadColors.ground,
                  borderRadius: BorderRadius.vertical(
                    top: Radius.circular(SanadRadius.sheet.r),
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.16),
                      blurRadius: 24,
                      offset: const Offset(0, -6),
                    ),
                  ],
                ),
                child: ListView(
                  controller: scrollController,
                  // The last row scrolls clear of the gesture bar.
                  padding: EdgeInsets.fromLTRB(
                    16.w,
                    0,
                    16.w,
                    26.h + media.viewPadding.bottom,
                  ),
                  children: [
                    const SanadSheetHandle(),
                    SizedBox(height: 4.h),
                    Text(
                      title,
                      style: _sheetText(23, FontWeight.w700, SanadColors.ink)
                          .copyWith(height: 1.2, letterSpacing: -0.2),
                    ),
                    SizedBox(height: 3.h),
                    Text(
                      JobDisplay.shown(cubit.customerName),
                      style: _sheetText(14, FontWeight.w700, SanadColors.ink),
                    ),
                    if (cubit.customerPhone.isNotEmpty) ...[
                      SizedBox(height: 2.h),
                      Text(
                        ltrText(cubit.customerPhone),
                        style:
                            _sheetText(12, FontWeight.w400, SanadColors.muted),
                      ),
                    ],
                    if (!showLocation) ...[
                      SizedBox(height: 10.h),
                      Row(
                        children: [
                          Icon(Icons.schedule_rounded,
                              size: 18.sp, color: SanadColors.ink),
                          SizedBox(width: 6.w),
                          Expanded(
                            child: JobEtaLine(
                              key: ValueKey('eta-${cubit.jobId}'),
                              cubit: cubit,
                              job: cubit.activeJob ?? const <String, dynamic>{},
                              style: _sheetText(
                                  15, FontWeight.w700, SanadColors.ink),
                            ),
                          ),
                        ],
                      ),
                    ],
                    SizedBox(height: 14.h),
                    if (showPrice && !_atCustomer)
                      // On the way: the price in one line, read only. The
                      // box to change it comes with the arrival.
                      _PriceLine(
                        key: const ValueKey('price-line'),
                        price: cubit.jobPrice,
                      )
                    else if (showPrice)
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
                      )
                    else
                      Text(
                        JobReveal.priceHiddenText,
                        key: const ValueKey('price-hidden'),
                        style:
                            _sheetText(12, FontWeight.w400, SanadColors.muted),
                      ),
                    SizedBox(height: 14.h),
                    _Actions(cubit: cubit, priceDraft: _priceDraft),
                    SizedBox(height: 12.h),
                    _HoldRequestPanel(cubit: cubit),
                    // Money for a part, asked from finance (no more
                    // WhatsApp): once at the car, until the job ends.
                    if (status == 'arrived' || status == 'in_progress') ...[
                      SizedBox(height: 10.h),
                      _RequestMoneyButton(cubit: cubit),
                    ],
                    if (compactEnRoute) ...[
                      SizedBox(height: 12.h),
                      Text(
                        t('Swipe up for job details'),
                        textAlign: TextAlign.center,
                        style:
                            _sheetText(12, FontWeight.w400, SanadColors.muted),
                      ),
                    ],
                    SizedBox(height: 20.h),
                    Text(
                      t('Job details'),
                      style: _sheetText(12, FontWeight.w700, SanadColors.muted),
                    ),
                    SizedBox(height: 10.h),
                    _IssueBlock(cubit: cubit),
                    SizedBox(height: SanadSizes.gap.h),
                    _ClientBlock(cubit: cubit),
                    SizedBox(height: SanadSizes.gap.h),
                    _VehicleBlock(cubit: cubit),
                    SizedBox(height: SanadSizes.gap.h),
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

TextStyle _sheetText(double size, FontWeight weight, Color color) => TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
    );

/// Soft shadow under the white chip and buttons that sit on the map.
List<BoxShadow> get _mapShadow => [
      BoxShadow(
        color: Colors.black.withValues(alpha: 0.14),
        blurRadius: 8,
        offset: const Offset(0, 2),
      ),
    ];

/// A round white 40 px button over the map: back and the bell.
class _MapIconButton extends StatelessWidget {
  const _MapIconButton({required this.icon, required this.onPressed});

  final IconData icon;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final size = SanadSizes.iconButton.r;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: Colors.white,
        shape: BoxShape.circle,
        boxShadow: _mapShadow,
      ),
      child: Material(
        color: Colors.transparent,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onPressed,
          child: Icon(icon, size: 20.r, color: SanadColors.ink),
        ),
      ),
    );
  }
}

/// The job's status on a round white chip over the map.
class _StatusChip extends StatelessWidget {
  const _StatusChip({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: SanadSizes.iconButton.r,
      alignment: Alignment.center,
      padding: EdgeInsets.symmetric(horizontal: 16.w),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(SanadRadius.round),
        boxShadow: _mapShadow,
      ),
      child: Text(
        label,
        style: _sheetText(13, FontWeight.w700, SanadColors.red),
      ),
    );
  }
}

/// Shape of the small edit sheets opened from the job details.
ShapeBorder get _editSheetShape => RoundedRectangleBorder(
      borderRadius:
          BorderRadius.vertical(top: Radius.circular(SanadRadius.sheet.r)),
    );

class _ClientBlock extends StatelessWidget {
  const _ClientBlock({required this.cubit});
  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    return _InfoCard(
      title: t('Client'),
      onEdit: () => _showClientSheet(context),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(JobDisplay.shown(cubit.customerName),
              style: _sheetText(16, FontWeight.w700, SanadColors.ink)),
          if (cubit.customerPhone.isNotEmpty) ...[
            SizedBox(height: 4.h),
            InkWell(
              onTap: () async {
                final ok = await launchTel(cubit.customerPhone);
                if (!ok) {
                  AppSnackBars.errorSnackBar(t('Could not open dialer'));
                }
              },
              child: Row(
                children: [
                  Icon(Icons.phone_outlined,
                      size: 16.sp, color: SanadColors.red),
                  SizedBox(width: 6.w),
                  Text(
                    ltrText(cubit.customerPhone),
                    style: _sheetText(14, FontWeight.w600, SanadColors.red)
                        .copyWith(
                      decoration: TextDecoration.underline,
                      decorationColor: SanadColors.red,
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
    final body = _sheetText(14, FontWeight.w400, SanadColors.ink);
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: SanadColors.ground,
      shape: _editSheetShape,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: EdgeInsets.fromLTRB(
              16.w, 0, 16.w, MediaQuery.of(ctx).viewInsets.bottom + 20.h),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SanadSheetHandle(),
              SizedBox(height: 4.h),
              Text(t('Client details'),
                  style: _sheetText(17, FontWeight.w700, SanadColors.ink)),
              SizedBox(height: 16.h),
              if (!canEdit) ...[
                Text(
                  t('Name: {name}',
                      {'name': JobDisplay.shown(cubit.customerName)}),
                  style: body,
                ),
                SizedBox(height: 8.h),
                Text(
                  t('Phone: {phone}',
                      {'phone': ltrText(cubit.customerPhone)}),
                  style: body,
                ),
                SizedBox(height: 8.h),
                Text(
                  t('Issue: {issue}', {
                    'issue': cubit.typeVisibleFor()
                        ? JobDisplay.shown(cubit.jobIssue)
                        : JobReveal.typeHiddenText,
                  }),
                  style: body,
                ),
                SizedBox(height: 12.h),
                Text(t('Editable after you arrive'),
                    style: _sheetText(12, FontWeight.w400, SanadColors.muted)),
              ] else ...[
                TextField(
                  controller: nameCtrl,
                  decoration: InputDecoration(labelText: t('Name')),
                ),
                SizedBox(height: 8.h),
                TextField(
                  controller: phoneCtrl,
                  decoration: InputDecoration(labelText: t('Phone')),
                ),
                SizedBox(height: 8.h),
                TextField(
                  controller: issueCtrl,
                  decoration: InputDecoration(labelText: t('Issue')),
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
                            t('Could not save. Check your connection and try again.'),
                      );
                      return;
                    }
                    if (ctx.mounted) Navigator.pop(ctx);
                    if (cubit.signatureClearedBanner) {
                      // ignore: use_build_context_synchronously
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(
                            t('Customer must sign again after job edits'),
                          ),
                        ),
                      );
                    }
                  },
                  label: t('Save'),
                  margin: 0,
                  width: double.infinity,
                  bgColor: SanadColors.red,
                  textColor: Colors.white,
                  height: SanadSizes.buttonHeight.h,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// What the job is, first in Job details: the technician sees it once they
/// have accepted the job (owner, 2 Dec 2026).
class _IssueBlock extends StatelessWidget {
  const _IssueBlock({required this.cubit});
  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    final job = cubit.activeJob ?? <String, dynamic>{};
    final visible = cubit.typeVisibleFor(job);
    final work = JobDisplay.workLine(job);
    return _InfoCard(
      title: t('Issue'),
      child: Text(
        !visible
            ? JobReveal.typeHiddenText
            : work.isEmpty
                ? t('Roadside assistance')
                : work,
        key: const ValueKey('job-issue'),
        style: visible
            ? _sheetText(14, FontWeight.w700, SanadColors.ink)
            : _sheetText(12, FontWeight.w400, SanadColors.muted),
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
      title: t('Vehicle'),
      onEdit: () => _showVehicleSheet(context, job),
      child: Text(
        JobDisplay.vehicleLine(job, typeVisible: cubit.typeVisibleFor(job)),
        style: _sheetText(14, FontWeight.w700, SanadColors.ink),
      ),
    );
  }

  void _showVehicleSheet(BuildContext context, Map<String, dynamic> job) {
    final canEdit =
        cubit.jobStatus == 'arrived' || cubit.jobStatus == 'in_progress';
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: SanadColors.ground,
      shape: _editSheetShape,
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
      AppSnackBars.errorSnackBar(t('Select make and model'));
      return;
    }

    final ok = await widget.cubit.updateJobDetails({
      'vehicleMake': make,
      'vehicleModel': model,
      if (int.tryParse(storedDigits(_yearCtrl.text).trim()) != null)
        'vehicleYear': int.parse(storedDigits(_yearCtrl.text).trim()),
      'licensePlate': storedDigits(_plateCtrl.text).trim(),
      'vinNumber': storedDigits(_vinCtrl.text).trim(),
    });
    if (!mounted) return;
    if (!ok) {
      // Stay open: closing here threw away what was typed.
      AppSnackBars.errorSnackBar(
        widget.cubit.lastActionError ??
            t('Could not save. Check your connection and try again.'),
      );
      return;
    }
    Navigator.pop(context);
    if (widget.cubit.signatureClearedBanner) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(t('Customer must sign again after job edits')),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final job = widget.job;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          16.w,
          0,
          16.w,
          MediaQuery.of(context).viewInsets.bottom + 20.h,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const SanadSheetHandle(),
            SizedBox(height: 4.h),
            Text(
              t('Vehicle details'),
              style: _sheetText(17, FontWeight.w700, SanadColors.ink),
            ),
            SizedBox(height: 16.h),
            if (!widget.canEdit) ...[
              Text(
                JobDisplay.vehicleLine(job,
                    typeVisible: widget.cubit.typeVisibleFor(job)),
                style: _sheetText(14, FontWeight.w400, SanadColors.ink),
              ),
              SizedBox(height: 12.h),
              Text(t('Editable after you arrive'),
                  style: _sheetText(12, FontWeight.w400, SanadColors.muted)),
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
                decoration: _deco(t('Year')),
                keyboardType: TextInputType.number,
              ),
              SizedBox(height: 12.h),
              TextField(
                controller: _plateCtrl,
                decoration: _deco(t('Plate')),
              ),
              SizedBox(height: 12.h),
              TextField(
                controller: _vinCtrl,
                decoration: _deco(t('VIN')),
              ),
              SizedBox(height: 12.h),
              AppButton(
                onPressed: _save,
                label: t('Save'),
                margin: 0,
                width: double.infinity,
                bgColor: SanadColors.red,
                textColor: Colors.white,
                height: SanadSizes.buttonHeight.h,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// What stands where the map will be, before Start En Route.
class _MapHiddenPanel extends StatelessWidget {
  const _MapHiddenPanel({required this.bottomPadding});

  /// The part of the screen the job sheet covers.
  final double bottomPadding;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      key: const ValueKey('map-hidden'),
      color: const Color(0xFFE8EEF2),
      child: Padding(
        padding: EdgeInsets.only(
          left: 32.w,
          right: 32.w,
          top: 72,
          bottom: bottomPadding,
        ),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 72.w,
                height: 72.w,
                decoration: const BoxDecoration(
                  color: Colors.white,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.map_outlined,
                  size: 34.sp,
                  color: SanadColors.muted,
                ),
              ),
              SizedBox(height: 14.h),
              Text(
                JobReveal.mapHiddenText,
                textAlign: TextAlign.center,
                style: _sheetText(15, FontWeight.w600, SanadColors.muted),
              ),
            ],
          ),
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
    if (!cubit.locationVisibleFor()) {
      // Before Start En Route: no address, no Navigate.
      return _InfoCard(
        title: t('Location'),
        child: Text(
          JobReveal.locationHiddenText,
          key: const ValueKey('location-hidden'),
          style: _sheetText(14, FontWeight.w400, SanadColors.muted),
        ),
      );
    }
    return _InfoCard(
      title: t('Location'),
      trailing: TextButton.icon(
        onPressed: () async {
          final coords = cubit.jobLatLng();
          final ok = await openJobLocationInMaps(
            cubit.jobLocation,
            lat: coords?.lat,
            lng: coords?.lng,
          );
          if (!ok) AppSnackBars.errorSnackBar(t('Could not open maps'));
        },
        style: TextButton.styleFrom(
          minimumSize: Size.zero,
          padding: EdgeInsets.symmetric(horizontal: 4.w, vertical: 2.h),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        ),
        icon: Icon(Icons.navigation_outlined,
            size: 16.sp, color: SanadColors.red),
        label: Text(t('Navigate'),
            style: _sheetText(14, FontWeight.w700, SanadColors.red)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            JobDisplay.place(cubit.jobAddress),
            key: const ValueKey('location-place'),
            style: _sheetText(14, FontWeight.w700, SanadColors.ink),
          ),
          // The dispatcher's words replace the coordinates above; the pin
          // stays one tap away under Navigate.
          if (cubit.jobPlaceWords.isNotEmpty && cubit.jobLatLng() != null) ...[
            SizedBox(height: 2.h),
            Text(
              JobDisplay.place(cubit.jobLocation),
              key: const ValueKey('location-pin'),
              style: _sheetText(12, FontWeight.w400, SanadColors.muted),
            ),
          ],
          if (cubit.jobCustomerNote.isNotEmpty) ...[
            SizedBox(height: 6.h),
            Text(
              '${t('Note')}: ${cubit.jobCustomerNote}',
              key: const ValueKey('location-note'),
              style: _sheetText(14, FontWeight.w400, SanadColors.ink),
            ),
          ],
        ],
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
      AppSnackBars.successSnackBar(t('Hold request sent to dispatch'));
    } else {
      AppSnackBars.errorSnackBar(
        cubit.lastActionError ?? t('Could not submit hold request'),
      );
    }
  }

  Future<void> _cancelRequest() async {
    setState(() => _submitting = true);
    final ok = await cubit.cancelHoldRequest();
    if (!mounted) return;
    setState(() => _submitting = false);
    if (ok) {
      AppSnackBars.successSnackBar(t('Hold request cancelled'));
    } else {
      AppSnackBars.errorSnackBar(
        cubit.lastActionError ?? t('Could not cancel hold request'),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    if (cubit.jobStatus == 'on_hold') {
      final reason = cubit.activeJob?['hold_reason']?.toString() ?? '';
      return _Notice(
        tone: SanadTone.amber,
        child: Text(
          reason.isEmpty
              ? t('This job is on hold. Tap Resume Job when you carry on.')
              : t('On hold: {reason}', {'reason': reason}),
          style: _sheetText(13, FontWeight.w400, SanadColors.amber),
        ),
      );
    }

    final holdStatus = cubit.holdRequestStatus;
    if (holdStatus == 'pending') {
      final reason = cubit.holdRequest?['reason']?.toString() ?? '';
      return _Notice(
        tone: SanadTone.blue,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              t('Hold requested — waiting for dispatch approval'),
              style: _sheetText(13, FontWeight.w700, SanadColors.blue),
            ),
            if (reason.isNotEmpty) ...[
              SizedBox(height: 6.h),
              // Typed by the technician: laid out in the language it was
              // written in, whatever the app's language.
              Text(
                reason,
                textDirection: contentIsArabic(reason)
                    ? TextDirection.rtl
                    : TextDirection.ltr,
                style: _sheetText(13, FontWeight.w400, SanadColors.ink),
              ),
            ],
            SizedBox(height: 8.h),
            TextButton(
              onPressed: _submitting ? null : _cancelRequest,
              child: Text(t('Cancel request')),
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
          _Notice(
            tone: SanadTone.danger,
            child: Text(
              note.isEmpty
                  ? t('Dispatch declined your hold request.')
                  : t('Hold request declined: {note}', {'note': note}),
              style: _sheetText(13, FontWeight.w400, SanadColors.danger),
            ),
          ),
          if (cubit.canRequestHold) ...[
            SizedBox(height: 12.h),
            _outlinedRed(label: t('Request hold again')),
          ],
        ],
      );
    }

    if (!cubit.canRequestHold) return const SizedBox.shrink();

    return _outlinedRed(label: t('Request hold'));
  }

  Widget _outlinedRed({required String label}) {
    return AppButton(
      isLoading: _submitting,
      onPressed: _submitting ? null : _submitRequest,
      label: label,
      margin: 0,
      width: double.infinity,
      bgColor: Colors.white,
      textColor: SanadColors.red,
      borderColor: SanadColors.red,
      height: SanadSizes.buttonHeight.h,
    );
  }
}

/// "Request money for this job": a white button with a hairline border,
/// quieter than the red ones above it. Opens the request form with the part
/// for this job chosen.
class _RequestMoneyButton extends StatelessWidget {
  const _RequestMoneyButton({required this.cubit});

  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    final job = cubit.activeJob ?? const <String, dynamic>{};
    final radius = BorderRadius.circular(SanadRadius.button.r);
    return SizedBox(
      height: SanadSizes.buttonHeight.h,
      child: OutlinedButton.icon(
        key: const ValueKey('request-money'),
        onPressed: () {
          final id = cubit.jobId;
          if (id == null) return;
          Navigator.of(context).push(MoneyRequestFormScreen.route(
            jobId: id,
            // The ID as the app shows it; the technician may change it.
            jobReference: JobDisplay.ocId(job),
          ));
        },
        style: OutlinedButton.styleFrom(
          backgroundColor: Colors.white,
          foregroundColor: SanadColors.ink,
          side: const BorderSide(color: SanadColors.fieldLine),
          shape: RoundedRectangleBorder(borderRadius: radius),
        ),
        icon: Icon(moneyIcon, size: 20.r, color: SanadColors.red),
        label: Text(
          t('Request money for this job'),
          style: _sheetText(15, FontWeight.w600, SanadColors.ink),
        ),
      ),
    );
  }
}

/// A short message on a light tinted box: on hold, hold requested, declined.
class _Notice extends StatelessWidget {
  const _Notice({required this.tone, required this.child});

  final SanadTone tone;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = SanadPill.colors(tone);
    return Container(
      width: double.infinity,
      padding: EdgeInsets.all(12.w),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(SanadRadius.button.r),
        border: Border.all(color: fg.withValues(alpha: 0.3)),
      ),
      child: child,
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
    return SanadCard(
      padding: EdgeInsetsDirectional.fromSTEB(16.w, 14.h, 14.w, 16.h),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: _sheetText(12, FontWeight.w600, SanadColors.muted),
                ),
              ),
              if (trailing != null) trailing!,
              if (onEdit != null)
                IconButton(
                  onPressed: onEdit,
                  icon: Icon(Icons.edit_outlined,
                      size: 18.sp, color: SanadColors.muted),
                  visualDensity: VisualDensity.compact,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(),
                ),
            ],
          ),
          SizedBox(height: 8.h),
          child,
        ],
      ),
    );
  }
}

/// The job's price while on the way: one line, not a box to type in.
class _PriceLine extends StatelessWidget {
  const _PriceLine({super.key, required this.price});
  final double? price;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 12.h),
      decoration: BoxDecoration(
        color: const Color(0xFFF6F7F9),
        borderRadius: BorderRadius.circular(14.r),
      ),
      child: Row(
        children: [
          Icon(Icons.payments_outlined, size: 18.sp, color: SanadColors.muted),
          SizedBox(width: 8.w),
          Expanded(
            child: Text(
              t('Price'),
              style: _sheetText(13, FontWeight.w500, SanadColors.muted),
            ),
          ),
          Text(
            price == null ? '—' : money(PriceInput.format(price)),
            style: _sheetText(16, FontWeight.w700, SanadColors.ink),
          ),
        ],
      ),
    );
  }
}

/// En route to an office job: no "I've Arrived". Says how far the customer
/// is and that the arrival is marked by the phone, with one button that
/// reads the position again for a phone whose GPS has gone quiet.
class _ArrivalByGps extends StatelessWidget {
  const _ArrivalByGps({required this.cubit});
  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    final dist = cubit.distanceToJobMeters;
    final max = HomeCubit.autoArriveMeters.toInt();
    final busy = cubit.isLocating || cubit.isLoadingAction;
    return Container(
      key: const ValueKey('arrival-by-gps'),
      padding: EdgeInsets.all(14.r),
      decoration: BoxDecoration(
        color: const Color(0xFFF6F7F9),
        borderRadius: BorderRadius.circular(14.r),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.my_location_rounded,
                  size: 20.sp, color: SanadColors.red),
              SizedBox(width: 10.w),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      t('You will be marked as arrived automatically'),
                      style: _sheetText(14, FontWeight.w700, SanadColors.ink),
                    ),
                    SizedBox(height: 2.h),
                    Text(
                      dist == null
                          ? t(
                              'Arrival is marked within {max} m of the customer.',
                              {'max': max},
                            )
                          : t(
                              '{away} from the customer. Arrival is marked within {max} m.',
                              {
                                'away': HomeCubit.distanceLabel(dist),
                                'max': max,
                              },
                            ),
                      style:
                          _sheetText(12, FontWeight.w400, SanadColors.muted),
                    ),
                  ],
                ),
              ),
            ],
          ),
          SizedBox(height: 10.h),
          AppButton(
            isLoading: busy,
            onPressed: busy
                ? null
                : () async {
                    final problem = await cubit.checkArrivalNow();
                    if (problem != null) AppSnackBars.errorSnackBar(problem);
                  },
            label: t('Check my location'),
            margin: 0,
            width: double.infinity,
            bgColor: Colors.white,
            textColor: SanadColors.ink,
            height: 44.h,
          ),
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
          label: t('Accept Job'),
          margin: 0,
          width: double.infinity,
          bgColor: SanadColors.red,
          textColor: Colors.white,
          height: SanadSizes.buttonHeight.h,
        );
      case 'accepted':
        return AppButton(
          isLoading: cubit.isLoadingAction,
          // The app's own map comes up with the customer and the road. No
          // other app is opened: Navigate, under Location, is there for a
          // technician who wants spoken directions.
          onPressed: cubit.isLoadingAction ? null : cubit.startEnRoute,
          label: t('Start En Route'),
          margin: 0,
          width: double.infinity,
          bgColor: SanadColors.red,
          textColor: Colors.white,
          height: SanadSizes.buttonHeight.h,
        );
      case 'en_route':
        // Arrival is the phone's doing (owner, 6 Dec 2026): within 500 m of
        // the customer the job becomes Arrived by itself. Only a job with
        // nothing to measure against keeps the button.
        if (cubit.arrivalIsAutomatic) return _ArrivalByGps(cubit: cubit);
        return AppButton(
          isLoading: cubit.isLoadingAction,
          onPressed: cubit.isLoadingAction ? null : cubit.markArrived,
          label: t("I've Arrived"),
          margin: 0,
          width: double.infinity,
          bgColor: SanadColors.red,
          textColor: Colors.white,
          height: SanadSizes.buttonHeight.h,
        );
      case 'arrived':
        final near = cubit.canStartJob;
        final ownJob = cubit.isOwnCreatedJob;
        final dist = cubit.distanceToJobMeters;
        final distLabel = ownJob
            ? t('Ready to start (GPS not required for your job)')
            : dist == null
                ? t('Waiting for GPS…')
                : near
                    ? t('You are near the job location')
                    : t('Move within {max}m to start ({away}m away)', {
                        'max': HomeCubit.startMaxMeters.toInt(),
                        'away': dist.round(),
                      });
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              distLabel,
              textAlign: TextAlign.center,
              style: _sheetText(
                12,
                FontWeight.w500,
                near ? SanadColors.green : SanadColors.muted,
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
              label: t('Start Job'),
              margin: 0,
              width: double.infinity,
              bgColor: SanadColors.red,
              textColor: Colors.white,
              height: SanadSizes.buttonHeight.h,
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
                    // Refused because the customer opened a card checkout:
                    // open the sheet anyway, its "Cancel card payment" is
                    // the way to change the price.
                    if (!await priceDraft.flush() &&
                        !cubit.priceLockedByCard) {
                      return;
                    }
                    if (!context.mounted) return;
                    _showPayment(context);
                  },
            label: t('Collect Payment'),
            margin: 0,
            width: double.infinity,
            bgColor: SanadColors.red,
            textColor: Colors.white,
            height: SanadSizes.buttonHeight.h,
          );
        }
        return AppButton(
          isLoading: cubit.isLoadingAction,
          onPressed: cubit.isLoadingAction
              ? null
              : () => _openComplete(context),
          label: t('Complete Job'),
          margin: 0,
          width: double.infinity,
          bgColor: SanadColors.red,
          textColor: Colors.white,
          height: SanadSizes.buttonHeight.h,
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
                t('The office closed this job. Record the payment to finish it.'),
                textAlign: TextAlign.center,
                style: _sheetText(12, FontWeight.w400, SanadColors.muted),
              ),
              SizedBox(height: 8.h),
              AppButton(
                isLoading: cubit.isLoadingAction,
                onPressed:
                    cubit.isLoadingAction ? null : () => _showPayment(context),
                label: t('Collect Payment'),
                margin: 0,
                width: double.infinity,
                bgColor: SanadColors.red,
                textColor: Colors.white,
                height: SanadSizes.buttonHeight.h,
              ),
            ],
          );
        }
        return Text(
          t('Job completed'),
          style: _sheetText(14, FontWeight.w400, SanadColors.muted),
          textAlign: TextAlign.center,
        );
      case 'on_hold':
        // The technician takes the job off hold themselves; it goes back to
        // the stage it was held at (in progress, if it was in progress).
        return AppButton(
          key: const ValueKey('resume-job'),
          isLoading: cubit.isLoadingAction,
          onPressed: cubit.isLoadingAction
              ? null
              : () async {
                  final ok = await cubit.resumeHeldJob();
                  if (ok) {
                    AppSnackBars.successSnackBar(t('Job resumed'));
                  } else {
                    AppSnackBars.errorSnackBar(
                      cubit.lastActionError ?? t('Could not resume the job'),
                    );
                  }
                },
          label: t('Resume Job'),
          margin: 0,
          width: double.infinity,
          bgColor: SanadColors.red,
          textColor: Colors.white,
          height: SanadSizes.buttonHeight.h,
        );
      default:
        return const SizedBox.shrink();
    }
  }

  void _openComplete(BuildContext context) {
    if (cubit.activeJob?['payment_status']?.toString() != 'paid') {
      AppSnackBars.errorSnackBar(
        t('Collect payment before completing the job'),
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
      title: Text(t('Request hold')),
      content: TextField(
        controller: _reason,
        maxLines: 4,
        style: TextStyle(fontFamily: 'Poppins', fontSize: 14.sp),
        decoration: InputDecoration(
          hintText: t('Why should this job be put on hold?'),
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
          child: Text(t('Cancel')),
        ),
        FilledButton(
          onPressed: () {
            final text = _reason.text.trim();
            if (text.isEmpty) return;
            Navigator.pop(context, text);
          },
          child: Text(t('Submit')),
        ),
      ],
    );
  }
}
