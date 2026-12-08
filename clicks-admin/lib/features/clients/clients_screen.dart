import 'package:flutter/material.dart';

import '../../core/auth/admin_roles.dart';
import '../../core/components/admin_list_screen.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/filter_chip_bar.dart';
import '../../core/components/status_pill.dart';
import '../../core/theme/admin_typography.dart';
import 'clients_api.dart';
import 'edit_client_sheet.dart';

/// Client Management: find a caller by phone, name, email or client ID,
/// call or WhatsApp them, edit them, and (full admins) block them.
class ClientsScreen extends StatelessWidget {
  const ClientsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AdminListScreen(
      title: 'Clients',
      endpoint: ClientsApi.customers,
      emptyMessage: 'No clients found',
      searchHint: 'Phone, name, email or client ID',
      filterKey: 'status',
      filterOptions: const [
        FilterChipOption(label: 'All clients', value: ''),
        FilterChipOption(label: 'Active', value: 'Active'),
        FilterChipOption(label: 'Blocked', value: 'Inactive'),
      ],
      cardBuilder:
          (context, item, reload) =>
              ClientCard(client: item, onChanged: reload),
    );
  }
}

class ClientCard extends StatelessWidget {
  const ClientCard({super.key, required this.client, required this.onChanged});
  final Map<String, dynamic> client;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context) {
    final id = clientText(client, '_id');
    final name = clientName(client);
    final phone = clientText(client, 'phone_number');
    final clientId = clientText(client, 'client_id');
    final status = clientStatusLabel(client);
    final fullAdmin = AdminRoles.currentIsFullAdmin;
    return DispatchCard(
      onTap:
          id.isEmpty
              ? null
              : () => Navigator.of(context).pushNamed('/clients/$id'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  name.isEmpty ? 'Client' : name,
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              StatusPill(
                label: status,
                status: status == 'Active' ? 'active' : 'cancelled',
              ),
            ],
          ),
          InfoLine(
            Icons.badge_outlined,
            clientId.isEmpty ? 'Client ID: N/A' : 'Client ID: $clientId',
          ),
          InfoLine(Icons.phone_outlined, phone),
          InfoLine(Icons.mail_outline, clientText(client, 'email')),
          CardActions(
            children: [
              if (phone.isNotEmpty) ...[
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  primary: true,
                  onPressed: () => callNumber(context, phone),
                ),
                SmallAction(
                  label: 'WhatsApp',
                  icon: Icons.chat_outlined,
                  onPressed: () => openWhatsApp(context, phone),
                ),
              ],
              SmallAction(
                label: 'Edit',
                icon: Icons.edit_outlined,
                onPressed: () async {
                  if (await showEditClientSheet(context, client)) onChanged();
                },
              ),
              if (fullAdmin)
                SmallAction(
                  label: status == 'Active' ? 'Block' : 'Unblock',
                  icon:
                      status == 'Active'
                          ? Icons.block
                          : Icons.check_circle_outline,
                  onPressed: () async {
                    if (await toggleClientBlock(context, client)) onChanged();
                  },
                ),
            ],
          ),
        ],
      ),
    );
  }
}
