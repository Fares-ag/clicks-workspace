import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/view/notifications_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Compact Figma notifications panel (bell → popup; See all → full page).
Future<void> showNotificationsPopup(BuildContext context) async {
  await showDialog<void>(
    context: context,
    barrierColor: SanadColors.scrim,
    builder: (ctx) => const _NotificationsPopup(),
  );
}

class _NotificationsPopup extends StatefulWidget {
  const _NotificationsPopup();

  @override
  State<_NotificationsPopup> createState() => _NotificationsPopupState();
}

class _NotificationsPopupState extends State<_NotificationsPopup> {
  bool _loading = true;
  List<Map<String, dynamic>> _items = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final res =
          await DioHelper.getData(url: EndPoints.technicianNotifications);
      if (res.statusCode == 200) {
        final raw = res.data['notifications'];
        _items = raw is List
            ? raw
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList()
            : [];
        // The technician has now seen them: clear the dot on the bell.
        if (_items.isNotEmpty) {
          await DioHelper.postData(
            url: EndPoints.technicianNotificationsMarkRead,
            data: {},
          );
        }
      }
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      alignment: Alignment.topCenter,
      insetPadding: EdgeInsets.fromLTRB(16.w, 72.h, 16.w, 24.h),
      backgroundColor: SanadColors.ground,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(SanadRadius.dialog.r),
      ),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: 360.h, maxWidth: 400.w),
        child: Padding(
          padding: EdgeInsets.fromLTRB(16.w, 14.h, 16.w, 8.h),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      t('Notifications'),
                      style: notificationText(17, SanadColors.ink,
                          weight: FontWeight.w700),
                    ),
                  ),
                  SanadIconButton(
                    icon: Icons.close,
                    tooltip: t('Close'),
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
              SizedBox(height: 12.h),
              if (_loading)
                Padding(
                  padding: EdgeInsets.symmetric(vertical: 40.h),
                  child: const Center(
                    child: CircularProgressIndicator(color: SanadColors.red),
                  ),
                )
              else if (_items.isEmpty)
                Padding(
                  padding: EdgeInsets.symmetric(vertical: 24.h),
                  child: const NotificationsEmpty(),
                )
              else
                Flexible(
                  child: SingleChildScrollView(
                    // The message says which job: "New job" alone told the
                    // technician nothing.
                    child: NotificationsCard(
                      items: _items.take(5).toList(),
                      showBody: true,
                      bodyMaxLines: 2,
                    ),
                  ),
                ),
              SizedBox(height: 4.h),
              TextButton(
                onPressed: () {
                  Navigator.pop(context);
                  Navigator.of(context).push(
                    MaterialPageRoute(
                        builder: (_) => const NotificationsScreen()),
                  );
                },
                child: Text(t('See all')),

              ),
            ],
          ),
        ),
      ),
    );
  }
}
