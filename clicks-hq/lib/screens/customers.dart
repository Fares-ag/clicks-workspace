import 'package:flutter/material.dart';

import '../core/format.dart';
import '../core/live.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'ops.dart';

/// Customers, packages and leads by country. Same as the website's Customers.
class CustomersScreen extends StatefulWidget {
  const CustomersScreen({super.key});
  @override
  State<CustomersScreen> createState() => _CustomersScreenState();
}

class _CustomersScreenState extends State<CustomersScreen> {
  String period = '30';
  String? country;

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Customers',
      args: period,
      keepAs: 'customers',
      load: (api) => api.get('/super/insights/customers', query: periodQuery(period)),
      builder: (context, data, state) {
        final total = data.map['total'].map;
        final all = data.map['countries'].list.map((c) => c.map).toList();
        final code = country ?? firstCode(all);
        final c = all.firstWhere((x) => x['code'] == code, orElse: () => all.firstOrNull ?? const {});
        final cu = c['customers'].map;
        final pk = c['packages'].map;
        final ld = c['leads'].map;
        final daily = c['new_per_day'].list.map((d) => F.d(d.map['new_customers']) ?? 0).toList();
        final multi = data.map['in_more_than_one_country'].map;
        return HqPage(
          title: 'Customers',
          kicker: periodWords(period),
          onRefresh: refreshOf(state),
          children: [
            Pills(options: periods, selected: period, onSelect: (p) => setState(() => period = p)),
            Freshness(state),
            HeroTile(
              label: all.length > 1 ? 'Customers, all countries' : 'Customers',
              value: F.d(total['customers']),
              format: F.num,
              sub: '${F.num(total['new'])} new · ${F.num(total['active'])} had a job · ${F.num(total['leads'])} leads',
            ),
            if (asInt(multi['customers']) > 0)
              Note('${F.num(multi['customers'])} customers have had jobs in more than one country.', icon: Icons.flight_takeoff_rounded),
            CountryPick(countries: all, selected: code, onSelect: (v) => setState(() => country = v)),
            Box(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text('New customers a day · ${c['name'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                      ),
                      Text(F.num(cu['new']), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 18)),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Bars(values: daily, color: Hq.red, height: 54),
                ],
              ),
            ),
            TileGrid(
              children: [
                Stat(label: 'Customers', value: F.num(cu['total']), sub: '${F.num(cu['active'])} had a job'),
                Stat(label: 'Come back', value: F.percent(cu['repeat_rate']), sub: '${F.num(cu['repeat_customers'])} with 2+ jobs'),
                Stat(
                  label: 'Signed up and booked',
                  value: F.percent(cu['signup_to_first_job']),
                  sub: '${F.num(cu['new_who_booked'])} of ${F.num(cu['new'])} new',
                ),
                Stat(label: 'Served, ever', value: F.num(cu['served_ever']), sub: 'at least one job done'),
              ],
            ),
            const SectionLabel('Packages'),
            TileGrid(
              children: [
                Stat(label: 'Active', value: F.num(pk['active']), sub: '${F.percent(pk['attach_rate'])} of customers hold one'),
                Stat(label: 'Sold', value: F.num(pk['sold']), sub: F.amt(pk['revenue'])),
                Stat(label: 'Ended', value: F.num(pk['ended']), sub: 'cancelled or ran out'),
                Stat(label: 'Services used', value: F.num(pk['services_used']), sub: 'from allowances'),
              ],
            ),
            const SectionLabel('Leads'),
            Box(
              child: Column(
                children: [
                  KV('Leads', '${F.num(ld['total'])} · ${ld['per_day'] ?? '–'} a day'),
                  KV('Became customers', '${F.num(ld['converted'])} · ${F.percent(ld['conversion'])}'),
                  KV('Still open', F.num(ld['open'])),
                  KV('Lost', F.num(ld['lost']), last: ld['sources'].list.isEmpty),
                  for (final (i, s) in ld['sources'].list.map((s) => s.map).indexed)
                    KV(
                      '  ${s['source']}',
                      '${F.num(s['leads'])} · ${F.percent(s['conversion'], digits: 0)} won',
                      last: i == ld['sources'].list.length - 1,
                    ),
                ],
              ),
            ),
            ListBox(
              children: [
                RowTile(
                  lead: const Icon(Icons.replay_rounded, color: Hq.red),
                  title: 'Win back',
                  sub: 'Good customers who have gone quiet',
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const WinBackScreen())),
                ),
                RowTile(
                  lead: const Icon(Icons.business_rounded, color: Hq.red),
                  title: 'Business accounts',
                  sub: 'Fleets and companies, and what they owe',
                  last: true,
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => BusinessScreen(period: period))),
                ),
              ],
            ),
          ],
        );
      },
    );
  }
}

