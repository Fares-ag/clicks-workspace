import 'package:clicks_technician/core/components/vehicle_make_model_fields.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/package_sale.dart';
import '../data/package_sales_api.dart';
import 'choose_package_screen.dart';
import 'sale_parts.dart';

/// Step 1: find the customer by phone and pick the car. Not tied to a job:
/// opened from Settings > Sell a package.
class FindCustomerScreen extends StatefulWidget {
  const FindCustomerScreen({super.key});

  static Route<void> route() =>
      saleRoute('find', (_) => const FindCustomerScreen());

  @override
  State<FindCustomerScreen> createState() => _FindCustomerScreenState();
}

class _FindCustomerScreenState extends State<FindCustomerScreen> {
  final _phone = TextEditingController();
  bool _searching = false;
  String? _error;
  CustomerLookup? _result;
  String? _carId;

  @override
  void dispose() {
    _phone.dispose();
    super.dispose();
  }

  String get _typed =>
      storedDigits(_phone.text).replaceAll(RegExp(r'[^0-9+]'), '');

  /// What is sent: 8 digits are a Qatar number.
  String get _query {
    final digits = _typed;
    if (digits.startsWith('+')) return digits;
    if (digits.startsWith('00')) return '+${digits.substring(2)}';
    return digits;
  }

  Future<void> _find() async {
    final query = _query;
    if (query.replaceAll('+', '').length < 8) {
      setState(() => _error = t('Enter the customer\'s full mobile number.'));
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _searching = true;
      _error = null;
    });
    final res = await PackageSalesApi.findCustomer(query);
    if (!mounted) return;
    setState(() {
      _searching = false;
      if (!res.ok) {
        _error = res.error;
        _result = null;
        return;
      }
      _result = res.value;
      _carId = null;
      final cars = res.value!.cars;
      // One car: chosen already.
      if (cars.length == 1) _carId = cars.first.id;
    });
  }

  void _show(CustomerLookup lookup) {
    setState(() {
      _result = lookup;
      _carId = lookup.cars.isEmpty ? null : lookup.cars.last.id;
    });
  }

  Future<void> _addCustomer() async {
    final phone = _result?.phone.isNotEmpty == true ? _result!.phone : _query;
    final lookup = await Navigator.of(
      context,
    ).push<CustomerLookup>(NewCustomerScreen.route(phone: phone));
    if (lookup != null && mounted) {
      _show(lookup);
      _next();
    }
  }

  Future<void> _addCar() async {
    final customer = _result?.customer;
    if (customer == null) return;
    final lookup = await Navigator.of(context).push<CustomerLookup>(
      NewCustomerScreen.route(phone: customer.phone, customer: customer),
    );
    if (lookup != null && mounted) _show(lookup);
  }

  void _next() {
    final customer = _result?.customer;
    final car = _result?.cars.where((c) => c.id == _carId).firstOrNull;
    if (customer == null || car == null) return;
    Navigator.of(
      context,
    ).push(ChoosePackageScreen.route(customer: customer, car: car));
  }

  @override
  Widget build(BuildContext context) {
    final result = _result;
    final customer = result?.customer;
    return SaleStep(
      title: t('Sell a package'),
      button:
          customer == null
              ? SaleButton(
                label: t('Find customer'),
                loading: _searching,
                onPressed: _find,
              )
              : SaleButton(
                label: t('Next: choose a package'),
                onPressed: _carId == null ? null : _next,
              ),
      children: [
        Text(
          t('Customer\'s phone number'),
          style: saleText(13.5, SanadColors.muted, weight: FontWeight.w600),
        ),
        SizedBox(height: 6.h),
        TextField(
          key: const ValueKey('sale-phone'),
          controller: _phone,
          keyboardType: TextInputType.phone,
          textInputAction: TextInputAction.search,
          inputFormatters: [
            FilteringTextInputFormatter.allow(RegExp(r'[0-9+٠-٩ ]')),
          ],
          style: saleText(17, SanadColors.ink, weight: FontWeight.w600),
          onChanged: (_) {
            if (_result != null || _error != null) {
              setState(() {
                _result = null;
                _error = null;
              });
            }
          },
          onSubmitted: (_) => _find(),
          decoration: saleField(
            hint: t('5512 3344'),
            error: _error,
            prefix: Padding(
              padding: EdgeInsetsDirectional.only(start: 14.w, end: 8.w),
              child: Text(
                ltrText('+974'),
                style: saleText(15, SanadColors.muted, weight: FontWeight.w600),
              ),
            ),
          ).copyWith(
            suffixIcon: IconButton(
              tooltip: t('Find customer'),
              icon: const Icon(Icons.search, color: SanadColors.red),
              onPressed: _searching ? null : _find,
            ),
          ),
        ),
        if (result != null && customer != null) ...[
          SizedBox(height: 14.h),
          _CustomerCard(customer: customer),
          SizedBox(height: 16.h),
          Text(
            t('Which car?'),
            style: saleText(13.5, SanadColors.muted, weight: FontWeight.w600),
          ),
          SizedBox(height: 6.h),
          if (result.cars.isEmpty)
            Padding(
              padding: EdgeInsets.symmetric(vertical: 6.h),
              child: Text(
                t('No car on this account yet. Add one.'),
                style: saleText(13.5, SanadColors.muted),
              ),
            ),
          for (final car in result.cars) ...[
            _CarTile(
              car: car,
              selected: car.id == _carId,
              onTap: () => setState(() => _carId = car.id),
            ),
            SizedBox(height: 8.h),
          ],
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(
              onPressed: _addCar,
              icon: const Icon(Icons.add, color: SanadColors.red),
              label: Text(
                t('Add another car'),
                style: saleText(14, SanadColors.red, weight: FontWeight.w600),
              ),
            ),
          ),
        ],
        if (result != null && !result.found) ...[
          SizedBox(height: 14.h),
          SanadCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  t('{phone} is not in Sanad RSA yet.', {
                    'phone': ltrText(result.phone),
                  }),
                  style: saleText(
                    14.5,
                    SanadColors.ink,
                    weight: FontWeight.w600,
                  ),
                ),
                SizedBox(height: 4.h),
                Text(
                  t(
                    'Add them with their name, car and plate. They sign in to the app later with a code sent to this number.',
                  ),
                  style: saleText(13, SanadColors.muted, height: 1.4),
                ),
                SizedBox(height: 10.h),
                SaleButton(
                  label: t('Add a new customer'),
                  onPressed: _addCustomer,
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _CustomerCard extends StatelessWidget {
  const _CustomerCard({required this.customer});

  final SaleCustomer customer;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      child: Row(
        children: [
          Container(
            width: 44.r,
            height: 44.r,
            alignment: Alignment.center,
            decoration: const BoxDecoration(
              color: SanadColors.redWash,
              shape: BoxShape.circle,
            ),
            child: Text(
              customer.initials,
              style: saleText(15, SanadColors.red, weight: FontWeight.w700),
            ),
          ),
          SizedBox(width: 12.w),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  customer.name,
                  style: saleText(
                    15.5,
                    SanadColors.ink,
                    weight: FontWeight.w700,
                  ),
                ),
                Text(
                  customer.hasApp
                      ? t('Has the Sanad RSA app')
                      : t('No app yet'),
                  style: saleText(12.5, SanadColors.muted),
                ),
              ],
            ),
          ),
          SanadPill(t('Found'), tone: SanadTone.green),
        ],
      ),
    );
  }
}

