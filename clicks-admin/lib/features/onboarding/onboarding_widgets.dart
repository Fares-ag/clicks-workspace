import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/status_pill.dart';
import '../../core/helper/admin_time_picker.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import 'onboarding_logic.dart';

/// Status / free-inspection badge in the website's tones.
class OnbBadge extends StatelessWidget {
  const OnbBadge(this.meta, {super.key});
  final OnbMeta meta;

  @override
  Widget build(BuildContext context) =>
      StatusPill(label: meta.label, status: toneStatus(meta.tone));

  /// A StatusPill colour key for each tone.
  static String toneStatus(OnbTone tone) => switch (tone) {
    OnbTone.info => 'contacted',
    OnbTone.good => 'completed',
    OnbTone.warn => 'pending',
    OnbTone.muted => 'offline',
    OnbTone.neutral => 'assigned',
  };
}

/// One white section of a page, with a title and an optional link on the right.
class OnbSection extends StatelessWidget {
  const OnbSection({
    super.key,
    required this.title,
    required this.children,
    this.trailing,
  });

  final String title;
  final List<Widget> children;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: AppDecorations.card(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: AdminTypography.heading.copyWith(fontSize: 16),
                ),
              ),
              if (trailing != null) trailing!,
            ],
          ),
          const SizedBox(height: 8),
          ...children,
        ],
      ),
    );
  }
}

/// A short grey hint line.
class OnbHint extends StatelessWidget {
  const OnbHint(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Text(text, style: AdminTypography.caption),
  );
}

enum OnbBoxKind { plain, good, warn, stop }

/// A tinted box for where things stand (the website's `.onb-state`).
class OnbBox extends StatelessWidget {
  const OnbBox({super.key, required this.child, this.kind = OnbBoxKind.plain});
  final Widget child;
  final OnbBoxKind kind;

  @override
  Widget build(BuildContext context) {
    final (bg, line) = switch (kind) {
      OnbBoxKind.good => (const Color(0xFFECFDF3), const Color(0xFFA7F3D0)),
      OnbBoxKind.warn => (const Color(0xFFFFFAEB), const Color(0xFFFEC84B)),
      OnbBoxKind.stop => (const Color(0xFFFEF3F2), const Color(0xFFFECACA)),
      OnbBoxKind.plain => (AppColors.selection, AppColors.border),
    };
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(AppRadii.md),
        border: Border.all(color: line),
      ),
      child: DefaultTextStyle.merge(
        style: AdminTypography.body.copyWith(fontSize: 13),
        child: child,
      ),
    );
  }
}

/// A text link button ("Edit details", "+ Add a car").
class OnbLink extends StatelessWidget {
  const OnbLink(
    this.label, {
    super.key,
    required this.onTap,
    this.danger = false,
  });
  final String label;
  final VoidCallback? onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) => TextButton(
    onPressed: onTap,
    style: TextButton.styleFrom(
      foregroundColor: danger ? AppColors.danger : AppColors.primary,
      minimumSize: const Size(0, 40),
      padding: const EdgeInsets.symmetric(horizontal: 8),
    ),
    child: Text(label, style: const TextStyle(fontWeight: FontWeight.w600)),
  );
}

/// A field that opens a picker when tapped.
class OnbTapField extends StatelessWidget {
  const OnbTapField({
    super.key,
    required this.text,
    required this.onTap,
    this.placeholder = 'Choose',
    this.icon = Icons.expand_more,
    this.enabled = true,
  });

  final String text;
  final String placeholder;
  final VoidCallback? onTap;
  final IconData icon;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: enabled ? onTap : null,
      borderRadius: BorderRadius.circular(AppRadii.md),
      child: InputDecorator(
        isEmpty: false,
        decoration: InputDecoration(
          enabled: enabled,
          suffixIcon: Icon(icon, size: 20),
          fillColor: enabled ? AppColors.surface : AppColors.selection,
        ),
        child: Text(
          text.isEmpty ? placeholder : text,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: AdminTypography.body.copyWith(
            color: text.isEmpty || !enabled ? AppColors.muted : null,
          ),
        ),
      ),
    );
  }
}

class PickOption {
  const PickOption(this.value, this.label, {this.subtitle});
  final String value;
  final String label;
  final String? subtitle;
}

