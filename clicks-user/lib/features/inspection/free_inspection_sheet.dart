import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:clicks_user/core/helper/date_labels.dart';
import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/inspection/free_inspection_api.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/services/booking_locator.dart';
import 'package:clicks_user/features/services/booking_refusal_note.dart';
import 'package:clicks_user/features/services/booking_time_picker.dart';
import 'package:clicks_user/features/services/service_location_sheet.dart';
import 'package:clicks_user/features/services/service_request_sheet.dart';
import 'package:clicks_user/features/services/service_waiting_screen.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:clicks_user/features/market/market_switch.dart';

/// The customer picks the time that suits them and it is sent to the team.
/// Returns true when it was sent.
///
/// [onRefused] takes the reason it could not be sent, for a caller that
/// shows it in its own sheet; without it the reason is the usual banner.
Future<bool> askForAnotherInspectionTime(
  BuildContext context, {
  DateTime? initial,
  void Function(String message)? onRefused,
}) async {
  // This sends a request to our team; nothing changes until they answer,
  // so the sheet's button says "Ask for this time", not "Change time".
  final picked = await showBookingTimeSheet(
    context,
    initial: initial,
    title: 'inspection.ask_time_title'.tr(),
    confirmLabel: 'inspection.ask_time_send'.tr(),
  );
  if (picked == null) return false;
  try {
    await FreeInspectionApi.requestAnotherTime(picked);
    AppSnackBars.successSnackBar('inspection.requested_toast'.tr());
    return true;
  } catch (e) {
    final message = bookingThrownMessage(e);
    if (onRefused != null) {
      onRefused(message);
    } else {
      AppSnackBars.errorSnackBar(message, duration: const Duration(seconds: 6));
    }
    return false;
  }
}

/// Opens the sheet where the customer confirms the time our team offered for
/// their free inspection, says where to come, or asks for another time.
/// Returns true when the offer was answered, so the caller reloads.
///
/// [initialPlace] skips the "where is the phone" lookup (screenshots).
Future<bool> openFreeInspectionSheet(
  BuildContext context,
  FreeInspectionOffer offer, {
  BookingPlace? initialPlace,
}) async {
  context.read<MyCarsCubit>().getCars();
  final answered = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
    ),
    builder: (_) => _FreeInspectionSheet(offer: offer, initialPlace: initialPlace),
  );
  return answered == true;
}

class _FreeInspectionSheet extends StatefulWidget {
  const _FreeInspectionSheet({required this.offer, this.initialPlace});

  final FreeInspectionOffer offer;
  final BookingPlace? initialPlace;

  @override
  State<_FreeInspectionSheet> createState() => _FreeInspectionSheetState();
}

class _FreeInspectionSheetState extends State<_FreeInspectionSheet> {
  /// Where the inspection should happen: the phone's position until the
  /// customer chooses another place on the map.
  BookingPlace? _place;
  bool _locating = false;
  bool _submitting = false;

  /// Why the last try did not go through, shown above the buttons until
  /// the customer changes something or tries again.
  String? _refusal;

  /// The car the customer chose here; until then, the one the team chose.
  String? _vehicleId;

  final _addressDetails = TextEditingController();

  FreeInspectionOffer get _offer => widget.offer;

  @override
  void initState() {
    super.initState();
    _vehicleId = _offer.vehicleId;
    _place = widget.initialPlace;
    if (_place == null && !_offer.timePassed) _locate();
  }

  @override
  void dispose() {
    _addressDetails.dispose();
    super.dispose();
  }

  /// Starts from where the phone is. When that cannot be found the customer
  /// places the pin on the map instead.
  Future<void> _locate() async {
    setState(() => _locating = true);
    final sos = context.read<SosCubit>();
    // Waits for the customer to answer "Allow location?", then for the
    // phone's first fix, and tries again before giving up.
    final position = await findPhonePosition();
    if (position != null) sos.lastKnownPosition = position;
    final lat = (position ?? sos.lastKnownPosition)?.latitude;
    final lng = (position ?? sos.lastKnownPosition)?.longitude;
    if (!mounted) return;
    // The customer may have placed a pin while the phone was still looking.
    if (lat == null || lng == null || _place?.pinned == true) {
      setState(() => _locating = false);
      return;
    }
    setState(() {
      _place = BookingPlace(latitude: lat, longitude: lng);
      _locating = false;
    });
    // In another open country? Ask once, as a booking does.
    await confirmMarketAtPin(context, lat, lng);
    if (!mounted) return;
    final address = await placeLabel(lat, lng);
    if (!mounted || address.isEmpty || _place?.pinned == true) return;
    setState(() {
      _place = BookingPlace(latitude: lat, longitude: lng, address: address);
    });
  }

  Future<void> _choosePlace() async {
    final chosen = await showServiceLocationSheet(context, initial: _place);
    if (chosen == null || !mounted) return;
    setState(() {
      _place = chosen;
      _refusal = null;
    });
  }

