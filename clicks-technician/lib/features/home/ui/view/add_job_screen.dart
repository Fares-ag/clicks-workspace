import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/constants/job_types.dart';
import 'package:clicks_technician/core/components/app_button.dart';
import 'package:clicks_technician/core/components/vehicle_make_model_fields.dart';
import 'package:clicks_technician/core/config/tech_market.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/add_job_checks.dart';
import 'package:clicks_technician/features/home/ui/view/open_active_job_screen.dart';
import 'package:clicks_technician/features/welcome/logic/services/welcome_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:geolocator/geolocator.dart';

class AddJobScreen extends StatefulWidget {
  const AddJobScreen({super.key, required this.cubit});
  final HomeCubit cubit;

  /// The customer's number as the server takes it; see
  /// [addJobCustomerPhone].
  static ({String local, String countryCode})? customerPhone(String typed) =>
      addJobCustomerPhone(typed);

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

  /// What is wrong with each box, written under it in red after Create job
  /// is pressed; a box's note goes as soon as it is changed.
  final Map<AddJobField, String> _errors = {};
  final Map<AddJobField, GlobalKey> _boxKeys = {
    for (final f in AddJobField.values) f: GlobalKey(),
  };

  void _clearError(AddJobField field) {
    if (_errors.containsKey(field)) setState(() => _errors.remove(field));
  }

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
      _clearError(AddJobField.location);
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
    // A make or model typed in, not picked from the list, is kept as typed.
    final make = _useCatalog && vs != null ? vs.makeText : _make.text.trim();
    final model = _useCatalog && vs != null ? vs.modelText : _model.text.trim();

    final problems = addJobProblems(
      name: _name.text,
      phone: _phone.text,
      make: make,
      model: model,
      location: _location.text,
      issue: _issue.text,
      price: _price.text,
    );
    if (problems.isNotEmpty) {
      setState(() {
        _errors
          ..clear()
          ..addEntries(problems.map((p) => MapEntry(p.field, p.message)));
      });
      AppSnackBars.errorSnackBar(
        addJobSummary(problems),
        duration: const Duration(seconds: 5),
      );
      _showBox(problems.first.field);
      return;
    }
    final phone = AddJobScreen.customerPhone(_phone.text)!;
    // A price that could not be read used to be sent as 0.
    final price = PriceInput.parse(_price.text)!;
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

  /// Scrolls the first box to fix into view, under the bar at the top.
  void _showBox(AddJobField field) {
    FocusScope.of(context).unfocus();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final box = _boxKeys[field]?.currentContext;
      if (box == null || !box.mounted) return;
      Scrollable.ensureVisible(
        box,
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeOut,
        alignment: 0.1,
      );
    });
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
  InputDecoration _inputDeco(String label, {String? error}) {
    final radius = BorderRadius.circular(SanadRadius.field.r);
    final errorBorder = OutlineInputBorder(
      borderRadius: radius,
      borderSide: const BorderSide(color: SanadColors.red, width: 1.4),
    );
    return InputDecoration(
      labelText: label,
      errorText: error,
      errorMaxLines: 3,
      errorBorder: errorBorder,
      focusedErrorBorder: errorBorder,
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
  ///
  /// [check]: a box that must be right before Create job; its note is
  /// written under it and goes when it is changed.
  Widget _field(String label, TextEditingController c,
      {TextInputType? type,
      int maxLines = 1,
      bool code = false,
      AddJobField? check}) {
    return Padding(
      key: check == null ? null : _boxKeys[check],
      padding: EdgeInsets.only(bottom: 12.h),
      child: TextField(
        controller: c,
        keyboardType: type,
        maxLines: maxLines,
        textDirection: code ? TextDirection.ltr : null,
        style: _text(15, SanadColors.ink),
        decoration: _inputDeco(label, error: check == null ? null : _errors[check]),
        onChanged: check == null ? null : (_) => _clearError(check),
      ),
    );
  }

  Widget _locationField() {
    return Padding(
      key: _boxKeys[AddJobField.location],
      padding: EdgeInsets.only(bottom: 12.h),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          TextField(
            controller: _location,
            maxLines: 2,
            style: _text(15, SanadColors.ink),
            onChanged: (_) => _clearError(AddJobField.location),
            decoration: _inputDeco(
              t('Location *'),
              error: _errors[AddJobField.location],
            ).copyWith(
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
      // Every box is built (not only those on screen), so the first one to
      // fix can always be scrolled to.
      body: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 16.h),
        child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _field(t('Customer name *'), _name, check: AddJobField.name),
          _field(t('Phone *'), _phone,
              type: TextInputType.phone, code: true, check: AddJobField.phone),
          Column(
            key: _boxKeys[AddJobField.make],
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(key: _boxKeys[AddJobField.model], height: 0),
              VehicleMakeModelFields(
                key: _vehicleKey,
                acceptTyped: true,
                makeError: _errors[AddJobField.make],
                modelError: _errors[AddJobField.model],
                onChanged: (_, __) {
                  final vs = _vehicleKey.currentState;
                  if (vs == null) return;
                  if (vs.makeText.isNotEmpty) _clearError(AddJobField.make);
                  if (vs.modelText.isNotEmpty) _clearError(AddJobField.model);
                },
                onCatalogReady: (ok) => setState(() => _useCatalog = ok),
              ),
              if (!_useCatalog)
                VehicleMakeModelTextFields(
                  makeController: _make,
                  modelController: _model,
                  makeError: _errors[AddJobField.make],
                  modelError: _errors[AddJobField.model],
                  onChanged: () {
                    if (_make.text.trim().isNotEmpty) {
                      _clearError(AddJobField.make);
                    }
                    if (_model.text.trim().isNotEmpty) {
                      _clearError(AddJobField.model);
                    }
                  },
                ),
            ],
          ),
          _field(t('Year'), _year, type: TextInputType.number, code: true),
          _field(t('Plate'), _plate, code: true),
          _field(t('VIN'), _vin, code: true),
          _locationField(),
          _field(t('Issue *'), _issue, maxLines: 3, check: AddJobField.issue),
          _field(t('Price *'), _price,
              type: TextInputType.number, code: true, check: AddJobField.price),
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
