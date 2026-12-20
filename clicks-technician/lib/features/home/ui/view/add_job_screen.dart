import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/constants/job_types.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/components/vehicle_make_model_fields.dart';
import 'package:clicks_technician/core/config/tech_market.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/phone_input.dart';
import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/open_active_job_screen.dart';
import 'package:clicks_technician/features/welcome/logic/services/welcome_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:geolocator/geolocator.dart';

class AddJobScreen extends StatefulWidget {
  const AddJobScreen({super.key, required this.cubit});
  final HomeCubit cubit;

  /// The customer's number in the technician's country, as the server
  /// takes it: the local digits and the country code they go with. Null when
  /// it is not a mobile number of that country.
  ///
  /// Egypt: 10 digits after +20, typed with or without the leading 0 or
  /// with +20. Qatar (and any country without its own rule yet): the 8
  /// local digits, typed alone or with the country code in front ("974 5566
  /// 0364", "+974…", "00974…"; refused until 19 Dec 2026).
  static ({String local, String countryCode})? customerPhone(String typed) {
    if (TechMarket.code == 'EG') {
      final local = PhoneInput.egyptMobile(typed);
      return local == null ? null : (local: local, countryCode: '+20');
    }
    // Arabic digits become Western ones; 974 or 00974 in front is dropped.
    final phone = PhoneInput.localDigits(typed);
    return phone.length == 8 ? (local: phone, countryCode: '+974') : null;
  }

  @override
  State<AddJobScreen> createState() => _AddJobScreenState();
}

class _AddJobScreenState extends State<AddJobScreen> {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _make = TextEditingController();
  final _model = TextEditingController();
  final _year = TextEditingController();
  final _plate = TextEditingController();
  final _vin = TextEditingController();
  final _issue = TextEditingController();
  final _location = TextEditingController();
  final _price = TextEditingController();
  final _vehicleKey = GlobalKey<VehicleMakeModelFieldsState>();

  String _jobType = kJobTypes.first.value;
  bool _saving = false;
  bool _useCatalog = true;
  bool _fetchingLocation = false;

