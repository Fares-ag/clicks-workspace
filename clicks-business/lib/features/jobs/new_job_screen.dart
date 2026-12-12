import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:geolocator/geolocator.dart';
import 'package:intl/intl.dart';

import '../../core/components/sanad_widgets.dart';
import '../../core/components/vehicle_make_model_fields.dart';
import '../../core/constants/job_types.dart';
import '../../core/helper/phone_utils.dart';
import '../../core/motion/press_scale.dart';
import '../../core/theme/app_colors.dart';
import 'jobs_cubit.dart';

class NewJobScreen extends StatefulWidget {
  const NewJobScreen({super.key});

  @override
  State<NewJobScreen> createState() => _NewJobScreenState();
}

class _NewJobScreenState extends State<NewJobScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _yearCtrl = TextEditingController();
  final _plateCtrl = TextEditingController();
  final _vinCtrl = TextEditingController();
  final _issueCtrl = TextEditingController();
  final _locationCtrl = TextEditingController();
  final _priceCtrl = TextEditingController();
  final _makeCtrl = TextEditingController();
  final _modelCtrl = TextEditingController();
  final _vehicleKey = GlobalKey<VehicleMakeModelFieldsState>();

  final String _countryCode = defaultCountryCode;
  bool _useCatalog = true;
  String? _jobType = kJobTypes.first.value;
  DateTime? _dateTime;
  String? _phoneError;
  bool _locating = false;

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _emailCtrl.dispose();
    _yearCtrl.dispose();
    _plateCtrl.dispose();
    _vinCtrl.dispose();
    _issueCtrl.dispose();
    _locationCtrl.dispose();
    _priceCtrl.dispose();
    _makeCtrl.dispose();
    _modelCtrl.dispose();
    super.dispose();
  }

  Future<void> _useCurrentLocation() async {
    setState(() => _locating = true);
    try {
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Location permission denied')),
          );
        }
        return;
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
        ),
      );
      _locationCtrl.text =
          '${pos.latitude.toStringAsFixed(6)}, ${pos.longitude.toStringAsFixed(6)}';
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('Could not get location: $e')));
      }
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  void _onPhoneChanged(String value) {
    final local = toLocalDigits(value, _countryCode);
    if (_phoneCtrl.text != local) {
      _phoneCtrl.value = TextEditingValue(
        text: local,
        selection: TextSelection.collapsed(offset: local.length),
      );
    }
    setState(() {
      if (local.isNotEmpty && !isValidLocalPhone(local)) {
        _phoneError = 'Enter the 8-digit local number (without +974)';
      } else {
        _phoneError = null;
      }
    });
  }

  Future<void> _pickDateTime() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: _dateTime ?? now,
      firstDate: DateTime(now.year - 1),
      lastDate: DateTime(now.year + 2),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_dateTime ?? now),
    );
    if (time == null || !mounted) return;
    setState(() {
      _dateTime = DateTime(
        date.year,
        date.month,
        date.day,
        time.hour,
        time.minute,
      );
    });
  }

  void _submit(BuildContext context) {
    final phoneOk = isValidLocalPhone(
      toLocalDigits(_phoneCtrl.text, _countryCode),
    );
    if (_dateTime == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Date & time is required')),
      );
      return;
    }
    if (!phoneOk) {
      setState(() {
        _phoneError =
            'Phone number must be exactly 8 digits (without country code)';
      });
      return;
    }
    if (!_formKey.currentState!.validate()) {
      return;
    }
    final yearRaw = _yearCtrl.text.trim();
    final vs = _vehicleKey.currentState;
    final make = _useCatalog && vs != null ? vs.make : _makeCtrl.text.trim();
    final model = _useCatalog && vs != null ? vs.model : _modelCtrl.text.trim();
    if (make.isEmpty || model.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Vehicle make and model are required')),
      );
      return;
    }
    context.read<JobsCubit>().createJob(
      clientName: _nameCtrl.text,
      clientMobileLocal: _phoneCtrl.text,
      countryCode: _countryCode,
      clientEmail: _emailCtrl.text,
      vehicleMake: make,
      vehicleModel: model,
      vehicleYear: yearRaw.isEmpty ? null : int.tryParse(yearRaw),
      licensePlate: _plateCtrl.text,
      vinNumber: _vinCtrl.text,
      issue: _issueCtrl.text,
      location: _locationCtrl.text,
      jobType: _jobType!,
      price: double.parse(_priceCtrl.text.trim()),
      dateTime: _dateTime!,
    );
  }

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (_) => JobsCubit(),
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        value: SystemUiOverlayStyle.dark,
        child: BlocConsumer<JobsCubit, JobsState>(
          listener: (context, state) {
            // The newest message replaces the one showing, so the answer
            // to this tap is the one on screen.
            if (state is JobsCreateSuccess) {
              ScaffoldMessenger.of(context)
                ..hideCurrentSnackBar()
                ..showSnackBar(
                const SnackBar(
                  content: Text(
                    'Request submitted. Sanad RSA will review it and assign a technician.',
                  ),
                ),
              );
              Navigator.of(context).pop(true);
            } else if (state is JobsError) {
              ScaffoldMessenger.of(context)
                ..hideCurrentSnackBar()
                ..showSnackBar(SnackBar(content: Text(state.message)));
            }
          },
          builder: (context, state) {
            final loading = state is JobsSubmitting;
            return Scaffold(
              backgroundColor: AppColors.pageBackground,
              body: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SafeArea(
                    bottom: false,
                    child: PageHeader(title: 'New Request'),
                  ),
                  Expanded(child: _formBody()),
                ],
              ),
              // The Submit bar is the page's bottom bar, so messages pop up
              // above it instead of covering it; it rides on top of the
              // keyboard while one is open.
              bottomNavigationBar: Padding(
                padding: EdgeInsets.only(
                  bottom: MediaQuery.viewInsetsOf(context).bottom,
                ),
                child: _footer(context, loading),
              ),
            );
          },
        ),
      ),
    );
  }

  Widget _formBody() {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 24),
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SectionLabel(
              icon: Icons.person_outline_rounded,
              text: 'Client Details:',
            ),
            const SizedBox(height: 12),
            _field(_nameCtrl, 'Client Name *', validator: _req),
            const SizedBox(height: 12),
            _phoneField(),
            const SizedBox(height: 12),
            _field(
              _emailCtrl,
              'Client Email Address',
              keyboard: TextInputType.emailAddress,
            ),
            const SizedBox(height: 12),
            VehicleMakeModelFields(
              key: _vehicleKey,
              onCatalogReady: (ok) => setState(() => _useCatalog = ok),
            ),
            if (!_useCatalog) ...[
              VehicleMakeModelTextFields(
                makeController: _makeCtrl,
                modelController: _modelCtrl,
              ),
              const SizedBox(height: 12),
            ],
            _field(
              _yearCtrl,
              'Vehicle Year',
              keyboard: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            ),
            const SizedBox(height: 12),
            _field(_plateCtrl, 'License Plate'),
            const SizedBox(height: 12),
            _field(_vinCtrl, 'VIN Number'),
            const SizedBox(height: 24),
            const SectionLabel(icon: Icons.build_outlined, text: 'Job Details:'),
            const SizedBox(height: 12),
            _field(
              _locationCtrl,
              'Location *',
              maxLines: 2,
              validator: _req,
              helperText: 'Address, lat/lng, or Google Maps / Waze link',
              suffix: IconButton(
                tooltip: 'Use current location',
                onPressed: _locating ? null : _useCurrentLocation,
                icon: const Icon(Icons.my_location, color: AppColors.primary),
              ),
            ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: _locating ? null : _useCurrentLocation,
              icon:
                  _locating
                      ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                      : const Icon(
                        Icons.my_location,
                        size: 20,
                        color: AppColors.primary,
                      ),
              label: Text(
                _locating ? 'Getting location…' : 'Use current location',
              ),
            ),
            const SizedBox(height: 12),
            _dateField(),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              // Only this dropdown changes the job type, so the first value
              // is all it needs to be given.
              initialValue:
                  _jobType != null && kJobTypes.any((t) => t.value == _jobType)
                      ? _jobType
                      : null,
              isExpanded: true,
              icon: const Icon(Icons.keyboard_arrow_down_rounded),
              decoration: const InputDecoration(labelText: 'Type of Job *'),
              style: _inputText,
              items: [
                for (final t in kJobTypes)
                  DropdownMenuItem(value: t.value, child: Text(t.label)),
              ],
              onChanged: (v) => setState(() => _jobType = v),
              validator: (v) => (v == null || v.isEmpty) ? 'Required' : null,
            ),
            const SizedBox(height: 12),
            _field(
              _priceCtrl,
              'Price *',
              keyboard: TextInputType.number,
              inputFormatters: [
                FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
              ],
              validator: (v) {
                if (v == null || v.trim().isEmpty) return 'Required';
                final p = double.tryParse(v.trim());
                if (p == null || !p.isFinite || p <= 0) {
                  return 'Enter a price greater than 0';
                }
                return null;
              },
            ),
            const SizedBox(height: 12),
            _field(_issueCtrl, 'Issue *', maxLines: 3, validator: _req),
            const SizedBox(height: 10),
            const Text(
              'Sanad RSA reviews each request and assigns a technician.',
              style: TextStyle(
                fontFamily: AppFonts.family,
                fontSize: 12,
                color: AppColors.muted,
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Submit request, always in view at the bottom of the page.
  Widget _footer(BuildContext context, bool loading) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(top: BorderSide(color: Color(0xFFF0F0F2))),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          child: PressScale(
            enabled: !loading,
            child: FilledButton(
              onPressed: loading ? null : () => _submit(context),
              child:
                  loading
                      ? const SizedBox(
                        height: 22,
                        width: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                      : const Text('Submit request'),
            ),
          ),
        ),
      ),
    );
  }

  Widget _dateField() {
    final value =
        _dateTime == null
            ? ''
            : DateFormat('MMM d, yyyy - h:mm a', 'en_US').format(_dateTime!);
    return InkWell(
      onTap: _pickDateTime,
      borderRadius: BorderRadius.circular(AppShape.field),
      child: InputDecorator(
        isEmpty: _dateTime == null,
        decoration: const InputDecoration(
          labelText: 'Date & Time *',
          suffixIcon: Icon(Icons.calendar_today_outlined, size: 20),
        ),
        child: Text(value, style: _inputText),
      ),
    );
  }

  Widget _phoneField() {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 92,
          child: InputDecorator(
            decoration: const InputDecoration(),
            child: Text(
              _countryCode,
              textAlign: TextAlign.center,
              style: _inputText.copyWith(fontWeight: FontWeight.w600),
            ),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: TextFormField(
            controller: _phoneCtrl,
            keyboardType: TextInputType.phone,
            style: _inputText,
            inputFormatters: [
              FilteringTextInputFormatter.digitsOnly,
              LengthLimitingTextInputFormatter(8),
            ],
            onChanged: _onPhoneChanged,
            validator: (v) {
              if (v == null || v.trim().isEmpty) return 'Required';
              if (!isValidLocalPhone(toLocalDigits(v, _countryCode))) {
                return 'Must be 8 digits';
              }
              return null;
            },
            decoration: InputDecoration(
              labelText: 'Client Phone Number *',
              errorText: _phoneError,
              errorMaxLines: 2,
            ),
          ),
        ),
      ],
    );
  }

  String? _req(String? v) =>
      (v == null || v.trim().isEmpty) ? 'Required' : null;

  static const _inputText = TextStyle(
    fontFamily: AppFonts.family,
    fontSize: 15,
    color: AppColors.textPrimary,
  );

  Widget _field(
    TextEditingController ctrl,
    String label, {
    TextInputType? keyboard,
    int maxLines = 1,
    String? Function(String?)? validator,
    List<TextInputFormatter>? inputFormatters,
    String? helperText,
    Widget? suffix,
  }) {
    return TextFormField(
      controller: ctrl,
      keyboardType: keyboard,
      maxLines: maxLines,
      validator: validator,
      inputFormatters: inputFormatters,
      style: _inputText,
      decoration: InputDecoration(
        labelText: label,
        alignLabelWithHint: maxLines > 1,
        helperText: helperText,
        helperMaxLines: 2,
        suffixIcon: suffix,
      ),
    );
  }
}
