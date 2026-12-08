import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../businesses/business_api.dart';
import '../businesses/business_widgets.dart';

/// "Add New Source" (website components/AddSourceModal.jsx). Pops `true`.
class AddSourceSheet extends StatefulWidget {
  const AddSourceSheet({super.key});

  @override
  State<AddSourceSheet> createState() => _AddSourceSheetState();
}

class _AddSourceSheetState extends State<AddSourceSheet> {
  final _main = TextEditingController();
  final _sub = TextEditingController();
  final _notes = TextEditingController();
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _main.dispose();
    _sub.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _create() async {
    setState(() => _error = null);
    final main = _main.text.trim();
    final sub = _sub.text.trim();
    if (main.isEmpty || sub.isEmpty) {
      setState(() => _error = 'Main Source and Sub Source are required');
      return;
    }
    setState(() => _saving = true);
    final res = await DioHelper.postData(
      url: BusinessApi.sources,
      data: {
        'mainSourceName': main,
        'subSources': [
          {'name': sub, 'notes': _notes.text.trim()},
        ],
      },
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Failed to create source';
    });
  }

  @override
  Widget build(BuildContext context) {
    return SheetFrame(
      title: 'Add New Source',
      subtitle: 'Add your source details',
      saveLabel: 'Add Source',
      saving: _saving,
      error: _error,
      onSave: _create,
      children: [
        LabeledInput(
          label: 'Main Source',
          required: true,
          controller: _main,
          hint: 'e.g. Social Media',
          capitalization: TextCapitalization.words,
        ),
        LabeledInput(
          label: 'Sub Source',
          required: true,
          controller: _sub,
          hint: 'e.g. Instagram',
          capitalization: TextCapitalization.words,
        ),
        LabeledInput(
          label: 'Notes',
          controller: _notes,
          maxLines: 4,
          hint: 'Add any additional notes about this source...',
        ),
      ],
    );
  }
}

class _SubRow {
  _SubRow({this.id, required String name, this.notes = ''})
    : name = TextEditingController(text: name);
  final String? id;
  final TextEditingController name;
  final String notes;
}

/// "Edit Source" (website components/EditSourceModal.jsx): rename the main
/// source, rename, remove or add sub-sources. Pops `true` when saved.
class EditSourceSheet extends StatefulWidget {
  const EditSourceSheet({super.key, required this.source});
  final Map<String, dynamic> source;

  @override
  State<EditSourceSheet> createState() => _EditSourceSheetState();
}

class _EditSourceSheetState extends State<EditSourceSheet> {
  late final _main = TextEditingController(
    text: '${widget.source['mainSourceName'] ?? ''}',
  );
  final _newSub = TextEditingController();
  late final List<_SubRow> _subs = [
    if (widget.source['subSources'] is List)
      for (final s in (widget.source['subSources'] as List).whereType<Map>())
        _SubRow(
          id: s['_id']?.toString(),
          name: '${s['name'] ?? ''}',
          notes: '${s['notes'] ?? ''}',
        ),
  ];
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _newSub.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _main.dispose();
    _newSub.dispose();
    for (final s in _subs) {
      s.name.dispose();
    }
    super.dispose();
  }

  void _addSub() {
    final name = _newSub.text.trim();
    if (name.isEmpty) return;
    if (_subs.any(
      (s) => s.name.text.trim().toLowerCase() == name.toLowerCase(),
    )) {
      setState(() => _error = 'Sub-source already exists');
      return;
    }
    setState(() {
      _subs.add(_SubRow(name: name));
      _newSub.clear();
      _error = null;
    });
  }

  void _removeSub(int i) {
    final row = _subs.removeAt(i);
    setState(() {});
    WidgetsBinding.instance.addPostFrameCallback((_) => row.name.dispose());
  }

  Future<void> _save() async {
    setState(() => _error = null);
    if (_main.text.trim().isEmpty) {
      setState(() => _error = 'Main Source is required');
      return;
    }
    if (_subs.any((s) => s.name.text.trim().isEmpty)) {
      setState(() => _error = 'Sub-source names cannot be empty');
      return;
    }
    setState(() => _saving = true);
    final res = await DioHelper.putData(
      url: BusinessApi.source('${widget.source['_id']}'),
      data: {
        'mainSourceName': _main.text.trim(),
        'subSources': [
          for (final s in _subs)
            {
              if (s.id != null) '_id': s.id,
              'name': s.name.text.trim(),
              'notes': s.notes,
            },
        ],
      },
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = DioHelper.errorMessage(res) ?? 'Failed to update source';
    });
  }

  @override
  Widget build(BuildContext context) {
    return SheetFrame(
      title: 'Edit Source',
      subtitle: 'Update source details and manage sub-sources',
      saveLabel: 'Update Source',
      saving: _saving,
      error: _error,
      onSave: _save,
      children: [
        LabeledInput(
          label: 'Main Source',
          required: true,
          controller: _main,
          hint: 'e.g. Social Media',
        ),
        Text('Sub Sources', style: AdminTypography.label),
        const SizedBox(height: 6),
        if (_subs.isEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              'No sub-sources yet. Add one below.',
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
          ),
        for (var i = 0; i < _subs.length; i++)
          Padding(
            key: ObjectKey(_subs[i]),
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _subs[i].name,
                    decoration: const InputDecoration(
                      hintText: 'Sub-source name',
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Remove sub-source',
                  icon: const Icon(Icons.close, color: AppColors.danger),
                  onPressed: () => _removeSub(i),
                ),
              ],
            ),
          ),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _newSub,
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => _addSub(),
                decoration: const InputDecoration(
                  hintText: 'Type new sub-source name...',
                ),
              ),
            ),
            const SizedBox(width: 8),
            TextButton(
              onPressed: _newSub.text.trim().isEmpty ? null : _addSub,
              child: const Text('+ Add'),
            ),
          ],
        ),
        const SizedBox(height: 14),
      ],
    );
  }
}
