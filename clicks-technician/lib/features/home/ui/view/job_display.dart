import 'package:clicks_technician/core/constants/job_status_labels.dart';
import 'package:clicks_technician/core/config/job_reveal.dart';
import 'package:clicks_technician/core/constants/job_types.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

/// Shared formatting for Activity / job cards (Figma labels).
class JobDisplay {
  static String ocId(Map<String, dynamic> job) {
    // Technician-entered Job ID; legacy jobs fall back to the mongo id tail.
    final ref = (job['job_reference'] ?? '').toString().trim();
    if (ref.isNotEmpty) return ref;
    final id = (job['_id'] ?? job['job_id'] ?? '').toString();
    if (id.isEmpty) return '—';
    final tail = id.length > 6 ? id.substring(id.length - 6) : id;
    return '#$tail';
  }

  static String formatWhen(Map<String, dynamic> job) {
    final raw = job['dateTime'] ?? job['createdAt'] ?? job['assigned_at'];
    final dt = raw is DateTime
        ? raw
        : DateTime.tryParse(raw?.toString() ?? '');
    if (dt == null) return '—';
    final when = dt.toLocal();
    if (appIsArabic) {
      // Day before month, as Arabic writes a date, in Arabic digits.
      return localDigits(DateFormat('d MMM yyyy - h:mm a').format(when));
    }
    return DateFormat('MMM d, yyyy - h:mm a').format(when);
  }

  /// The words the app writes itself when a job has no customer name, no
  /// issue or no place. `HomeCubit` keeps them in English, because the
  /// same values fill the edit boxes, go to the server and the maps app,
  /// and are compared by the map. On screen they go through here.
  static const _standIns = {
    'Customer',
    'Roadside assistance',
    'Location not provided',
  };

  /// [value] as shown: a stand-in is written in the app's language, and so
  /// is the name of a job type the app knows ("Flat Tire"); anything else
  /// that came from the job (a name, a typed issue) is left as it is.
  static String shown(String value) =>
      _standIns.contains(value) ? t(value) : jobTypeLabel(value);

  static final _latLng = RegExp(
    r'^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$',
  );

  /// A job's place as shown. A bare "25.2854, 51.5310" is kept in that
  /// order inside Arabic: a right-to-left line would draw the second
  /// number first. For display only.
  static String place(String location) {
    if (appIsArabic && _latLng.hasMatch(location)) {
      return '${String.fromCharCode(0x2066)}${location.trim()}'
          '${String.fromCharCode(0x2069)}';
    }
    return shown(location);
  }

  /// What the job is: the issue as written, with the job type in front
  /// when the issue does not already say it. Empty when neither is known.
  /// Callers show it only once the type may show ([JobReveal.typeVisible]).
  static String workLine(Map<String, dynamic> job) {
    final issue = (job['issue'] ?? '').toString().trim();
    final type = (job['jobType'] ?? job['job_type'] ?? '').toString().trim();
    if (issue.isEmpty) return type.isEmpty ? '' : jobTypeLabel(type);
    if (type.isEmpty ||
        issue.toLowerCase().contains(type.toLowerCase()) ||
        issue.toLowerCase().contains(jobTypeLabel(type).toLowerCase())) {
      return shown(issue);
    }
    return '${jobTypeLabel(type)} · ${shown(issue)}';
  }

  /// The car, or what the job is when the car is not known. The second
  /// only once the job type may show ([typeVisible], else by [JobReveal]):
  /// before the technician accepts, a missing car stays "unavailable".
  static String vehicleLine(Map<String, dynamic> job, {bool? typeVisible}) {
    final v = job['customer_vehicle_id'];
    if (v is Map) {
      final make = v['vehicle_make'] is Map
          ? (v['vehicle_make']['makeName'] ?? '').toString()
          : '';
      final model = v['vehicle_model'] is Map
          ? (v['vehicle_model']['modelName'] ?? '').toString()
          : '';
      final type = v['vehicle_type'] is Map
          ? (v['vehicle_type']['typeName'] ?? '').toString()
          : '';
      final year = v['year']?.toString() ?? '';
      final plate = (v['plate_number'] ?? '').toString();
      final line = _formatVehicleBits(
        make: make,
        model: model,
        year: year,
        type: type,
        plate: plate,
      );
      if (line.isNotEmpty) return line;
    }

    // Walk-in / tech-created jobs store a snapshot on the Job itself.
    final snapLine = _formatVehicleBits(
      make: (job['vehicleMake'] ?? '').toString(),
      model: (job['vehicleModel'] ?? '').toString(),
      year: job['vehicleYear']?.toString() ?? '',
      type: '',
      plate: (job['licensePlate'] ?? '').toString(),
    );
    if (snapLine.isNotEmpty) return snapLine;

    if (!(typeVisible ?? JobReveal.typeVisible(job))) {
      return t('Vehicle details unavailable');
    }
    final issue = (job['issue'] ?? '').toString();
    final type = (job['jobType'] ?? '').toString();
    if (issue.isNotEmpty && type.isNotEmpty) {
      return '${jobTypeLabel(type)} · ${shown(issue)}';
    }
    if (issue.isNotEmpty) return shown(issue);
    if (type.isNotEmpty) return jobTypeLabel(type);
    return t('Vehicle details unavailable');
  }

  static String _formatVehicleBits({
    required String make,
    required String model,
    required String year,
    required String type,
    required String plate,
  }) {
    final name = [make, model].where((e) => e.isNotEmpty).join(' ');
    final bits = <String>[];
    if (name.isNotEmpty) bits.add(name);
    if (year.isNotEmpty) bits.add(year);
    var line = bits.join(' ');
    if (type.isNotEmpty) {
      line = line.isEmpty ? type : '$line – $type';
    }
    if (plate.isNotEmpty) {
      line = line.isEmpty
          ? t('Plate No. {plate}', {'plate': ltrText(plate)})
          : t('{vehicle} (Plate No. {plate})',
              {'vehicle': line, 'plate': ltrText(plate)});
    }
    // A year reads in the app's digits with or without a plate after it.
    return localDigits(line);
  }

  static String statusLabel(String status) => JobStatusLabels.labelFor(status);

  static Color statusColor(String status) {
    switch (status) {
      case 'in_progress':
      case 'en_route':
      case 'arrived':
        return const Color(0xFFF79009);
      case 'completed':
        return const Color(0xFF12B76A);
      case 'cancelled':
        return const Color(0xFFD92D20);
      case 'assigned':
      case 'accepted':
        return const Color(0xFF36BFFA);
      case 'on_hold':
        return const Color(0xFFF79009);
      default:
        return const Color(0xFF667085);
    }
  }
}
