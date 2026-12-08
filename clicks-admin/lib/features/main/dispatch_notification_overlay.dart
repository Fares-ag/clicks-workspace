import 'package:flutter/material.dart';

import '../../core/components/primary_button.dart';
import '../../core/helper/app_navigator.dart';
import '../../core/routing/routes.dart';
import '../../core/session/alert_center.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import 'admin_shell.dart';
import 'admin_tab_bar.dart';
import 'main_frame.dart';

/// Opens the screen an alert is about. Used by the pop-up and by a tapped
/// phone notification (`type|id|leadId`).
void openAlertTarget(String typeName, String id, String leadId) {
  final nav = navigatorKey.currentState;
  if (nav == null) return;
  final t = typeName.toLowerCase();
  if (t.contains('sos')) {
    openMenuPage(Routes.sos);
  } else if (t.contains('servicerequest') ||
      t.contains('service_request') ||
      t.contains('booking')) {
    if (leadId.isNotEmpty) {
      nav.pushNamed(Routes.leadDetailPath(leadId));
    } else {
      openMenuPage(Routes.serviceRequests);
    }
  } else if (t.contains('lead')) {
    final target = leadId.isNotEmpty ? leadId : id;
    if (target.isNotEmpty) {
      nav.pushNamed(Routes.leadDetailPath(target));
    } else {
      openMenuPage(Routes.leads);
    }
  } else if ((t.contains('job') || t.contains('hold')) && id.isNotEmpty) {
    nav.pushNamed(Routes.jobDetailPath(id));
  } else if (t.contains('job') || t.contains('hold')) {
    openMenuPage(Routes.jobs);
  }
}

void openAlertPayload(String payload) {
  final parts = payload.split('|');
  openAlertTarget(
    parts.isNotEmpty ? parts[0] : '',
    parts.length > 1 ? parts[1] : '',
    parts.length > 2 ? parts[2] : '',
  );
}

/// The pop-up shown over every screen while alerts are waiting.
class DispatchAlertOverlay extends StatelessWidget {
  const DispatchAlertOverlay({super.key});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<List<AdminSocketEvent>>(
      valueListenable: AlertCenter.instance.queue,
      builder: (context, queue, _) {
        if (queue.isEmpty) return const SizedBox.shrink();
        final event = queue.first;
        // On a phone it sits above the tab bar, so the tabs stay usable
        // while an alert waits.
        final phone =
            MediaQuery.sizeOf(context).width < AdminShell.wideBreakpoint;
        return Positioned(
          left: AppSpacing.md,
          right: AppSpacing.md,
          bottom:
              AppSpacing.md +
              MediaQuery.paddingOf(context).bottom +
              (phone ? AdminTabBar.barHeight : 0),
          child: _AlertCard(
            key: ValueKey('${event.type.name}:${event.id}'),
            event: event,
            waiting: queue.length - 1,
          ),
        );
      },
    );
  }
}

class _AlertCard extends StatelessWidget {
  const _AlertCard({super.key, required this.event, required this.waiting});

  final AdminSocketEvent event;
  final int waiting;

  void _open() {
    final leadId = (event.data['lead_id'] ?? '').toString();
    AlertCenter.instance.dismissFirst();
    openAlertTarget(event.type.name, event.id, leadId);
  }

  @override
  Widget build(BuildContext context) {
    final urgent = event.isSos;
    return Material(
      elevation: 12,
      shadowColor: const Color(0x40101828),
      borderRadius: BorderRadius.circular(AppRadii.xl),
      color: Colors.transparent,
      child: Container(
        decoration: AppDecorations.card().copyWith(
          border: Border.all(
            color: urgent ? AppColors.primary : AppColors.primaryLine,
            width: urgent ? 2 : 1,
          ),
        ),
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: urgent ? AppColors.primary : AppColors.navHighlight,
                    borderRadius: BorderRadius.circular(AppRadii.md),
                  ),
                  child: Icon(
                    _icon,
                    color: urgent ? Colors.white : AppColors.primary,
                    size: 22,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        AlertCenter.alertTitle(event),
                        style: AdminTypography.heading,
                      ),
                      Text(
                        AlertCenter.alertBody(event),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.muted,
                        ),
                      ),
                    ],
                  ),
                ),
                if (waiting > 0)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.pageBackground,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      '+$waiting',
                      style: AdminTypography.caption.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: AppSpacing.md),
            Row(
              children: [
                Expanded(
                  child: PrimaryButton(
                    label: 'Dismiss',
                    outlined: true,
                    onPressed: AlertCenter.instance.dismissFirst,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: PrimaryButton(label: _actionLabel, onPressed: _open),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  IconData get _icon {
    switch (event.type) {
      case AdminNotificationType.sos:
      case AdminNotificationType.sosEscalated:
      case AdminNotificationType.sosReleased:
        return Icons.emergency;
      case AdminNotificationType.serviceRequest:
        return Icons.event_available_outlined;
      case AdminNotificationType.holdRequest:
        return Icons.pause_circle_outline;
      case AdminNotificationType.jobHandBack:
        return Icons.undo_rounded;
      default:
        return Icons.notifications_active_outlined;
    }
  }

  String get _actionLabel {
    switch (event.type) {
      case AdminNotificationType.sos:
      case AdminNotificationType.sosEscalated:
      case AdminNotificationType.sosReleased:
        return 'Open SOS';
      case AdminNotificationType.serviceRequest:
      case AdminNotificationType.businessLead:
        return 'Open lead';
      default:
        return 'Open job';
    }
  }
}
