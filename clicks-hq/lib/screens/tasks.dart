import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';

/// Head office's own to-do list, shared with the website.
class TasksScreen extends StatefulWidget {
  const TasksScreen({super.key});
  @override
  State<TasksScreen> createState() => _TasksScreenState();
}

class _TasksScreenState extends State<TasksScreen> {
  bool openOnly = true;
  final _live = GlobalKey<LiveState>();

  Future<void> _add() async {
    final made = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const NewTaskScreen()));
    if (made == true) _live.currentState?.reload(quiet: true);
  }

  @override
  Widget build(BuildContext context) {
    return Live(
      key: _live,
      title: 'Tasks',
      args: openOnly,
      keepAs: 'tasks',
      load: (api) => api.get('/super/tasks', query: openOnly ? {'open': 1} : null),
      builder: (context, data, state) {
        final tasks = data.map['tasks'].list.map((t) => t.map).toList();
        final c = data.map['counts'].map;
        return HqPage(
          title: 'Tasks',
          kicker: '${F.num(c['open'])} open${asInt(c['late']) > 0 ? ' · ${F.num(c['late'])} late' : ''}',
          onRefresh: refreshOf(state),
          actions: [IconBox(icon: Icons.add_rounded, label: 'New task', onTap: _add)],
          children: [
            Pills(options: const [(true, 'Open'), (false, 'All, with done')], selected: openOnly, onSelect: (v) => setState(() => openOnly = v)),
            Freshness(state),
            if (tasks.isEmpty) Empty(openOnly ? 'Nothing open. Add a task, or make one from an alert.' : 'No tasks yet.'),
            for (final t in tasks) _TaskCard(task: t, onChanged: () => state.reload(quiet: true)),
          ],
        );
      },
    );
  }
}

class _TaskCard extends StatefulWidget {
  const _TaskCard({required this.task, required this.onChanged});
  final Json task;
  final VoidCallback onChanged;
  @override
  State<_TaskCard> createState() => _TaskCardState();
}

class _TaskCardState extends State<_TaskCard> {
  bool busy = false;

  Future<void> _done(bool on) async {
    setState(() => busy = true);
    try {
      await context.api.patch('/super/tasks/${widget.task['id']}', {'done': on});
      widget.onChanged();
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _remove() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Remove this task?'),
        content: Text(widget.task['title'].str()),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep')),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Remove', style: TextStyle(color: Hq.bad)),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await context.api.delete('/super/tasks/${widget.task['id']}');
      widget.onChanged();
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.task;
    final done = t['done'] == true;
    final late = t['late'] == true;
    return Box(
      color: late ? Hq.warnTint : null,
      border: late ? Hq.warnLine : null,
      padding: const EdgeInsets.fromLTRB(6, 6, 6, 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          busy
              ? const Padding(
                  padding: EdgeInsets.all(14),
                  child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
                )
              : Checkbox(value: done, onChanged: (v) => _done(v ?? false), activeColor: Hq.good),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    t['title'].str(),
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: done ? Hq.dim : Hq.ink,
                      decoration: done ? TextDecoration.lineThrough : null,
                    ),
                  ),
                  if (t['note'].str().isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: Text(t['note'].str(), style: const TextStyle(fontSize: 13, color: Hq.body)),
                    ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      if (t['country'] != null) Badge2(t['country'].str()),
                      if (t['due'] != null)
                        Badge2(late ? 'Late · due ${F.day(t['due'])}' : 'Due ${F.day(t['due'])}', tone: late ? Tone.warn : Tone.plain),
                      if (t['owner'].str().isNotEmpty) Text('for ${t['owner']}', style: const TextStyle(fontSize: 12, color: Hq.dim)),
                      Text(
                        done ? 'done by ${t['done_by']}' : 'added by ${t['by']} ${F.ago(t['at'])}',
                        style: const TextStyle(fontSize: 12, color: Hq.dim),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
          IconButton(
            tooltip: 'Remove',
            onPressed: _remove,
            icon: const Icon(Icons.delete_outline_rounded, color: Hq.faint),
          ),
        ],
      ),
    );
  }
}

/// A new task; from an alert it comes filled in.
class NewTaskScreen extends StatefulWidget {
  const NewTaskScreen({super.key, this.title, this.country, this.kind});
  final String? title;
  final String? country;
  final String? kind;
  @override
  State<NewTaskScreen> createState() => _NewTaskScreenState();
}

class _NewTaskScreenState extends State<NewTaskScreen> {
  late final _title = TextEditingController(text: widget.title ?? '');
  final _note = TextEditingController();
  final _owner = TextEditingController();
  DateTime? due;
  bool busy = false;
  String? error;

  @override
  void dispose() {
    _title.dispose();
    _note.dispose();
    _owner.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final title = _title.text.trim();
    if (title.length < 3) {
      setState(() => error = 'Write what needs doing (3 letters at least).');
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await context.api.post('/super/tasks', {
        'title': title,
        if (_note.text.trim().isNotEmpty) 'note': _note.text.trim(),
        if (widget.country != null) 'country': widget.country,
        if (widget.kind != null) 'kind': widget.kind,
        if (_owner.text.trim().isNotEmpty) 'owner_name': _owner.text.trim(),
        if (due != null) 'due': due!.toIso8601String().substring(0, 10),
      });
      if (!mounted) return;
      toast(context, 'Task added. It shows on the website too.');
      Navigator.of(context).pop(true);
    } on ApiError catch (e) {
      setState(() {
        busy = false;
        error = e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return HqPage(
      title: 'New task',
      kicker: widget.country == null ? 'Head office' : 'About ${widget.country}',
      children: [
        TextField(
          controller: _title,
          maxLength: 160,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(labelText: 'What needs doing'),
        ),
        TextField(
          controller: _note,
          maxLines: 4,
          minLines: 2,
          maxLength: 1000,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(labelText: 'Note (optional)'),
        ),
        TextField(
          controller: _owner,
          maxLength: 120,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(labelText: 'Who does it (optional)'),
        ),
        Box(
          onTap: () async {
            final now = DateTime.now();
            final d = await showDatePicker(context: context, firstDate: now, lastDate: now.add(const Duration(days: 365)), initialDate: due ?? now);
            if (d != null) setState(() => due = d);
          },
          child: Row(
            children: [
              const Icon(Icons.event_outlined, color: Hq.dim),
              const SizedBox(width: 12),
              Expanded(
                child: Text(due == null ? 'No due date' : 'Due ${F.day(due)}', style: const TextStyle(fontWeight: FontWeight.w600)),
              ),
              if (due != null) IconButton(tooltip: 'No due date', onPressed: () => setState(() => due = null), icon: const Icon(Icons.close_rounded)),
            ],
          ),
        ),
        if (error != null) Note(error!, tone: Tone.bad, icon: Icons.error_outline_rounded),
        FilledButton(onPressed: busy ? null : _save, child: Text(busy ? 'Adding…' : 'Add task')),
      ],
    );
  }
}
