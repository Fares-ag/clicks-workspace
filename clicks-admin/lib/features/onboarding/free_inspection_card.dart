import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/helper/qatar_date.dart';
import 'onboarding_logic.dart';
import 'onboarding_widgets.dart';

/// Sends one change; true when it worked. The page applies the answer.
typedef OnbRun =
    Future<bool> Function(
      Future<Response> Function() call, {
      required String failure,
      String? done,
    });

/// The customer's free inspection (one per customer). The specialist offers a
/// time here; the customer confirms it, or asks for another time, in the app.
/// A confirmed inspection is a booking and belongs to dispatch from then on.
class FreeInspectionCard extends StatefulWidget {
  const FreeInspectionCard({
    super.key,
    required this.id,
    required this.inspection,
    required this.vehicles,
    required this.signedIn,
    required this.run,
  });

  final String id;
  final Map<String, dynamic>? inspection;
  final List<Map<String, dynamic>> vehicles;
  final bool signedIn;
  final OnbRun run;

  @override
  State<FreeInspectionCard> createState() => _FreeInspectionCardState();
}

/// "The customer chooses in the app".
const _customerChooses = '';

class _FreeInspectionCardState extends State<FreeInspectionCard> {
  bool _formOpen = false;
  bool _withdrawOpen = false;
  bool _busy = false;
  DateTime? _when;
  String _car = _customerChooses;

  /// The car was chosen by hand (or by opening the form): keep it.
  bool _carTouched = false;
  final _note = TextEditingController();
  final _reason = TextEditingController();

  Map<String, dynamic> get _i => widget.inspection ?? const {};
  String get _status => str(_i['status']).isEmpty ? 'none' : str(_i['status']);
  bool get _pending => _status == 'proposed' || _status == 'time_requested';
  bool get _canOffer => widget.inspection == null || _i['can_offer'] == true;

  @override
  void didUpdateWidget(covariant FreeInspectionCard old) {
    super.didUpdateWidget(old);
    final before = old.inspection ?? const {};
    // A new state from the server closes whatever was half-typed.
    if (str(before['status']) != str(_i['status']) ||
        str(before['proposed_for']) != str(_i['proposed_for'])) {
      _formOpen = false;
      _withdrawOpen = false;
      _reason.clear();
    }
  }

  @override
  void dispose() {
    _note.dispose();
    _reason.dispose();
    super.dispose();
  }

  void _openForm() {
    final vehicle = asMap(_i['vehicle']);
    final onlyCar =
        widget.vehicles.length == 1
            ? str(widget.vehicles.first['id'])
            : _customerChooses;
    setState(() {
      _when = _pending ? QatarDate.parse(_i['proposed_for']) : null;
      _car = str(vehicle['id']).isNotEmpty ? str(vehicle['id']) : onlyCar;
      _carTouched = true;
      _note.text = _pending ? str(_i['staff_note']) : '';
      _withdrawOpen = false;
      _formOpen = true;
    });
  }

  /// The form shows by itself when nothing is offered; prefill it once.
  void _ensureDefaults() {
    if (_formOpen || _pending || _carTouched) return;
    if (_car.isEmpty && widget.vehicles.length == 1) {
      _car = str(widget.vehicles.first['id']);
    }
  }

  Future<void> _pickWhen() async {
    final picked = await pickDateTime(
      context,
      initial: _when,
      firstDate: DateTime.now(),
      title: 'Visit time',
    );
    if (picked == null || !mounted) return;
    if (picked.isBefore(DateTime.now())) {
      showToast(context, 'Choose a time from now on.', error: true);
      return;
    }
    setState(() => _when = picked);
  }

  Future<void> _pickCar() async {
    final picked = await showPickSheet(
      context,
      title: 'Car',
      searchable: false,
      selected: _car,
      options: [
        const PickOption(_customerChooses, 'The customer chooses in the app'),
        for (final v in widget.vehicles)
          PickOption(str(v['id']), _vehicleText(v)),
      ],
    );
    if (picked != null) {
      setState(() {
        _car = picked;
        _carTouched = true;
      });
    }
  }

