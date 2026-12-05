import 'dart:async';

import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';

String jobStatusWords(String s) => switch (s) {
  'pending' => 'Waiting for a technician',
  'assigned' => 'Technician assigned',
  'accepted' => 'Accepted',
  'en_route' => 'On the way',
  'arrived' => 'Arrived',
  'in_progress' => 'Working',
  'on_hold' => 'On hold',
  'completed' => 'Completed',
  'cancelled' => 'Cancelled',
  _ => s.isEmpty ? 'Unknown' : s,
};

Tone jobStatusTone(String s) => switch (s) {
  'completed' => Tone.good,
  'cancelled' => Tone.bad,
  'pending' || 'on_hold' => Tone.warn,
  _ => Tone.info,
};

/// One box for every country: a customer, a job reference, a phone number or
/// a technician. Same as the website's search (3 letters at least).
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key});
  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _c = TextEditingController();
  Timer? _wait;
  Json? result;
  ApiError? error;
  bool busy = false;
  int _ticket = 0;

  void _changed(String q) {
    _wait?.cancel();
    if (q.trim().length < 3) {
      setState(() {
        result = null;
        error = null;
        busy = false;
      });
      return;
    }
    _wait = Timer(const Duration(milliseconds: 350), () => _run(q.trim()));
  }

  Future<void> _run(String q) async {
    final ticket = ++_ticket;
    setState(() => busy = true);
    try {
      final res = await context.api.get('/super/search', query: {'q': q});
      if (!mounted || ticket != _ticket) return;
      setState(() {
        result = res.map;
        error = null;
        busy = false;
      });
    } on ApiError catch (e) {
      if (!mounted || ticket != _ticket) return;
      setState(() {
        error = e;
        busy = false;
      });
    }
  }

  @override
  void dispose() {
    _wait?.cancel();
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final r = result;
    final children = <Widget>[
      TextField(
        controller: _c,
        autofocus: true,
        textInputAction: TextInputAction.search,
        onChanged: _changed,
        onSubmitted: (q) => q.trim().length >= 3 ? _run(q.trim()) : null,
        decoration: InputDecoration(
          hintText: 'Name, phone, job reference',
          prefixIcon: const Icon(Icons.search_rounded),
          suffixIcon: busy
              ? const Padding(
                  padding: EdgeInsets.all(14),
                  child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
                )
              : (_c.text.isEmpty
                    ? null
                    : IconButton(
                        tooltip: 'Clear',
                        icon: const Icon(Icons.close_rounded),
                        onPressed: () {
                          _c.clear();
                          _changed('');
                        },
                      )),
        ),
      ),
    ];
    if (error != null) children.add(Note(error!.message, tone: Tone.bad, icon: Icons.error_outline_rounded));
    if (r == null && error == null) {
      children.add(
        const Note('Searches every country at once: customers, jobs and technicians. Type 3 letters or more.', icon: Icons.travel_explore_rounded),
      );
    }
    if (r != null) {
      final customers = r['customers'].list.map((c) => c.map).toList();
      final countries = r['countries'].list.map((c) => c.map).toList();
      final jobs = [
        for (final c in countries)
          for (final j in c['jobs'].list) (j.map, c),
      ];
      final techs = [
        for (final c in countries)
          for (final t in c['technicians'].list) (t.map, c),
      ];
      if (asInt(r['found']) == 0) children.add(const Empty('Nothing found in any country.', icon: Icons.search_off_rounded));
      if (jobs.isNotEmpty) {
        children.add(SectionLabel('Jobs · ${jobs.length}'));
        children.add(
          ListBox(
            children: [
              for (var i = 0; i < jobs.length; i++)
                RowTile(
                  lead: Avatar(jobs[i].$1['service'].str('J'), tone: jobStatusTone(jobs[i].$1['status'].str()), size: 38, square: true),
                  title: '${jobs[i].$1['reference']} · ${jobs[i].$1['service']}',
                  sub: '${jobs[i].$2['name']} · ${jobs[i].$1['customer']} · ${jobStatusWords(jobs[i].$1['status'].str())}',
                  last: i == jobs.length - 1,
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => JobView(job: jobs[i].$1, country: jobs[i].$2),
                    ),
                  ),
                ),
            ],
          ),
        );
      }
      if (customers.isNotEmpty) {
        children.add(SectionLabel('Customers · ${customers.length}'));
        children.add(
          ListBox(
            children: [
              for (var i = 0; i < customers.length; i++)
                RowTile(
                  lead: Avatar(customers[i]['name'].str('?'), size: 38),
                  title: customers[i]['name'].str('No name'),
                  sub: '${customers[i]['phone']} · ${customers[i]['country']} · joined ${F.day(customers[i]['joined'])}',
                  last: i == customers.length - 1,
                  trail: IconButton(
                    tooltip: 'Call',
                    icon: const Icon(Icons.call_outlined, color: Hq.red),
                    onPressed: () => openOutside(context, 'tel:${customers[i]['phone']}'),
                  ),
                ),
            ],
          ),
        );
      }
      if (techs.isNotEmpty) {
        children.add(SectionLabel('Technicians · ${techs.length}'));
        children.add(
          ListBox(
            children: [
              for (var i = 0; i < techs.length; i++)
                RowTile(
                  lead: Avatar(techs[i].$1['name'].str('?'), tone: techs[i].$1['active'] == true ? Tone.good : Tone.plain, size: 38),
                  title: techs[i].$1['name'].str(),
                  sub:
                      '${techs[i].$2['name']} · ${techs[i].$1['status'].str().isEmpty ? 'status unknown' : techs[i].$1['status']}'
                      '${techs[i].$1['active'] == true ? '' : ' · account off'}',
                  last: i == techs.length - 1,
                  trail: IconButton(
                    tooltip: 'Call',
                    icon: const Icon(Icons.call_outlined, color: Hq.red),
                    onPressed: () => openOutside(context, 'tel:${techs[i].$1['phone']}'),
                  ),
                ),
            ],
          ),
        );
      }
    }
    return HqPage(title: 'Search', kicker: 'Every country', children: children);
  }
}

/// A job found by search. There is no job-detail call for head office, so
/// this shows what search returns and hands over to the country's admin.
class JobView extends StatelessWidget {
  const JobView({super.key, required this.job, required this.country});
  final Json job;
  final Json country;

  @override
  Widget build(BuildContext context) {
    final status = job['status'].str();
    return HqPage(
      kicker: country['name'].str(),
      title: job['reference'].str(),
      titleLead: CountryDot(country['code']?.toString(), size: 13),
      children: [
        Row(children: [Badge2(jobStatusWords(status), tone: jobStatusTone(status))]),
        Box(
          child: Column(
            children: [
              KV('Service', job['service'].str('–')),
              KV('Customer', job['customer'].str('–')),
              KV('Phone', job['phone'].str('–'), onTap: job['phone'] == null ? null : () => openOutside(context, 'tel:${job['phone']}')),
              KV('Made', F.dayTime(job['made'])),
              KV('Country', country['name'].str(), last: true),
            ],
          ),
        ),
        const Note('Prices, the technician and the job\'s history are in the country\'s admin website, where the job can also be changed.'),
        FilledButton.icon(
          onPressed: () => openOutside(context, '${Config.countryAdminWebsite}/jobs/${job['id']}'),
          icon: const Icon(Icons.open_in_new_rounded, size: 18),
          label: Text('Open in ${country['name']} admin'),
        ),
      ],
    );
  }
}