  /// What staff read as the address: what the customer typed, then what the
  /// map says the point is.
  String get _addressLine {
    final parts = [
      _addressDetails.text.trim(),
      _place?.address.trim() ?? '',
    ].where((p) => p.isNotEmpty);
    return parts.join(', ');
  }

  /// The car to send: the chosen one, or the only one on the account.
  String? _carToSend() {
    final cars = context.read<MyCarsCubit>().cars;
    if (_vehicleId != null && cars.any((c) => c.sId == _vehicleId)) {
      return _vehicleId;
    }
    return cars.length == 1 ? cars.first.sId : null;
  }

  Future<void> _confirm() async {
    if (_submitting) return;
    final place = _place;
    if (place == null) {
      setState(() => _refusal = 'services.location_required'.tr());
      return;
    }
    final cars = context.read<MyCarsCubit>().cars;
    final vehicleId = _carToSend();
    if (vehicleId == null && cars.length > 1) {
      setState(() => _refusal = 'home.select_vehicle'.tr());
      return;
    }

    setState(() {
      _submitting = true;
      _refusal = null;
    });
    try {
      final booking = await FreeInspectionApi.confirm(
        latitude: place.latitude,
        longitude: place.longitude,
        pinned: place.pinned,
        address: _addressLine,
        customerVehicleId: vehicleId,
      );
      if (!mounted) return;
      AppSnackBars.successSnackBar('inspection.confirmed_toast'.tr());
      Navigator.pop(context, true);
      // The booking's own page: its time, place, and the way to change it.
      context.toNamed(
        Routes.serviceWaiting,
        arguments: ServiceWaitingArgs.fromBooking(booking),
      );
    } catch (e) {
      if (!mounted) return;
      // In the sheet, where the customer is looking, and until they act.
      setState(() {
        _refusal = bookingThrownMessage(e);
        _submitting = false;
      });
    }
  }

