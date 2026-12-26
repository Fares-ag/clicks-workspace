import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/notification_time.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/job_papers/logic/papers_events.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:clicks_technician/features/money_requests/logic/money_request_events.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_detail_screen.dart';
import 'package:clicks_technician/features/package_sales/logic/package_sale_events.dart';
import 'package:clicks_technician/features/package_sales/ui/sale_screen.dart';

/// Thin technician notification inbox (GET /api/notifications/technician).
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _items = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await DioHelper.getData(url: EndPoints.technicianNotifications);
      if (res.statusCode == 200) {
        final raw = res.data['notifications'];
        _items = raw is List
            ? raw
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList()
            : [];
        await DioHelper.postData(
          url: EndPoints.technicianNotificationsMarkRead,
          data: {},
        );
      } else {
        _error =
            DioHelper.errorMessage(res) ?? t('Failed to load notifications');
      }
    } catch (_) {
      _error = t('Failed to load notifications');
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: t('Notifications')),
      body: RefreshIndicator(
        color: SanadColors.red,
        onRefresh: _load,
        child: _loading
            ? ListView(
                children: [
                  SizedBox(height: 120.h),
                  const Center(
                    child: CircularProgressIndicator(color: SanadColors.red),
                  ),
                ],
              )
            : _error != null
                ? ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: EdgeInsets.all(16.w),
                    children: [
                      SizedBox(height: 80.h),
                      Text(_error!,
                          textAlign: TextAlign.center,
                          style: notificationText(14, SanadColors.muted)),
                      TextButton(
                        onPressed: _load,
                        child: Text(t('Retry')),
                      ),
                    ],
                  )
                : _items.isEmpty
                    ? ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        children: const [NotificationsEmpty(topGap: 120)],
                      )
                    : ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 16.h),
                        children: [
                          NotificationsCard(items: _items, showBody: true),
                        ],
                      ),
      ),
    );
  }
}

/// The notifications as rows of one light grey card, a hairline between
/// rows: title, the message and when it came. [bodyMaxLines] keeps the
/// message short where space is tight (the bell's popup).
class NotificationsCard extends StatelessWidget {
  const NotificationsCard({
    super.key,
    required this.items,
    this.showBody = false,
    this.bodyMaxLines,
  });

  final List<Map<String, dynamic>> items;
  final bool showBody;
  final int? bodyMaxLines;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      padding: EdgeInsets.symmetric(horizontal: 14.w),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < items.length; i++)
            _NotificationRow(
              item: items[i],
              showBody: showBody,
              bodyMaxLines: bodyMaxLines,
              last: i == items.length - 1,
            ),
        ],
      ),
    );
  }
}

class _NotificationRow extends StatelessWidget {
  const _NotificationRow({
    required this.item,
    required this.showBody,
    required this.last,
    this.bodyMaxLines,
  });

  final Map<String, dynamic> item;
  final bool showBody;
  final bool last;
  final int? bodyMaxLines;

  @override
  Widget build(BuildContext context) {
    // The title and the message are the server's words: each reads in its
    // own language's direction, lined up with the rest of the row.
    final data = item['data'];
    String words(String field) {
      // Newer messages carry their Arabic words too.
      final arabic =
          appIsArabic && data is Map ? data['${field}_ar']?.toString() : null;
      return arabic != null && arabic.isNotEmpty
          ? arabic
          : item[field]?.toString() ?? '';
    }

    final title = item['title'] == null ? t('Notification') : words('title');
    final body = words('body');
    final when = notificationWhen(item['createdAt']);
    final titleLayout = contentLayout(title);
    final bodyLayout = contentLayout(body);
    // A row about a money request opens that request.
    final moneyId = item['type']?.toString() == 'money_request'
        ? MoneyRequestEvents.requestIdOf(item['data'])
        : '';
    final row = Container(
      padding: EdgeInsets.symmetric(vertical: 12.h),
      decoration: BoxDecoration(
        border: last
            ? null
            : const Border(bottom: BorderSide(color: SanadColors.line)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            title,
            textDirection: titleLayout.direction,
            textAlign: titleLayout.align,
            style: notificationText(14, SanadColors.ink,
                weight: FontWeight.w700),
          ),
          if (showBody && body.isNotEmpty) ...[
            SizedBox(height: 2.h),
            Text(
              body,
              textDirection: bodyLayout.direction,
              textAlign: bodyLayout.align,
              maxLines: bodyMaxLines,
              overflow: bodyMaxLines == null ? null : TextOverflow.ellipsis,
              style: notificationText(12, SanadColors.muted),
            ),
          ],
          if (when.isNotEmpty) ...[
            SizedBox(height: 2.h),
            Text(when, style: notificationText(12, SanadColors.faint)),
          ],
        ],
      ),
    );
    // A row about a package sale opens that sale.
    final saleId = item['type']?.toString() == 'package_sale'
        ? PackageSaleEvents.saleIdOf(item['data'])
        : '';
    if (saleId.isNotEmpty) {
      return InkWell(
        onTap: () => Navigator.of(context).push(SaleScreen.routeById(saleId)),
        child: row,
      );
    }
    // Job papers and salary advances open what they are about.
    if (PapersEvents.isMine(item['type']) && data is Map) {
      return InkWell(
        onTap: () => PapersEvents.open({...data, 'type': item['type']}),
        child: row,
      );
    }
    if (moneyId.isEmpty) return row;
    return InkWell(
      onTap: () => Navigator.of(context)
          .push(MoneyRequestDetailScreen.route(moneyId)),
      child: row,
    );
  }
}

/// "No in-app history yet" with the bell, shown when the list is empty.
class NotificationsEmpty extends StatelessWidget {
  const NotificationsEmpty({super.key, this.topGap = 0});

  final double topGap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(top: topGap.h),
      child: Column(
        children: [
          Icon(Icons.notifications_none_rounded,
              size: 44.r, color: SanadColors.faint),
          SizedBox(height: 10.h),
          Text(
            t('No in-app history yet'),
            textAlign: TextAlign.center,
            style: notificationText(14, SanadColors.ink,
                weight: FontWeight.w600),
          ),
          SizedBox(height: 6.h),
          Padding(
            padding: EdgeInsets.symmetric(horizontal: 16.w),
            child: Text(
              t('New job assignments are delivered via push notifications.'),

              textAlign: TextAlign.center,
              style: notificationText(12, SanadColors.muted),
            ),
          ),
        ],
      ),
    );
  }
}

TextStyle notificationText(
  double size,
  Color color, {
  FontWeight weight = FontWeight.w400,
}) =>
    TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
    );