  @override
  void dispose() {
    for (final c in [
      _name,
      _phone,
      _make,
      _model,
      _year,
      _plate,
      _vin,
      _issue,
      _location,
      _price,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _useCurrentLocation() async {
    if (_fetchingLocation) return;
    setState(() => _fetchingLocation = true);
    try {
      final position = await WelcomeService.determinePosition();
      final lat = position.latitude.toStringAsFixed(6);
      final lng = position.longitude.toStringAsFixed(6);
      var label = '$lat, $lng';
      try {
        final res = await DioHelper.getData(
          url: EndPoints.mapsGeocode,
          query: {
            'latlng': '$lat,$lng',
            'region': TechMarket.code.toLowerCase(),
          },
        );
        final results = res.data is Map ? res.data['results'] : null;
        if (results is List && results.isNotEmpty) {
          final formatted = results.first['formatted_address']?.toString();
          if (formatted != null && formatted.isNotEmpty) {
            label = '$formatted ($lat, $lng)';
          }
        }
      } catch (_) {}
      _location.text = label;
      if (mounted) {
        AppSnackBars.successSnackBar(t('Current location added'));
      }
    } catch (e) {
      if (!mounted) return;
      final message = e.toString().replaceFirst('Exception: ', '');
      if (message.contains('Location services are disabled')) {
        AppSnackBars.errorSnackBar(
          t('Turn on location services to use GPS'),
        );
        await Geolocator.openLocationSettings();
      } else if (message.contains('permanently denied')) {
        AppSnackBars.errorSnackBar(
          t('Allow location in Settings to use GPS'),
        );
        await Geolocator.openAppSettings();
      } else if (message.contains('denied')) {
        AppSnackBars.errorSnackBar(
          t('Allow location in Settings to use GPS'),
        );
      } else {
        // Whatever else went wrong is not the technician's to read in
        // English: say what they can act on.
        AppSnackBars.errorSnackBar(t('Could not get current location'));
      }
    } finally {
      if (mounted) setState(() => _fetchingLocation = false);
    }
  }

  Future<void> _submit() async {
    final vs = _vehicleKey.currentState;
    final make = _useCatalog && vs != null ? vs.make : _make.text.trim();
    final model = _useCatalog && vs != null ? vs.model : _model.text.trim();

    if (_name.text.trim().isEmpty ||
        _phone.text.trim().isEmpty ||
        make.isEmpty ||
        model.isEmpty ||
        _issue.text.trim().isEmpty ||
        _location.text.trim().isEmpty ||
        _price.text.trim().isEmpty) {
      AppSnackBars.errorSnackBar(t('Fill all required fields'));
      return;
    }
    final phone = AddJobScreen.customerPhone(_phone.text);
    if (phone == null) {
      AppSnackBars.errorSnackBar(
        t("The customer's number is not a valid mobile number."),
      );
      return;
    }
    // A price that could not be read used to be sent as 0.
    final price = PriceInput.parse(_price.text);
    if (price == null) {
      AppSnackBars.errorSnackBar(
        t('Enter the price in digits, for example 150 or 150.50'),
      );
      return;
    }
    setState(() => _saving = true);
    final ok = await widget.cubit.createJobCard({
      'clientName': _name.text.trim(),
      'clientMobileNumber': phone.local,
      'countryCode': phone.countryCode,
      'vehicleMake': make,
      'vehicleModel': model,
      // Stored with Western digits whatever keyboard they were typed on;
      // a year in Arabic digits used to be dropped without a word.
      if (int.tryParse(storedDigits(_year.text).trim()) != null)
        'vehicleYear': int.parse(storedDigits(_year.text).trim()),
      'licensePlate': storedDigits(_plate.text).trim(),
      'vinNumber': storedDigits(_vin.text).trim(),
      'issue': _issue.text.trim(),
      'location': _location.text.trim(),
      // In UTC, marked as such. Phone time with no zone was read by the
      // server as its own time, which put the job three hours ahead.
      'dateTime': DateTime.now().toUtc().toIso8601String(),
      'jobType': _jobType,
      'price': price,
    });
    if (!mounted) return;
    setState(() => _saving = false);
    if (ok) {
      AppSnackBars.successSnackBar(t('Job created — you can start now'));
      Navigator.pop(context);
      await openActiveJobScreen(context, widget.cubit);
    } else {
      AppSnackBars.errorSnackBar(
        widget.cubit.lastActionError ?? t('Failed to create job'),
      );
    }
  }

  static TextStyle _text(double size, Color color,
          {FontWeight weight = FontWeight.w400}) =>
      TextStyle(
        fontFamily: 'Poppins',
        fontSize: size.sp,
        fontWeight: weight,
        color: color,
      );

  /// White field, grey hairline, red when focused; the label sits inside
  /// like the make and model fields above it.
  InputDecoration _inputDeco(String label) {
    final radius = BorderRadius.circular(SanadRadius.field.r);
    return InputDecoration(
      labelText: label,
      labelStyle: _text(14, SanadColors.muted),
      floatingLabelStyle: _text(14, SanadColors.red, weight: FontWeight.w600),
      contentPadding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 14.h),
      enabledBorder: OutlineInputBorder(
        borderRadius: radius,
        borderSide: const BorderSide(color: SanadColors.fieldLine),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: radius,
        borderSide: const BorderSide(color: SanadColors.red, width: 1.2),
      ),
      border: OutlineInputBorder(
        borderRadius: radius,
        borderSide: const BorderSide(color: SanadColors.fieldLine),
      ),
      filled: true,
      fillColor: SanadColors.ground,
    );
  }

  /// [code]: a number or a code (phone, year, plate, VIN, price). It is
  /// typed and read left to right in Arabic too: "1234-A" was drawn as
  /// "A-1234" while typing.
  Widget _field(String label, TextEditingController c,
      {TextInputType? type, int maxLines = 1, bool code = false}) {
    return Padding(
      padding: EdgeInsets.only(bottom: 12.h),
      child: TextField(
        controller: c,
        keyboardType: type,
        maxLines: maxLines,
        textDirection: code ? TextDirection.ltr : null,
        style: _text(15, SanadColors.ink),
        decoration: _inputDeco(label),
      ),
    );
  }

  Widget _locationField() {
    return Padding(
      padding: EdgeInsets.only(bottom: 12.h),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(
            controller: _location,
            maxLines: 2,
            style: _text(15, SanadColors.ink),
            decoration: _inputDeco(t('Location *')).copyWith(
              hintText: t('Address, lat/lng, or Google Maps / Waze link'),
              hintStyle: _text(13, SanadColors.faint),
              suffixIcon: IconButton(
                tooltip: t('Use current location'),
                onPressed:
                    _fetchingLocation || _saving ? null : _useCurrentLocation,
                icon: _fetchingLocation
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: SanadColors.red,
                        ),
                      )
                    : const Icon(Icons.my_location, color: SanadColors.red),
              ),
            ),
          ),
          SizedBox(height: 8.h),
          OutlinedButton.icon(
            onPressed: _fetchingLocation || _saving ? null : _useCurrentLocation,
            icon: _fetchingLocation
                ? SizedBox(
                    width: 18.w,
                    height: 18.w,
                    child: const CircularProgressIndicator(
                      strokeWidth: 2,
                      color: SanadColors.red,
                    ),
                  )
                : Icon(Icons.my_location, size: 18.sp, color: SanadColors.red),
            label: Text(
              _fetchingLocation
                  ? t('Getting location…')
                  : t('Use current location'),
              style: _text(14, SanadColors.ink, weight: FontWeight.w600),
            ),
            style: OutlinedButton.styleFrom(
              foregroundColor: SanadColors.ink,
              side: const BorderSide(color: SanadColors.fieldLine),
              backgroundColor: SanadColors.ground,
              minimumSize: Size(0, SanadSizes.buttonHeight.h),
              padding: EdgeInsets.symmetric(horizontal: 12.w),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(SanadRadius.button.r),
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: t('Add job')),
      body: ListView(
        padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 16.h),
        children: [
          _field(t('Customer name *'), _name),
          _field(t('Phone *'), _phone,
              type: TextInputType.phone, code: true),
          VehicleMakeModelFields(
            key: _vehicleKey,
            onCatalogReady: (ok) => setState(() => _useCatalog = ok),
          ),
          if (!_useCatalog)
            VehicleMakeModelTextFields(
              makeController: _make,
              modelController: _model,
            ),
          _field(t('Year'), _year, type: TextInputType.number, code: true),
          _field(t('Plate'), _plate, code: true),
          _field(t('VIN'), _vin, code: true),
          _locationField(),
          _field(t('Issue *'), _issue, maxLines: 3),
          _field(t('Price *'), _price,
              type: TextInputType.number, code: true),
          DropdownButtonFormField<String>(
            value: _jobType,
            dropdownColor: SanadColors.ground,
            borderRadius: BorderRadius.circular(SanadRadius.field.r),
            icon: const Icon(
              Icons.keyboard_arrow_down_rounded,
              color: SanadColors.muted,
            ),
            style: _text(15, SanadColors.ink),
            decoration: _inputDeco(t('Job type')),
            items: kJobTypes
                .map(
                  (type) => DropdownMenuItem(
                    value: type.value,
                    child: Text(jobTypeLabel(type.value)),
                  ),
                )
                .toList(),
            onChanged: (v) =>
                setState(() => _jobType = v ?? kJobTypes.first.value),
          ),
        ],
      ),
      // "Create job" stays in reach at the foot of the page.
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(
          color: SanadColors.ground,
          border: Border(top: BorderSide(color: SanadColors.line)),
        ),
        padding: EdgeInsets.fromLTRB(16.w, 12.h, 16.w, 12.h),
        child: SafeArea(
          top: false,
          child: AppButton(
            isLoading: _saving,
            onPressed: _saving ? null : _submit,
            label: t('Create job'),
            width: double.infinity,
            margin: 0,
            bgColor: SanadColors.red,
            textColor: Colors.white,
            height: SanadSizes.buttonHeight.h,
          ),
        ),
      ),
    );
  }
}