  Future<void> _askForAnotherTime() async {
    if (_submitting) return;
    setState(() => _refusal = null);
    final sent = await askForAnotherInspectionTime(
      context,
      initial: _offer.requestedFor,
      onRefused: (message) {
        if (mounted) setState(() => _refusal = message);
      },
    );
    if (sent && mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    // The details scroll; the buttons stay in view under them.
    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 12.h),
              child: _details(context),
            ),
          ),
          Container(
            padding: EdgeInsets.fromLTRB(16.w, 10.h, 16.w, 16.h),
            decoration: const BoxDecoration(
              color: Colors.white,
              border: Border(top: BorderSide(color: ColorsManager.cardBorder)),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (_refusal != null) BookingRefusalNote(_refusal!),
                _actions(),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _details(BuildContext context) {
    final time = _offer.proposedFor;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Center(
          child: Container(
            width: 40.w,
            height: 4.h,
            margin: EdgeInsets.only(bottom: 12.h),
            decoration: BoxDecoration(
              color: ColorsManager.border,
              borderRadius: BorderRadius.circular(4.r),
            ),
          ),
        ),
        Row(
          children: [
            Expanded(
              child: Text(
                'inspection.sheet_title'.tr(),
                style: TextStyles.font16RegularBlack.copyWith(
                  fontWeight: FontWeight.w700,
                  fontSize: 18.sp,
                ),
              ),
            ),
            InkWell(
              onTap: () => Navigator.pop(context, false),
              borderRadius: BorderRadius.circular(20.r),
              child: Container(
                width: 36.w,
                height: 36.w,
                decoration: BoxDecoration(
                  color: ColorsManager.scaffoldColor,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.close,
                  size: 18.sp,
                  color: ColorsManager.greyColor,
                ),
              ),
            ),
          ],
        ),
        SizedBox(height: 6.h),
        Text(
          'inspection.sheet_intro'.tr(),
          style: TextStyles.font12RegularGrey.copyWith(height: 1.4),
        ),
        SizedBox(height: 16.h),
        _TimeBox(
          label: 'inspection.when_label'.tr(),
          value: time == null ? '—' : formatWeekdayDateTime(time),
          passed: _offer.timePassed,
        ),
        if (_offer.timePassed) ...[
          SizedBox(height: 8.h),
          Text(
            'inspection.passed_hint'.tr(),
            style: TextStyles.font12RegularGrey.copyWith(height: 1.4),
          ),
        ],
        if (_offer.note.isNotEmpty) ...[
          SizedBox(height: 14.h),
          _label('inspection.note_label'.tr()),
          SizedBox(height: 6.h),
          Text(
            _offer.note,
            style: TextStyles.font14Medium.copyWith(
              fontWeight: FontWeight.w400,
              height: 1.4,
            ),
          ),
        ],
        if (!_offer.timePassed) ...[
          SizedBox(height: 18.h),
          _label('services.where'.tr()),
          SizedBox(height: 8.h),
          BookingPlaceCard(
            place: _place,
            locating: _locating,
            onTap: _choosePlace,
          ),
          SizedBox(height: 8.h),
          _field(
            controller: _addressDetails,
            hint: 'services.address_details_hint'.tr(),
            maxLength: 120,
          ),
          BlocBuilder<MyCarsCubit, MyCarsState>(
            builder: (context, state) {
              final cars = context.read<MyCarsCubit>().cars;
              // One car, or none: nothing to choose.
              if (cars.length < 2) return const SizedBox.shrink();
              final chosen = _carToSend();
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SizedBox(height: 18.h),
                  _label('inspection.which_car'.tr()),
                  SizedBox(height: 10.h),
                  for (final car in cars)
                    Padding(
                      padding: EdgeInsets.only(bottom: 8.h),
                      child: BookingVehicleTile(
                        vehicle: car,
                        selected: chosen == car.sId,
                        onTap: () => setState(() {
                          _vehicleId = car.sId;
                          _refusal = null;
                        }),
                      ),
                    ),
                ],
              );
            },
          ),
        ],
      ],
    );
  }

  Widget _actions() {
    if (_submitting) {
      return Padding(
        padding: EdgeInsets.symmetric(vertical: 12.h),
        child: const Center(
          child: CircularProgressIndicator(color: ColorsManager.mainColor),
        ),
      );
    }
    final askOther = OutlinedButton(
      onPressed: _askForAnotherTime,
      style: OutlinedButton.styleFrom(
        padding: EdgeInsets.symmetric(vertical: 14.h, horizontal: 8.w),
        side: BorderSide(color: ColorsManager.border),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10.r),
        ),
      ),
      child: Text(
        'inspection.ask_other_time'.tr(),
        textAlign: TextAlign.center,
        maxLines: 2,
        style: TextStyles.font14Medium.copyWith(color: Colors.black87),
      ),
    );
    if (_offer.timePassed) {
      return SizedBox(width: double.infinity, child: askOther);
    }
    return Row(
      children: [
        Expanded(child: askOther),
        SizedBox(width: 12.w),
        Expanded(
          child: ElevatedButton(
            onPressed: _confirm,
            style: ElevatedButton.styleFrom(
              backgroundColor: ColorsManager.mainColor,
              foregroundColor: Colors.white,
              elevation: 0,
              padding: EdgeInsets.symmetric(vertical: 14.h, horizontal: 8.w),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10.r),
              ),
            ),
            child: Text(
              'inspection.confirm_time'.tr(),
              textAlign: TextAlign.center,
              maxLines: 2,
              style: TextStyles.font14Medium.copyWith(color: Colors.white),
            ),
          ),
        ),
      ],
    );
  }

  Widget _label(String text) => Text(
    text,
    style: TextStyles.font14RegularGrey.copyWith(
      fontWeight: FontWeight.w600,
      color: Colors.black87,
    ),
  );

  Widget _field({
    required TextEditingController controller,
    required String hint,
    required int maxLength,
  }) {
    final edge = OutlineInputBorder(
      borderRadius: BorderRadius.circular(10.r),
      borderSide: BorderSide(color: ColorsManager.border),
    );
    return TextField(
      controller: controller,
      maxLength: maxLength,
      textCapitalization: TextCapitalization.sentences,
      style: TextStyles.font14Medium.copyWith(fontWeight: FontWeight.w400),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: TextStyles.font14RegularGrey,
        counterText: '',
        isDense: true,
        contentPadding: EdgeInsets.symmetric(horizontal: 12.w, vertical: 12.h),
        enabledBorder: edge,
        focusedBorder: edge.copyWith(
          borderSide: const BorderSide(
            color: ColorsManager.mainColor,
            width: 1.5,
          ),
        ),
      ),
    );
  }
}

/// The offered date and time, as the one thing to read on the sheet.
class _TimeBox extends StatelessWidget {
  const _TimeBox({
    required this.label,
    required this.value,
    required this.passed,
  });

  final String label;
  final String value;
  final bool passed;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.all(14.w),
      decoration: BoxDecoration(
        color: ColorsManager.wash,
        borderRadius: BorderRadius.circular(12.r),
        border: Border.all(color: ColorsManager.washBorder),
      ),
      child: Row(
        children: [
          Icon(
            passed ? Icons.event_busy_outlined : Icons.event_available_outlined,
            color: ColorsManager.mainColor,
            size: 26.sp,
          ),
          SizedBox(width: 12.w),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: TextStyles.font12RegularGrey),
                SizedBox(height: 2.h),
                Text(
                  value,
                  style: TextStyles.font16RegularBlack.copyWith(
                    fontWeight: FontWeight.w700,
                    decoration: passed ? TextDecoration.lineThrough : null,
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
