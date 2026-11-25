import 'dart:io';
import 'package:clicks_user/core/routing/app_motion.dart';
import 'dart:math' as math;

import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/core/theme/colors_manager.dart';
import 'package:clicks_user/core/theme/text_styles.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/my_cars/models/car_response_model.dart';
import 'package:clicks_user/features/services/booking_locator.dart';
import 'package:clicks_user/features/market/market_switch.dart';
import 'package:clicks_user/features/services/booking_refusal_note.dart';
import 'package:clicks_user/features/services/booking_time_picker.dart';
import 'package:clicks_user/features/services/service_location_sheet.dart';
import 'package:clicks_user/features/services/service_request_api.dart';
import 'package:clicks_user/features/services/service_waiting_screen.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:image_picker/image_picker.dart';

/// Photos a customer may attach to one booking (the server's limit).
const int maxBookingPhotos = 4;

/// Opens the booking sheet for one service.
///
/// [initialPlace] skips the "where is the phone" lookup (screenshots, and a
/// caller that already knows the place). [fullSlots] and [initialPhotos] are
/// for screenshots.
Future<void> openServiceRequestBottomSheet(
  BuildContext context, {
  required String serviceType,
  String? serviceLabel,
  BookingPlace? initialPlace,
  Set<DateTime>? fullSlots,
  List<String> initialPhotos = const [],
}) async {
  context.read<MyCarsCubit>().selectCar(null);
  context.read<MyCarsCubit>().getCars();

  await showModalBottomSheet<void>(
    sheetAnimationStyle: AppMotion.sheet,
    context: context,
    isScrollControlled: true,
    // With a full day of times the sheet grows to the top of the screen;
    // without this its title slid under the clock and battery icons.
    useSafeArea: true,
    backgroundColor: Colors.white,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
    ),
    builder: (ctx) {
      return _ServiceRequestSheet(
        serviceType: serviceType,
        serviceLabel: serviceLabel,
        initialPlace: initialPlace,
        fullSlots: fullSlots,
        initialPhotos: initialPhotos,
      );
    },
  );
}

class _ServiceRequestSheet extends StatefulWidget {
  final String serviceType;
  final String? serviceLabel;
  final BookingPlace? initialPlace;
  final Set<DateTime>? fullSlots;
  final List<String> initialPhotos;

  const _ServiceRequestSheet({
    required this.serviceType,
    this.serviceLabel,
    this.initialPlace,
    this.fullSlots,
    this.initialPhotos = const [],
  });

  @override
  State<_ServiceRequestSheet> createState() => _ServiceRequestSheetState();
}

class _ServiceRequestSheetState extends State<_ServiceRequestSheet> {
  /// Some services are only offered for a chosen date and time.
  late final bool _allowNow = PublicConfig.serviceAllowsNow(widget.serviceType);
  late String _timing = _allowNow ? 'immediate' : 'scheduled';
  DateTime? _scheduledFor;
  bool _submitting = false;

  /// Where the service should happen: the phone's position until the
  /// customer chooses another place on the map.
  BookingPlace? _place;
  bool _locating = false;

  /// Why the last try did not go through, shown above the buttons until
  /// the customer changes something or tries again.
  String? _refusal;

  void _refuse(String message) => setState(() => _refusal = message);

  final _addressDetails = TextEditingController();
  final _note = TextEditingController();

  /// Paths of the photos to send with the booking.
  late final List<String> _photos = [...widget.initialPhotos];

  /// Idempotency key (scenario 53): a resubmit of the same booking after a
  /// timeout reuses it, so the server returns the request it already made.
  /// A different vehicle / timing / slot is a different booking → new key.
  String? _requestSignature;
  String? _clientRequestId;

  String _clientRequestIdFor(String signature) {
    if (_requestSignature != signature || _clientRequestId == null) {
      final rnd = math.Random.secure();
      final hex =
          List<int>.generate(
            10,
            (_) => rnd.nextInt(256),
          ).map((b) => b.toRadixString(16).padLeft(2, '0')).join();
      _requestSignature = signature;
      _clientRequestId = 'sr-${DateTime.now().millisecondsSinceEpoch}-$hex';
    }
    return _clientRequestId!;
  }

