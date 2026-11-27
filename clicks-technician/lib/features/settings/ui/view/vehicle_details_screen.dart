import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Read-only vehicle details for assigned technician vehicle.
class VehicleDetailsScreen extends StatelessWidget {
  const VehicleDetailsScreen({
    super.key,
    this.vehicle,
    this.error,
  });

  final Map<String, dynamic>? vehicle;
  final String? error;

  String _value(String key) {
    final v = (vehicle![key] ?? '—').toString();
    return v.isEmpty ? '—' : v;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: t('Vehicle Details')),
      body: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 16.h),
        child: vehicle == null
            ? Center(
                child: Padding(
                  padding: EdgeInsets.only(top: 80.h),
                  child: Column(
                    children: [
                      Icon(Icons.directions_car_outlined,
                          size: 48.r, color: SanadColors.faint),
                      SizedBox(height: 12.h),
                      Text(
                        error ?? t('No vehicle assigned'),
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontFamily: 'Poppins',
                          fontSize: 14.sp,
                          color: SanadColors.muted,
                        ),
                      ),
                    ],
                  ),
                ),
              )
            : SanadCard(
                padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 4.h),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SanadKeyValue(t('Name'), _value('name')),
                    SanadKeyValue(t('Year'), localDigits(_value('year'))),
                    SanadKeyValue(
                      t('Plate number'),
                      ltrText(_value('plateNumber')),
                    ),
                    SanadKeyValue(t('Color'), _value('color'), last: true),
                  ],
                ),
              ),
      ),
    );
  }
}