  static String _vehicleText(Map v) => [
    str(v['make']),
    str(v['model']),
    str(v['year']),
    if (str(v['plate']).isNotEmpty) '(${str(v['plate'])})',
  ].where((s) => s.isNotEmpty && s != 'null').join(' ');

  Future<void> _go(Future<bool> Function() action) async {
    setState(() => _busy = true);
    final ok = await action();
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (ok) {
        _formOpen = false;
        _withdrawOpen = false;
      }
    });
  }

  void _send() {
    final when = _when;
    if (when == null) return;
    final pending = _pending;
    _go(
      () => widget.run(
        () => DioHelper.postData(
          url: OnboardingApi.inspection(widget.id),
          data: {
            'scheduled_for': QatarDate.toServer(when),
            if (_car.isNotEmpty) 'customer_vehicle_id': _car,
            'note': _note.text.trim(),
          },
        ),
        failure: 'The offer could not be sent.',
        done:
            pending
                ? "New time sent to the customer's app."
                : "Sent to the customer's app.",
      ),
    );
  }

  void _sendRequested() {
    final vehicleId = str(asMap(_i['vehicle'])['id']);
    _go(
      () => widget.run(
        () => DioHelper.postData(
          url: OnboardingApi.inspection(widget.id),
          data: {
            'use_requested': true,
            if (vehicleId.isNotEmpty) 'customer_vehicle_id': vehicleId,
            'note': str(_i['staff_note']),
          },
        ),
        failure: 'The offer could not be sent.',
        done: 'That time is now offered. The customer confirms it in the app.',
      ),
    );
  }

  void _withdraw() {
    _go(
      () => widget.run(
        () => DioHelper.postData(
          url: OnboardingApi.inspectionWithdraw(widget.id),
          data: {'reason': _reason.text.trim()},
        ),
        failure: 'The offer could not be withdrawn.',
        done: 'Offer withdrawn.',
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    _ensureDefaults();
    final status = _status;
    final pending = _pending;
    final booking = asMap(_i['booking']);
    final proposedCar = carLabel(
      _i['vehicle'] is Map ? _i['vehicle'] as Map : null,
    );
    final showForm = _canOffer && (_formOpen || !pending);
    final note = str(_i['staff_note']);

    return OnbSection(
      title: 'Free inspection',
      trailing: OnbBadge(inspectionMeta(status)),
      children: [
        if (status == 'none')
          const OnbHint(
            'Every customer brought into the app gets one free inspection. Choose a time with the '
            'customer; they confirm it in the app, and only then does it go to dispatch.',
          ),
        if (status == 'cancelled')
          OnbBox(
            child: Text(
              '${cancelledLine(_i)} The free inspection has not been used and can be offered again.',
            ),
          ),
        if (status == 'proposed')
          OnbBox(
            kind:
                _i['time_passed'] == true ? OnbBoxKind.warn : OnbBoxKind.plain,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Offered: ${formatWhen(_i['proposed_for'])}'
                  '${proposedCar.isNotEmpty ? ' · $proposedCar' : ''}',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                Text(
                  _i['time_passed'] == true
                      ? 'This time has passed without an answer. Offer a new time.'
                      : 'Waiting for the customer to confirm in the app.',
                ),
                if (note.isNotEmpty) Text('Your note to the customer: “$note”'),
              ],
            ),
          ),
        if (status == 'time_requested')
          OnbBox(
            kind: OnbBoxKind.warn,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'The customer asked for another time: ${formatWhen(_i['requested_for'])}',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                if (str(_i['requested_note']).isNotEmpty)
                  Text('“${str(_i['requested_note'])}”'),
                Text(
                  'You had offered ${formatWhen(_i['proposed_for'])}. Offer their time, or a '
                  'different one; they confirm it in the app.',
                ),
              ],
            ),
          ),
        if (status == 'confirmed')
          OnbBox(
            kind: OnbBoxKind.good,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Booked for ${formatWhen(booking['scheduled_for'] ?? _i['proposed_for'])}'
                  '${proposedCar.isNotEmpty ? ' · $proposedCar' : ''}',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                Text(
                  [
                    booking['by_dispatch'] == true
                        ? 'Dispatch made it into a job on ${formatDate(_i['confirmed_at'], withTime: true)}, without waiting for the customer to confirm in the app.'
                        : 'Confirmed by the customer on ${formatDate(_i['confirmed_at'], withTime: true)}.',
                    if (str(booking['address']).isNotEmpty)
                      'Place: ${str(booking['address'])}.',
                    if (booking['moved_by_customer'] == true)
                      'The customer has since moved the time in the app.',
                  ].join(' '),
                ),
                if (progressLine(booking).isNotEmpty)
                  Text(progressLine(booking)),
              ],
            ),
          ),
        if (status == 'completed')
          OnbBox(
            child: Text.rich(
              TextSpan(
                children: [
                  TextSpan(
                    text: 'Done on ${formatDate(_i['completed_at'])}.',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  const TextSpan(
                    text: ' This customer has used their free inspection.',
                  ),
                ],
              ),
            ),
          ),
        if (pending && !_formOpen && !_withdrawOpen)
          CardActions(
            children: [
              if (status == 'time_requested')
                SmallAction(
                  label: 'Offer this time',
                  primary: true,
                  loading: _busy,
                  onPressed: _sendRequested,
                ),
              SmallAction(
                label:
                    status == 'time_requested'
                        ? 'Offer a different time'
                        : 'Change the time',
                primary: status != 'time_requested',
                onPressed: _busy ? null : _openForm,
              ),
              SmallAction(
                label: 'Withdraw offer',
                onPressed:
                    _busy ? null : () => setState(() => _withdrawOpen = true),
              ),
            ],
          ),
        if (_withdrawOpen) ...[
          const SizedBox(height: 8),
          AdminLabeledField(
            label: 'Reason (optional, for your team)',
            child: TextField(
              controller: _reason,
              textCapitalization: TextCapitalization.sentences,
              inputFormatters: [LengthLimitingTextInputFormatter(300)],
              decoration: const InputDecoration(
                hintText: 'Customer is travelling',
              ),
            ),
          ),
          CardActions(
            children: [
              SmallAction(
                label: 'Keep the offer',
                onPressed:
                    _busy ? null : () => setState(() => _withdrawOpen = false),
              ),
              SmallAction(
                label: 'Withdraw offer',
                primary: true,
                loading: _busy,
                onPressed: _withdraw,
              ),
            ],
          ),
        ],
        if (showForm) ...[
          const SizedBox(height: 8),
          AdminLabeledField(
            label: 'Date and time',
            required: true,
            child: OnbTapField(
              text: _when == null ? '' : formatWhen(_when),
              placeholder: 'Choose the day and time',
              icon: Icons.event,
              onTap: _pickWhen,
            ),
          ),
          AdminLabeledField(
            label: 'Car',
            child: OnbTapField(
              text:
                  _car.isEmpty
                      ? 'The customer chooses in the app'
                      : _vehicleText(
                        widget.vehicles.firstWhere(
                          (v) => str(v['id']) == _car,
                          orElse: () => const {},
                        ),
                      ),
              onTap: _pickCar,
            ),
          ),
          AdminLabeledField(
            label: 'Note to the customer (optional)',
            child: TextField(
              controller: _note,
              textCapitalization: TextCapitalization.sentences,
              inputFormatters: [LengthLimitingTextInputFormatter(300)],
              decoration: const InputDecoration(
                hintText: 'Shown in the app next to the time',
              ),
            ),
          ),
          OnbHint(
            'Visits are between 6:00 AM and 10:00 PM. ${widget.signedIn ? 'The customer gets a notification and confirms the time, or asks for another one, in the app.' : 'The customer has not signed in yet: the offer will be waiting on their Home screen when they do.'}',
          ),
          CardActions(
            children: [
              if (pending)
                SmallAction(
                  label: 'Cancel',
                  onPressed:
                      _busy ? null : () => setState(() => _formOpen = false),
                ),
              SmallAction(
                label:
                    pending
                        ? 'Send the new time'
                        : "Send to the customer's app",
                primary: true,
                loading: _busy,
                onPressed: _when == null ? null : _send,
              ),
            ],
          ),
        ],
      ],
    );
  }
}