class _CarTile extends StatelessWidget {
  const _CarTile({
    required this.car,
    required this.selected,
    required this.onTap,
  });

  final SaleCar car;
  final bool selected;
  final VoidCallback onTap;

  String get _line {
    // Only a Fawran sale waits (for finance) before it is paid.
    if (car.waitingSaleId != null) {
      return t('{plan}: Fawran waiting for finance', {
        'plan': car.waitingPlanName,
      });
    }
    if (car.packages.isEmpty) return t('No package');
    return car.packages
        .map(
          (p) =>
              p.endsAt == null
                  ? p.shownName
                  : t('Has {plan} until {date}', {
                    'plan': p.shownName,
                    'date': saleDate(p.endsAt),
                  }),
        )
        .join(saleSep);
  }

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      onTap: onTap,
      color: selected ? SanadColors.redWash : SanadColors.card,
      borderColor: selected ? SanadColors.red : SanadColors.line,
      child: Row(
        children: [
          Icon(
            selected ? Icons.radio_button_checked : Icons.radio_button_off,
            color: selected ? SanadColors.red : SanadColors.faint,
            size: 22.r,
          ),
          SizedBox(width: 10.w),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  car.title.isEmpty ? t('Car') : car.title,
                  style: saleText(
                    14.5,
                    SanadColors.ink,
                    weight: FontWeight.w600,
                  ),
                ),
                Text(_line, style: saleText(12.5, SanadColors.muted)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// A customer who is not in Sanad RSA yet (name, car, plate), or another
/// car for one who is ([customer] given). Returns the customer and cars.
class NewCustomerScreen extends StatefulWidget {
  const NewCustomerScreen({super.key, required this.phone, this.customer});

  final String phone;
  final SaleCustomer? customer;

  static Route<CustomerLookup> route({
    required String phone,
    SaleCustomer? customer,
  }) => saleRoute(
    'new-customer',
    (_) => NewCustomerScreen(phone: phone, customer: customer),
  );

  @override
  State<NewCustomerScreen> createState() => _NewCustomerScreenState();
}

class _NewCustomerScreenState extends State<NewCustomerScreen> {
  final _name = TextEditingController();
  final _year = TextEditingController();
  final _plate = TextEditingController();
  final _car = GlobalKey<VehicleMakeModelFieldsState>();
  bool _saving = false;
  String? _error;
  String? _nameError;
  String? _carError;
  String? _yearError;
  String? _plateError;

  bool get _newCustomer => widget.customer == null;

  @override
  void dispose() {
    _name.dispose();
    _year.dispose();
    _plate.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final makeId = _car.currentState?.makeId ?? '';
    final modelId = _car.currentState?.modelId ?? '';
    final year = int.tryParse(storedDigits(_year.text).trim()) ?? 0;
    final plate = storedDigits(_plate.text).trim();
    final words = _name.text
        .trim()
        .split(RegExp(r'\s+'))
        .where((w) => w.isNotEmpty);
    final latest = DateTime.now().year + 1;
    setState(() {
      _error = null;
      _nameError =
          _newCustomer && words.length < 2
              ? t('Enter the customer\'s first and last name.')
              : null;
      _carError =
          makeId.isEmpty || modelId.isEmpty
              ? t('Choose the car\'s make and model from the list.')
              : null;
      _yearError =
          year < 1950 || year > latest ? t('Enter the car\'s year.') : null;
      _plateError = plate.isEmpty ? t('Enter the plate number.') : null;
    });
    if (_nameError != null ||
        _carError != null ||
        _yearError != null ||
        _plateError != null) {
      return;
    }
    setState(() => _saving = true);
    final car = NewCar(
      makeId: makeId,
      modelId: modelId,
      year: year,
      plate: plate,
    );
    final res =
        _newCustomer
            ? await PackageSalesApi.createCustomer(
              phone: widget.phone,
              name: _name.text,
              car: car,
            )
            : await PackageSalesApi.addCar(widget.customer!.id, car);
    if (!mounted) return;
    setState(() => _saving = false);
    if (!res.ok) {
      setState(() {
        if (res.code == 'PLATE_ALREADY_REGISTERED' ||
            res.code == 'VEHICLE_PLATE_REQUIRED') {
          _plateError = res.error;
        } else {
          _error = res.error;
        }
      });
      return;
    }
    Navigator.of(context).pop(res.value);
  }

  Widget _label(String text) => Padding(
    padding: EdgeInsets.only(top: 14.h, bottom: 6.h),
    child: Text(
      text,
      style: saleText(13.5, SanadColors.muted, weight: FontWeight.w600),
    ),
  );

  @override
  Widget build(BuildContext context) {
    return SaleStep(
      title: _newCustomer ? t('New customer') : t('Add a car'),
      button: SaleButton(
        label: _newCustomer ? t('Next: choose a package') : t('Add car'),
        loading: _saving,
        onPressed: _save,
      ),
      children: [
        Text(
          _newCustomer
              ? t(
                '{phone} is not in Sanad RSA yet. Fill in three things and we make their account.',
                {'phone': ltrText(widget.phone)},
              )
              : t('A car for {name}.', {'name': widget.customer!.name}),
          style: saleText(13.5, SanadColors.muted, height: 1.4),
        ),
        if (_newCustomer) ...[
          _label(t('Customer\'s name')),
          TextField(
            key: const ValueKey('sale-name'),
            controller: _name,
            textCapitalization: TextCapitalization.words,
            onChanged: (_) {
              if (_nameError != null) setState(() => _nameError = null);
            },
            style: saleText(15, SanadColors.ink),
            decoration: saleField(
              hint: t('First and last name'),
              error: _nameError,
            ),
          ),
        ],
        _label(t('Car make and model')),
        VehicleMakeModelFields(
          key: _car,
          onChanged: (_, __) {
            if (_carError != null) setState(() => _carError = null);
          },
        ),
        if (_carError != null)
          Text(_carError!, style: saleText(12, SanadColors.danger)),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _label(t('Year')),
                  TextField(
                    key: const ValueKey('sale-year'),
                    controller: _year,
                    keyboardType: TextInputType.number,
                    maxLength: 4,
                    onChanged: (_) {
                      if (_yearError != null) {
                        setState(() => _yearError = null);
                      }
                    },
                    style: saleText(15, SanadColors.ink),
                    decoration: saleField(
                      hint: t('e.g. {example}', {'example': '2022'}),
                      error: _yearError,
                    ).copyWith(counterText: ''),
                  ),
                ],
              ),
            ),
            SizedBox(width: 12.w),
            Expanded(
              flex: 2,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _label(t('Plate number')),
                  TextField(
                    key: const ValueKey('sale-plate'),
                    controller: _plate,
                    textCapitalization: TextCapitalization.characters,
                    maxLength: 20,
                    onChanged: (_) {
                      if (_plateError != null) {
                        setState(() => _plateError = null);
                      }
                    },
                    style: saleText(15, SanadColors.ink),
                    decoration: saleField(
                      hint: t('e.g. {example}', {'example': '129874'}),
                      error: _plateError,
                    ).copyWith(counterText: ''),
                  ),
                ],
              ),
            ),
          ],
        ),
        if (_error != null) ...[
          SizedBox(height: 10.h),
          Text(_error!, style: saleText(13, SanadColors.danger)),
        ],
        if (_newCustomer) ...[
          SizedBox(height: 16.h),
          SanadCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  t('What the customer gets'),
                  style: saleText(14, SanadColors.ink, weight: FontWeight.w700),
                ),
                SizedBox(height: 4.h),
                Text(
                  t(
                    'A text with the receipt once the package is paid. It also invites them to the Sanad RSA app: they sign in with a code sent to this number, and their package is already there.',
                  ),
                  style: saleText(12.5, SanadColors.muted, height: 1.45),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}