  @override
  void initState() {
    super.initState();
    _place = widget.initialPlace;
    if (_place == null) _locate();
  }

  @override
  void dispose() {
    _addressDetails.dispose();
    _note.dispose();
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
    if (lat == null || lng == null) {
      setState(() => _locating = false);
      return;
    }
    // In another open country? Ask once before pricing and booking there.
    await confirmMarketAtPin(context, lat, lng);
    if (!mounted) return;
    // The customer may have placed a pin while the phone was still looking.
    if (_place?.pinned == true) {
      setState(() => _locating = false);
      return;
    }
    setState(() {
      _place = BookingPlace(latitude: lat, longitude: lng);
      _locating = false;
    });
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

  Future<void> _addPhoto() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      backgroundColor: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16.r)),
      ),
      builder:
          (ctx) => SafeArea(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                ListTile(
                  leading: const Icon(
                    Icons.photo_camera_outlined,
                    color: ColorsManager.mainColor,
                  ),
                  title: Text('services.photo_take'.tr()),
                  onTap: () => Navigator.pop(ctx, ImageSource.camera),
                ),
                ListTile(
                  leading: const Icon(
                    Icons.photo_library_outlined,
                    color: ColorsManager.mainColor,
                  ),
                  title: Text('services.photo_choose'.tr()),
                  onTap: () => Navigator.pop(ctx, ImageSource.gallery),
                ),
              ],
            ),
          ),
    );
    if (source == null) return;
    try {
      // Shrunk on the phone: a tire photo does not need 12 megapixels.
      final picked = await ImagePicker().pickImage(
        source: source,
        maxWidth: 1600,
        maxHeight: 1600,
        imageQuality: 75,
      );
      if (picked == null || !mounted) return;
      setState(() => _photos.add(picked.path));
    } catch (_) {
      if (mounted) _refuse('services.photo_failed'.tr());
    }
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

  Future<void> _submit({required bool skipVehicle}) async {
    if (_submitting) return;
    if (_timing == 'scheduled' && _scheduledFor == null) {
      _refuse('services.pick_schedule'.tr());
      return;
    }
    if (_timing == 'scheduled' &&
        _scheduledFor != null &&
        _scheduledFor!.isBefore(DateTime.now())) {
      _refuse('services.schedule_in_future'.tr());
      return;
    }
    final place = _place;
    if (place == null) {
      _refuse('services.location_required'.tr());
      return;
    }

    String? vehicleId;
    CarResponseModel? selectedCar;
    if (!skipVehicle) {
      selectedCar = context.read<MyCarsCubit>().selectedCar;
      if (selectedCar == null) {
        _refuse('home.select_vehicle'.tr());
        return;
      }
      vehicleId = selectedCar.sId;
    }

    setState(() {
      _submitting = true;
      _refusal = null;
    });
    try {
      final address = _addressLine;
      final result = await ServiceRequestApi.create(
        serviceType: widget.serviceType,
        timing: _timing,
        latitude: place.latitude,
        longitude: place.longitude,
        pinned: place.pinned,
        address: address,
        note: _note.text,
        customerVehicleId: vehicleId,
        skipVehicle: skipVehicle,
        scheduledFor: _scheduledFor,
        clientRequestId: _clientRequestIdFor(
          '${widget.serviceType}|$_timing|${_scheduledFor?.toIso8601String()}|'
          '${skipVehicle ? '' : vehicleId}|'
          '${place.latitude},${place.longitude}',
        ),
      );

      final sr = result['service_request'];
      final id = sr is Map ? (sr['id'] ?? sr['_id'])?.toString() : null;
      if (id == null || id.isEmpty) {
        throw Exception('Invalid service request response');
      }

      // The booking exists now; photos follow it. One that fails does not
      // undo the booking, the customer is told and can call.
      var photosFailed = 0;
      for (final path in _photos) {
        if (!await ServiceRequestApi.addPhoto(id, path)) photosFailed += 1;
      }

      final srMap = sr is Map ? Map<String, dynamic>.from(sr) : null;
      String? vehicleName =
          srMap == null ? null : vehicleNameFromBooking(srMap);
      String? vehiclePlate =
          srMap == null ? null : vehiclePlateFromBooking(srMap);
      if (selectedCar != null) {
        vehicleName ??=
            '${selectedCar.vehicleMake?.makeName ?? ''} ${selectedCar.vehicleModel?.modelName ?? ''}'
                .trim();
        vehiclePlate ??= selectedCar.plateNumber;
      }

      if (!mounted) return;
      if (photosFailed > 0) {
        AppSnackBars.errorSnackBar('services.photos_not_sent'.tr());
      }
      Navigator.pop(context);
      context.toNamed(
        Routes.serviceWaiting,
        arguments: ServiceWaitingArgs(
          requestId: id,
          serviceType: widget.serviceType,
          serviceLabel: widget.serviceLabel,
          timing: _timing,
          scheduledFor: _scheduledFor,
          vehicleName: vehicleName?.isEmpty == true ? null : vehicleName,
          vehiclePlate: vehiclePlate?.isEmpty == true ? null : vehiclePlate,
          address: address.isEmpty ? null : address,
        ),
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

  @override
  Widget build(BuildContext context) {
    // The details scroll; the two buttons stay in view under them.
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
                'services.book_title'.tr(
                  namedArgs: {
                    'service': widget.serviceLabel ?? widget.serviceType,
                  },
                ),
                style: TextStyles.font16RegularBlack.copyWith(
                  fontWeight: FontWeight.w700,
                  fontSize: 18.sp,
                ),
              ),
            ),
            InkWell(
              onTap: () => Navigator.pop(context),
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
        SizedBox(height: 16.h),
        _label('services.when_needed'.tr()),
        SizedBox(height: 8.h),
        if (_allowNow)
          Row(
            children: [
              Expanded(
                child: BookingChip(
                  label: 'services.timing_now'.tr(),
                  selected: _timing == 'immediate',
                  fill: true,
                  onTap:
                      () => setState(() {
                        _timing = 'immediate';
                        _scheduledFor = null;
                      }),
                ),
              ),
              SizedBox(width: 10.w),
              Expanded(
                child: BookingChip(
                  label: 'services.timing_schedule'.tr(),
                  selected: _timing == 'scheduled',
                  fill: true,
                  onTap: () => setState(() => _timing = 'scheduled'),
                ),
              ),
            ],
          )
        else
          Text(
            'services.schedule_only_hint'.tr(),
            style: TextStyles.font12RegularGrey.copyWith(height: 1.4),
          ),
        if (_timing == 'scheduled') ...[
          SizedBox(height: 16.h),
          BookingTimePicker(
            value: _scheduledFor,
            fullSlots: widget.fullSlots,
            onChanged: (when) => setState(() {
              _scheduledFor = when;
              _refusal = null;
            }),
          ),
        ],
        SizedBox(height: 18.h),
        _label('services.where'.tr()),
        SizedBox(height: 8.h),
        BookingPlaceCard(place: _place, locating: _locating, onTap: _choosePlace),
        SizedBox(height: 8.h),
        _field(
          controller: _addressDetails,
          hint: 'services.address_details_hint'.tr(),
          maxLength: 120,
        ),
        SizedBox(height: 18.h),
        Row(
          children: [
            Expanded(child: _label('home.select_vehicle'.tr())),
            SizedBox(width: 8.w),
            TextButton(
              onPressed: () => context.toNamed(Routes.myCars),
              style: TextButton.styleFrom(
                padding: EdgeInsets.zero,
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: Text(
                'home.add_new_car'.tr(),
                style: TextStyles.font14Medium.copyWith(
                  color: ColorsManager.mainColor,
                  decoration: TextDecoration.underline,
                ),
              ),
            ),
          ],
        ),
        SizedBox(height: 10.h),
        BlocBuilder<MyCarsCubit, MyCarsState>(
          builder: (context, state) {
            final cars = context.read<MyCarsCubit>().cars;
            final selected = context.read<MyCarsCubit>().selectedCar;
            if (state is LoadingGetMyCarsState && cars.isEmpty) {
              return Padding(
                padding: EdgeInsets.symmetric(vertical: 24.h),
                child: const Center(
                  child: CircularProgressIndicator(
                    color: ColorsManager.mainColor,
                  ),
                ),
              );
            }
            if (cars.isEmpty) {
              return Padding(
                padding: EdgeInsets.symmetric(vertical: 16.h),
                child: Text(
                  'home.no_vehicles_found'.tr(),
                  style: TextStyles.font14RegularGrey,
                ),
              );
            }
            return Column(
              children:
                  cars
                      .map(
                        (car) => Padding(
                          padding: EdgeInsets.only(bottom: 8.h),
                          child: BookingVehicleTile(
                            vehicle: car,
                            selected: selected?.sId == car.sId,
                            onTap:
                                () =>
                                    context.read<MyCarsCubit>().selectCar(car),
                          ),
                        ),
                      )
                      .toList(),
            );
          },
        ),
        SizedBox(height: 10.h),
        _label('services.note_label'.tr()),
        SizedBox(height: 8.h),
        _field(
          controller: _note,
          hint: 'services.note_hint'.tr(),
          maxLength: 500,
          lines: 3,
        ),
        // Only when the server accepts photos (off for now).
        if (PublicConfig.bookingPhotos) ...[
          SizedBox(height: 12.h),
          _PhotoRow(
            photos: _photos,
            onAdd: _photos.length >= maxBookingPhotos ? null : _addPhoto,
            onRemove: (path) => setState(() => _photos.remove(path)),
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
    return Row(
      children: [
        Expanded(
          child: OutlinedButton(
            onPressed: () => _submit(skipVehicle: true),
            style: OutlinedButton.styleFrom(
              padding: EdgeInsets.symmetric(vertical: 14.h),
              side: BorderSide(color: ColorsManager.border),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10.r),
              ),
            ),
            child: Text(
              'services.skip_vehicle'.tr(),
              style: TextStyles.font14Medium.copyWith(color: Colors.black87),
            ),
          ),
        ),
        SizedBox(width: 12.w),
        Expanded(
          child: ElevatedButton(
            onPressed: () => _submit(skipVehicle: false),
            style: ElevatedButton.styleFrom(
              backgroundColor: ColorsManager.mainColor,
              foregroundColor: Colors.white,
              elevation: 0,
              padding: EdgeInsets.symmetric(vertical: 14.h),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10.r),
              ),
            ),
            child: Text(
              'services.confirm_and_request'.tr(),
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
    int lines = 1,
  }) {
    final edge = OutlineInputBorder(
      borderRadius: BorderRadius.circular(10.r),
      borderSide: BorderSide(color: ColorsManager.border),
    );
    return TextField(
      controller: controller,
      maxLength: maxLength,
      minLines: lines,
      maxLines: lines,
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

/// Where the technician will come, with a way to change it.
class BookingPlaceCard extends StatelessWidget {
  final BookingPlace? place;
  final bool locating;
  final VoidCallback onTap;

  const BookingPlaceCard({
    super.key,
    required this.place,
    required this.locating,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final place = this.place;
    final String title;
    final String? subtitle;
    if (place == null) {
      title =
          locating ? 'services.locating'.tr() : 'services.location_choose'.tr();
      subtitle = locating ? null : 'services.location_choose_body'.tr();
    } else {
      title =
          place.pinned
              ? 'services.location_pinned'.tr()
              : 'services.location_current'.tr();
      subtitle = place.address.isEmpty ? null : place.address;
    }

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12.r),
      child: Container(
        padding: EdgeInsets.all(12.w),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(12.r),
          border: Border.all(color: ColorsManager.border),
        ),
        child: Row(
          children: [
            Icon(
              place == null && !locating
                  ? Icons.location_off_outlined
                  : Icons.place_outlined,
              color: ColorsManager.mainColor,
              size: 22.sp,
            ),
            SizedBox(width: 10.w),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyles.font14Medium.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (subtitle != null)
                    Text(
                      localDigits(subtitle),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyles.font12RegularGrey,
                    ),
                ],
              ),
            ),
            SizedBox(width: 8.w),
            // The address keeps most of the row however long this word is.
            ConstrainedBox(
              constraints: BoxConstraints(maxWidth: 90.w),
              child: Text(
                (place == null
                        ? 'services.location_set'
                        : 'services.location_change')
                    .tr(),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyles.font14Medium.copyWith(
                  color: ColorsManager.mainColor,
                  decoration: TextDecoration.underline,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The photos chosen so far, and a tile to add one more.
class _PhotoRow extends StatelessWidget {
  final List<String> photos;
  final VoidCallback? onAdd;
  final ValueChanged<String> onRemove;

  const _PhotoRow({
    required this.photos,
    required this.onAdd,
    required this.onRemove,
  });

  @override
  Widget build(BuildContext context) {
    final size = 64.w;
    final radius = BorderRadius.circular(10.r);
    return Wrap(
      spacing: 10.w,
      runSpacing: 10.w,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        for (final path in photos)
          SizedBox(
            width: size,
            height: size,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                Positioned.fill(
                  child: ClipRRect(
                    borderRadius: radius,
                    child:
                        path.startsWith('assets/')
                            ? Image.asset(path, fit: BoxFit.cover)
                            : Image.file(File(path), fit: BoxFit.cover),
                  ),
                ),
                PositionedDirectional(
                  top: -6,
                  end: -6,
                  child: Semantics(
                    button: true,
                    label: 'services.photo_remove'.tr(),
                    child: InkWell(
                      onTap: () => onRemove(path),
                      customBorder: const CircleBorder(),
                      child: Container(
                        width: 22,
                        height: 22,
                        decoration: BoxDecoration(
                          color: ColorsManager.blackColor,
                          shape: BoxShape.circle,
                          border: Border.all(color: Colors.white, width: 1.5),
                        ),
                        child: const Icon(
                          Icons.close,
                          size: 12,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        if (onAdd != null)
          InkWell(
            onTap: onAdd,
            borderRadius: radius,
            child: Container(
              height: size,
              padding: EdgeInsets.symmetric(horizontal: 14.w),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: radius,
                border: Border.all(color: ColorsManager.border),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.add_a_photo_outlined,
                    color: ColorsManager.mainColor,
                    size: 20.sp,
                  ),
                  SizedBox(width: 8.w),
                  Text(
                    (photos.isEmpty
                            ? 'services.photo_add'
                            : 'services.photo_add_more')
                        .tr(),
                    style: TextStyles.font12RegularGrey.copyWith(
                      color: ColorsManager.blackColor,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class BookingVehicleTile extends StatelessWidget {
  final CarResponseModel vehicle;
  final bool selected;
  final VoidCallback onTap;

  const BookingVehicleTile({
    super.key,
    required this.vehicle,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final make = vehicle.vehicleMake?.makeName ?? '';
    final model = vehicle.vehicleModel?.modelName ?? '';
    return InkWell(
      borderRadius: BorderRadius.circular(12.r),
      onTap: onTap,
      child: Container(
        padding: EdgeInsets.all(12.w),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(12.r),
          border: Border.all(
            color: selected ? ColorsManager.mainColor : ColorsManager.border,
            width: selected ? 1.5 : 1,
          ),
          color: selected ? ColorsManager.wash : Colors.white,
        ),
        child: Row(
          children: [
            Icon(
              selected ? Icons.check_circle : Icons.radio_button_unchecked,
              color:
                  selected ? ColorsManager.mainColor : ColorsManager.hintColor,
              size: 22.sp,
            ),
            SizedBox(width: 10.w),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '$make $model'.trim(),
                    style: TextStyles.font14Medium.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    'home.plate_label'.tr(
                      namedArgs: {'plate': vehicle.plateNumber ?? '—'},
                    ),
                    style: TextStyles.font12RegularGrey,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