/// A bottom sheet list with a search box for long lists (makes, models, staff).
Future<String?> showPickSheet(
  BuildContext context, {
  required String title,
  required List<PickOption> options,
  String? selected,
  bool searchable = true,
}) {
  FocusManager.instance.primaryFocus?.unfocus();
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder:
        (ctx) => _PickSheet(
          title: title,
          options: options,
          selected: selected,
          searchable: searchable && options.length > 8,
        ),
  );
}

class _PickSheet extends StatefulWidget {
  const _PickSheet({
    required this.title,
    required this.options,
    required this.selected,
    required this.searchable,
  });

  final String title;
  final List<PickOption> options;
  final String? selected;
  final bool searchable;

  @override
  State<_PickSheet> createState() => _PickSheetState();
}

class _PickSheetState extends State<_PickSheet> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final q = _q.toLowerCase();
    final shown =
        q.isEmpty
            ? widget.options
            : widget.options
                .where((o) => o.label.toLowerCase().contains(q))
                .toList();
    final inset = MediaQuery.viewInsetsOf(context).bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: inset),
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.7,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Text(widget.title, style: AdminTypography.heading),
            ),
            if (widget.searchable)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: TextField(
                  autofocus: true,
                  textInputAction: TextInputAction.search,
                  decoration: const InputDecoration(
                    hintText: 'Search',
                    prefixIcon: Icon(Icons.search, size: 20),
                  ),
                  onChanged: (v) => setState(() => _q = v.trim()),
                ),
              ),
            Expanded(
              child:
                  shown.isEmpty
                      ? Center(
                        child: Text(
                          'Nothing matches.',
                          style: AdminTypography.caption,
                        ),
                      )
                      : ListView.builder(
                        itemCount: shown.length,
                        itemBuilder: (context, i) {
                          final o = shown[i];
                          final on = o.value == widget.selected;
                          return ListTile(
                            title: Text(o.label),
                            subtitle:
                                o.subtitle == null ? null : Text(o.subtitle!),
                            trailing:
                                on
                                    ? const Icon(
                                      Icons.check,
                                      color: AppColors.primary,
                                    )
                                    : null,
                            selected: on,
                            selectedColor: AppColors.primary,
                            onTap: () => Navigator.pop(context, o.value),
                          );
                        },
                      ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Date then time, on the phone's clock. Null when cancelled.
Future<DateTime?> pickDateTime(
  BuildContext context, {
  DateTime? initial,
  DateTime? firstDate,
  String title = 'Time',
}) async {
  FocusManager.instance.primaryFocus?.unfocus();
  final now = DateTime.now();
  final first = firstDate ?? now.subtract(const Duration(days: 365));
  var start = initial?.toLocal() ?? now;
  if (start.isBefore(first)) start = first;
  final last = now.add(const Duration(days: 365));
  if (start.isAfter(last)) start = last;
  final date = await showDatePicker(
    context: context,
    initialDate: start,
    firstDate: DateTime(first.year, first.month, first.day),
    lastDate: last,
  );
  if (date == null || !context.mounted) return null;
  final time = await showAdminTimePicker(
    context,
    initialTime: TimeOfDay.fromDateTime(
      initial?.toLocal() ?? DateTime(2000, 1, 1, 10),
    ),
    title: title,
  );
  if (time == null) return null;
  return DateTime(date.year, date.month, date.day, time.hour, time.minute);
}

// --- Vehicle catalogue (kept for the session, as the website keeps it 10 min) --

class OnbCatalog {
  OnbCatalog._();

  static List<PickOption>? _makes;
  static Future<List<PickOption>>? _makesLoading;
  static final _models = <String, List<PickOption>>{};
  static final _modelsLoading = <String, Future<List<PickOption>>>{};

  static List<PickOption>? get makesNow => _makes;
  static List<PickOption>? modelsNow(String makeId) => _models[makeId];

  static Future<List<PickOption>> makes() {
    if (_makes != null) return Future.value(_makes);
    return _makesLoading ??= () async {
      final res = await DioHelper.getData(url: OnboardingApi.catalog);
      _makesLoading = null;
      if (!DioHelper.isOk(res)) return const <PickOption>[];
      final list =
          asMapList(
            asMap(res.data)['makes'],
          ).map((m) => PickOption(str(m['id']), str(m['name']))).toList();
      _makes = list;
      return list;
    }();
  }

  static Future<List<PickOption>> models(String makeId) {
    if (makeId.isEmpty) return Future.value(const []);
    final seen = _models[makeId];
    if (seen != null) return Future.value(seen);
    return _modelsLoading[makeId] ??= () async {
      final res = await DioHelper.getData(
        url: OnboardingApi.models,
        query: {'make': makeId},
      );
      _modelsLoading.remove(makeId);
      if (!DioHelper.isOk(res)) return const <PickOption>[];
      final list =
          asMapList(
            asMap(res.data)['models'],
          ).map((m) => PickOption(str(m['id']), str(m['name']))).toList();
      _models[makeId] = list;
      return list;
    }();
  }

  /// The make whose name matches (case and spaces ignored).
  static String makeIdByName(String name) {
    final want = name.trim().toLowerCase();
    if (want.isEmpty) return '';
    for (final m in _makes ?? const <PickOption>[]) {
      if (m.label.trim().toLowerCase() == want) return m.value;
    }
    return '';
  }
}

/// One car: make, model (from the chosen make), year, colour and plate.
class CarFields extends StatefulWidget {
  const CarFields({
    super.key,
    required this.car,
    required this.title,
    required this.onChanged,
    this.onRemove,
  });

  final CarDraft car;
  final String title;
  final VoidCallback onChanged;
  final VoidCallback? onRemove;

  @override
  State<CarFields> createState() => _CarFieldsState();
}

class _CarFieldsState extends State<CarFields> {
  late final _year = TextEditingController(text: widget.car.year);
  late final _color = TextEditingController(text: widget.car.color);
  late final _plate = TextEditingController(text: widget.car.plate);
  List<PickOption> _makes = OnbCatalog.makesNow ?? const [];
  List<PickOption> _models = const [];
  bool _loadingModels = false;

  /// Qatar plates are digits; letters for plates from elsewhere.
  bool _plateLetters = false;

  CarDraft get car => widget.car;

  @override
  void initState() {
    super.initState();
    if (RegExp(r'[^\d\s]').hasMatch(car.plate)) _plateLetters = true;
    OnbCatalog.makes().then((list) {
      if (mounted) setState(() => _makes = list);
    });
    _loadModels();
  }

  @override
  void dispose() {
    _year.dispose();
    _color.dispose();
    _plate.dispose();
    super.dispose();
  }

  Future<void> _loadModels() async {
    final makeId = car.makeId;
    if (makeId.isEmpty) {
      setState(() => _models = const []);
      return;
    }
    final now = OnbCatalog.modelsNow(makeId);
    setState(() {
      _models = now ?? const [];
      _loadingModels = now == null;
    });
    final list = await OnbCatalog.models(makeId);
    if (!mounted || car.makeId != makeId) return;
    setState(() {
      _models = list;
      _loadingModels = false;
    });
    // A model known from a past job: choose the matching one.
    if (car.modelHint.isNotEmpty && car.modelId.isEmpty) {
      final want = car.modelHint.trim().toLowerCase();
      final match = list.where((m) => m.label.trim().toLowerCase() == want);
      car.modelId = match.isEmpty ? '' : match.first.value;
      car.modelHint = '';
      widget.onChanged();
    }
  }

  String _labelOf(List<PickOption> list, String id) {
    for (final o in list) {
      if (o.value == id) return o.label;
    }
    return '';
  }

  Future<void> _chooseMake() async {
    final picked = await showPickSheet(
      context,
      title: 'Make',
      options: _makes,
      selected: car.makeId,
    );
    if (picked == null || picked == car.makeId) return;
    car.makeId = picked;
    car.modelId = '';
    car.modelHint = '';
    widget.onChanged();
    _loadModels();
  }

  Future<void> _chooseModel() async {
    if (car.makeId.isEmpty) return;
    final picked = await showPickSheet(
      context,
      title: 'Model',
      options: _models,
      selected: car.modelId,
    );
    if (picked == null) return;
    setState(() => car.modelId = picked);
    widget.onChanged();
  }

  @override
  Widget build(BuildContext context) {
    final latest = DateTime.now().year + 1;
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.fromLTRB(12, 4, 12, 0),
      decoration: BoxDecoration(
        color: AppColors.pageBackground,
        borderRadius: BorderRadius.circular(AppRadii.md),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  widget.title,
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              if (widget.onRemove != null)
                OnbLink('Remove', danger: true, onTap: widget.onRemove),
            ],
          ),
          const SizedBox(height: 4),
          AdminLabeledField(
            label: 'Make',
            required: true,
            child: OnbTapField(
              text: _labelOf(_makes, car.makeId),
              placeholder: _makes.isEmpty ? 'Loading…' : 'Select make',
              onTap: _makes.isEmpty ? null : _chooseMake,
            ),
          ),
          AdminLabeledField(
            label: 'Model',
            required: true,
            child: OnbTapField(
              text: _labelOf(_models, car.modelId),
              placeholder:
                  car.makeId.isEmpty
                      ? 'Choose the make first'
                      : (_loadingModels ? 'Loading…' : 'Select model'),
              enabled: car.makeId.isNotEmpty,
              onTap: _loadingModels ? null : _chooseModel,
            ),
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: AdminLabeledField(
                  label: 'Year',
                  required: true,
                  child: TextField(
                    controller: _year,
                    keyboardType: TextInputType.number,
                    textInputAction: TextInputAction.next,
                    inputFormatters: [
                      FilteringTextInputFormatter.digitsOnly,
                      LengthLimitingTextInputFormatter(4),
                    ],
                    decoration: InputDecoration(hintText: '${latest - 5}'),
                    onChanged: (v) {
                      car.year = v;
                      widget.onChanged();
                    },
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: AdminLabeledField(
                  label: 'Plate',
                  required: true,
                  child: TextField(
                    controller: _plate,
                    keyboardType:
                        _plateLetters
                            ? TextInputType.text
                            : TextInputType.number,
                    textCapitalization: TextCapitalization.characters,
                    autocorrect: false,
                    enableSuggestions: false,
                    textInputAction: TextInputAction.next,
                    inputFormatters: [LengthLimitingTextInputFormatter(20)],
                    decoration: InputDecoration(
                      hintText: '123456',
                      suffixIcon: IconButton(
                        tooltip:
                            _plateLetters
                                ? 'Digits keyboard'
                                : 'Letters keyboard',
                        icon: Text(
                          _plateLetters ? '123' : 'ABC',
                          style: AdminTypography.caption.copyWith(
                            fontWeight: FontWeight.w700,
                            color: AppColors.primary,
                          ),
                        ),
                        onPressed:
                            () =>
                                setState(() => _plateLetters = !_plateLetters),
                      ),
                    ),
                    onChanged: (v) {
                      car.plate = v;
                      widget.onChanged();
                    },
                  ),
                ),
              ),
            ],
          ),
          AdminLabeledField(
            label: 'Colour (optional)',
            child: TextField(
              controller: _color,
              textCapitalization: TextCapitalization.words,
              textInputAction: TextInputAction.done,
              inputFormatters: [LengthLimitingTextInputFormatter(40)],
              decoration: const InputDecoration(hintText: 'White'),
              onChanged: (v) {
                car.color = v;
                widget.onChanged();
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// Runs [onTick] every [every] while this page is on top and the app is in
/// front (the website polls only while its tab is visible).
mixin PollWhileVisible<T extends StatefulWidget>
    on State<T>, WidgetsBindingObserver {
  Timer? _pollTimer;
  bool _inFront = true;

  Duration get pollEvery;
  void onPollTick();

  void startPolling() {
    WidgetsBinding.instance.addObserver(this);
    _pollTimer = Timer.periodic(pollEvery, (_) {
      if (!mounted || !_inFront) return;
      if (ModalRoute.of(context)?.isCurrent == false) return;
      onPollTick();
    });
  }

  void stopPolling() {
    WidgetsBinding.instance.removeObserver(this);
    _pollTimer?.cancel();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final wasInFront = _inFront;
    _inFront = state == AppLifecycleState.resumed;
    // Back in front: catch up at once.
    if (_inFront && !wasInFront && mounted) onPollTick();
  }
}

/// Copies text and says so; false when the phone refused.
Future<bool> copyText(BuildContext context, String text) async {
  try {
    await Clipboard.setData(ClipboardData(text: text));
    return true;
  } catch (_) {
    if (context.mounted) {
      showToast(
        context,
        'The message could not be copied. Select the text and copy it by hand.',
        error: true,
      );
    }
    return false;
  }
}