/// Customers with 2+ completed jobs and none for a while, most spent first.
class WinBackScreen extends StatefulWidget {
  const WinBackScreen({super.key});
  @override
  State<WinBackScreen> createState() => _WinBackScreenState();
}

class _WinBackScreenState extends State<WinBackScreen> {
  int quiet = 60;
  String? country;

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Win back',
      args: quiet,
      load: (api) => api.get('/super/insights/win-back', query: {'quiet_days': quiet}),
      builder: (context, data, state) {
        final all = data.map['countries'].list.map((c) => c.map).toList();
        final code = country ?? firstCode(all);
        final c = all.firstWhere((x) => x['code'] == code, orElse: () => all.firstOrNull ?? const {});
        final list = c['list'].list.map((p) => p.map).toList();
        return HqPage(
          title: 'Win back',
          kicker: 'Quiet for $quiet days or more',
          onRefresh: refreshOf(state),
          children: [
            Pills(
              options: const [(30, '30 days'), (60, '60 days'), (90, '90 days'), (180, '6 months')],
              selected: quiet,
              onSelect: (v) => setState(() => quiet = v),
            ),
            CountryPick(countries: all, selected: code, onSelect: (v) => setState(() => country = v)),
            HeroTile(
              label: '${c['name'] ?? ''}: regular customers gone quiet',
              text: F.num(c['people']),
              sub: 'They spent ${F.amt(c['spent'])} with us in all',
            ),
            if (list.isEmpty) const Empty('Nobody has gone quiet.'),
            if (list.isNotEmpty)
              ListBox(
                children: [
                  for (var i = 0; i < list.length; i++)
                    RowTile(
                      lead: Avatar(list[i]['name'].str('?'), size: 38),
                      title: list[i]['name'].str('No name'),
                      sub: '${F.num(list[i]['jobs'])} jobs · last one ${list[i]['days']} days ago',
                      trail: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(F.amt(list[i]['spent']), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                          IconButton(
                            tooltip: 'Call',
                            icon: const Icon(Icons.call_outlined, color: Hq.red),
                            onPressed: () => openOutside(context, 'tel:${list[i]['phone']}'),
                          ),
                        ],
                      ),
                      last: i == list.length - 1,
                    ),
                ],
              ),
          ],
        );
      },
    );
  }
}

/// Business accounts: jobs, revenue, and what each owes.
class BusinessScreen extends StatefulWidget {
  const BusinessScreen({super.key, required this.period});
  final String period;
  @override
  State<BusinessScreen> createState() => _BusinessScreenState();
}

class _BusinessScreenState extends State<BusinessScreen> {
  String? country;

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Business accounts',
      load: (api) => api.get('/super/insights/business', query: periodQuery(widget.period)),
      builder: (context, data, state) {
        final total = data.map['total'].map;
        final all = data.map['countries'].list.map((c) => c.map).toList();
        final code = country ?? firstCode(all);
        final c = all.firstWhere((x) => x['code'] == code, orElse: () => all.firstOrNull ?? const {});
        final accounts = c['accounts'].list.map((a) => a.map).toList();
        return HqPage(
          title: 'Business accounts',
          kicker: periodWords(widget.period),
          onRefresh: refreshOf(state),
          children: [
            HeroTile(
              label: 'Owed by businesses, all countries',
              value: F.d(total['owed_usd']),
              format: F.usd,
              sub: 'Revenue ${F.usd(total['revenue_usd'])}',
            ),
            CountryPick(countries: all, selected: code, onSelect: (v) => setState(() => country = v)),
            if (accounts.isEmpty) const Empty('No business accounts.'),
            if (accounts.isNotEmpty)
              ListBox(
                children: [
                  for (var i = 0; i < accounts.length; i++)
                    RowTile(
                      lead: Avatar(
                        accounts[i]['name'].str('?'),
                        square: true,
                        size: 38,
                        tone: asInt(accounts[i]['unpaid_jobs']) > 0 ? Tone.warn : Tone.info,
                      ),
                      title: accounts[i]['name'].str(),
                      sub:
                          '${F.num(accounts[i]['jobs'])} jobs · ${F.amt(accounts[i]['revenue'])}'
                          '${accounts[i]['oldest_unpaid_days'] != null ? ' · oldest unpaid ${accounts[i]['oldest_unpaid_days']} days' : ''}'
                          '${accounts[i]['active'] == false ? ' · switched off' : ''}',
                      trail: Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(
                            F.amt(accounts[i]['owes']),
                            style: TextStyle(fontWeight: FontWeight.w800, color: asInt(accounts[i]['unpaid_jobs']) > 0 ? Hq.warnInk : Hq.ink),
                          ),
                          Text('owed', style: const TextStyle(fontSize: 11.5, color: Hq.dim)),
                        ],
                      ),
                      last: i == accounts.length - 1,
                    ),
                ],
              ),
          ],
        );
      },
    );
  }
}
