import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/forms/form_fields.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'membership_api.dart';
import 'plan_form.dart';

/// Create or edit one membership package, on a page of its own.
/// Mirrors pages/Memberships/MembershipPlanEditor.jsx. Pops `true` when saved.
class MembershipPlanEditor extends StatefulWidget {
  const MembershipPlanEditor({
    super.key,
    this.plan,
    this.meta,
    this.nextSortOrder = 0,
  });

  final Map<String, dynamic>? plan;
  final Map<String, dynamic>? meta;
  final int nextSortOrder;

  @override
  State<MembershipPlanEditor> createState() => _MembershipPlanEditorState();
}

class _MembershipPlanEditorState extends State<MembershipPlanEditor> {
  late final PlanForm _form;
  Map<String, dynamic>? _meta;
  bool _showErrors = false;
  bool _saving = false;
  bool _eligibleTouched = false;
  List<String> _serverErrors = const [];

  Map<String, dynamic>? get _plan => widget.plan;
  bool get _isNew => _plan == null;
  int get _members => (_plan?['activeMembers'] as num?)?.toInt() ?? 0;

  @override
  void initState() {
    super.initState();
    _meta = widget.meta;
    _form = PlanForm.fromPlan(
      _plan,
      _meta,
      nextSortOrder: widget.nextSortOrder,
    );
    if (_meta == null) _loadMeta();
  }

  Future<void> _loadMeta() async {
    await DioHelper.getWithMemory(
      url: MembershipApi.planMeta,
      onData: (data) {
        if (!mounted || data is! Map) return;
        setState(() {
          _meta = Map<String, dynamic>.from(data);
          // A new package starts with the usual discounted services.
          if (_isNew &&
              !_eligibleTouched &&
              _form.eligibleServiceTypes.isEmpty) {
            final d = _meta!['defaultDiscountServiceTypes'];
            if (d is List) {
              _form.eligibleServiceTypes = d.map((e) => '$e').toList();
            }
          }
        });
      },
    );
  }

  /// After the first Save, the error list follows what is typed.
  void _touch() {
    if (_showErrors) setState(() {});
  }

  Future<void> _save() async {
    final errors = validatePlanForm(_form, mapOf(_meta?['limits']));
    setState(() {
      _showErrors = true;
      _serverErrors = const [];
    });
    if (errors.isNotEmpty) return;
    setState(() => _saving = true);
    final body = _form.toPayload();
    final res =
        _isNew
            ? await DioHelper.postData(url: MembershipApi.plans, data: body)
            : await DioHelper.patchData(
              url: MembershipApi.plan(str(_plan!['id'] ?? _plan!['_id'])),
              data: body,
            );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(true);
      return;
    }
    final data = res.data;
    final list =
        data is Map && data['errors'] is List
            ? data['errors'] as List
            : const [];
    setState(() {
      _saving = false;
      _serverErrors =
          list.isNotEmpty
              ? list.map((e) => '$e').toList()
              : [DioHelper.errorMessage(res) ?? 'Could not save the package'];
    });
  }

  @override
  Widget build(BuildContext context) {
    final form = _form;
    final options = serviceOptions(_meta, form);
    final emergency =
        ((_meta?['emergencyServiceTypes'] as List?) ?? const [])
            .map((e) => '$e')
            .toSet();
    final codeChanged =
        !_isNew && form.code.trim().toLowerCase() != str(_plan!['code']);
    final emergencyChanged =
        !_isNew && form.coversEmergency != (_plan!['coversEmergency'] == true);
    final shownErrors = [
      if (_showErrors) ...validatePlanForm(form, mapOf(_meta?['limits'])),
      ..._serverErrors,
    ];
    final members = _members;

    return LeaveFormGuard(
      child: Scaffold(
        backgroundColor: AppColors.pageBackground,
        body: SafeArea(
          child: Column(
            children: [
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(12, 12, 12, 24),
                  keyboardDismissBehavior:
                      ScrollViewKeyboardDismissBehavior.onDrag,
                  children: [
                    AdminDetailHeader(
                      title:
                          _isNew
                              ? 'New membership package'
                              : 'Edit ${str(_plan!['name_en'])}',
                      subtitle:
                          _isNew
                              ? null
                              : '${str(_plan!['code'])} · ${members == 0 ? 'No active members' : '$members active member${members == 1 ? '' : 's'}'}',
                    ),
                    const SizedBox(height: AppSpacing.md),
                    if (!_isNew && members > 0)
                      _Note(
                        '${members == 1 ? '1 active member keeps' : '$members active members keep'} '
                        'the price, discount and included services they bought. '
                        'Changes apply to new purchases.',
                      ),
                    _Section(
                      title: 'Package',
                      text:
                          'How the package is named, what kind it is and where it sits in the app.',
                      children: [
                        _Text(
                          label: 'Name (English)',
                          value: form.nameEn,
                          onChanged: (v) {
                            form.nameEn = v;
                            _touch();
                          },
                        ),
                        _Text(
                          label: 'Name (Arabic) (shown in the Arabic app)',
                          value: form.nameAr,
                          rtl: true,
                          onChanged: (v) {
                            form.nameAr = v;
                            _touch();
                          },
                        ),
                        AdminDropdown<String>(
                          label: 'Kind of package',
                          value: form.category,
                          items:
                              categoryOptions(
                                _meta,
                              ).map((c) => str(c['code'])).toList(),
                          itemLabel:
                              (code) => str(
                                categoryOptions(_meta).firstWhere(
                                  (c) => c['code'] == code,
                                  orElse: () => {'name_en': code},
                                )['name_en'],
                              ),
                          onChanged:
                              (v) => setState(
                                () => form.category = v ?? 'general',
                              ),
                        ),
                        const _Hint(
                          'Customers filter by kind, and a car can hold one package of each kind at a time.',
                        ),
                        _Text(
                          label: 'Code',
                          value: form.code,
                          hint: 'e.g. gold',
                          help:
                              'Internal id, lowercase. Not shown to customers.',
                          plain: true,
                          onChanged: (v) => setState(() => form.code = v),
                        ),
                        _Text(
                          label: 'Order in the app',
                          value: form.sortOrder,
                          number: true,
                          help: 'Lower numbers are listed first.',
                          onChanged: (v) {
                            form.sortOrder = v;
                            _touch();
                          },
                        ),
                        _Text(
                          label: 'Description (English) (optional)',
                          value: form.descriptionEn,
                          hint:
                              'e.g. Three full washes every week and a polish once a month.',
                          lines: 2,
                          maxLength: 600,
                          onChanged: (v) {
                            form.descriptionEn = v;
                            _touch();
                          },
                        ),
                        _Text(
                          label: 'Description (Arabic) (optional)',
                          value: form.descriptionAr,
                          lines: 2,
                          maxLength: 600,
                          rtl: true,
                          help:
                              'One or two lines shown under the name where customers choose a package.',
                          onChanged: (v) {
                            form.descriptionAr = v;
                            _touch();
                          },
                        ),
                        if (codeChanged)
                          const _Note(
                            'Existing memberships keep the old code in their records; '
                            'reports filtered by code will show both.',
                          ),
                        _Toggle(
                          title: 'On sale in the customer app',
                          text:
                              'Taking a package off sale hides it from customers. '
                              'Existing members keep their membership until it ends.',
                          value: form.active,
                          onChanged: (v) => setState(() => form.active = v),
                        ),
                      ],
                    ),
                    _Section(
                      title: 'Discount',
                      text: 'What members pay less on the services you tick.',
                      children: [
                        _Text(
                          label: 'Discount (%)',
                          value: form.discountPercent,
                          number: true,
                          onChanged: (v) {
                            form.discountPercent = v;
                            _touch();
                          },
                        ),
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                'Discounted services',
                                style: AdminTypography.label,
                              ),
                            ),
                            TextButton(
                              onPressed:
                                  () => setState(() {
                                    _eligibleTouched = true;
                                    form.eligibleServiceTypes = [...options];
                                  }),
                              child: const Text('Select all'),
                            ),
                            TextButton(
                              onPressed:
                                  () => setState(() {
                                    _eligibleTouched = true;
                                    form.eligibleServiceTypes = [];
                                  }),
                              child: const Text('Clear'),
                            ),
                          ],
                        ),
                        _ServicePicker(
                          options: options,
                          selected: form.eligibleServiceTypes,
                          emergency: emergency,
                          onChanged:
                              (list) => setState(() {
                                _eligibleTouched = true;
                                form.eligibleServiceTypes = list;
                              }),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        _Toggle(
                          title: 'Also cover emergency services',
                          text:
                              'SOS, towing, jump start and breakdown. Off by default: emergency '
                              'jobs are charged in full even for members.',
                          value: form.coversEmergency,
                          onChanged:
                              (v) => setState(() => form.coversEmergency = v),
                        ),
                        if (emergencyChanged && members > 0)
                          _Note(
                            'Unlike the other settings, this applies to the $members existing '
                            'member${members == 1 ? '' : 's'} immediately (except memberships '
                            'with their own override).',
                            warn: true,
                          ),
                      ],
                    ),
                    _Section(
                      title: 'Billing options',
                      text:
                          'The prices customers can choose from. A package on sale needs at least one.',
                      children: [
                        for (final def in planIntervals)
                          _BillingOption(
                            label: def.label,
                            row: form.intervals[def.key]!,
                            options: options,
                            emergency: emergency,
                            onChanged: () => setState(() {}),
                            onTyped: _touch,
                          ),
                      ],
                    ),
                  ],
                ),
              ),
              _Footer(
                errors: shownErrors,
                saving: _saving,
                saveLabel: _isNew ? 'Create package' : 'Save changes',
                onSave: _save,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Footer extends StatelessWidget {
  const _Footer({
    required this.errors,
    required this.saving,
    required this.saveLabel,
    required this.onSave,
  });

  final List<String> errors;
  final bool saving;
  final String saveLabel;
  final VoidCallback onSave;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(top: BorderSide(color: AppColors.border)),
      ),
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (errors.isNotEmpty)
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 120),
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (final e in errors)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Text(
                          '• $e',
                          style: AdminTypography.caption.copyWith(
                            color: AppColors.danger,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          if (errors.isNotEmpty) const SizedBox(height: 6),
          AdminFormActions(
            onCancel: () => Navigator.of(context).maybePop(),
            onSave: onSave,
            saveLabel: saveLabel,
            loading: saving,
          ),
        ],
      ),
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({
    required this.title,
    required this.text,
    required this.children,
  });
  final String title;
  final String text;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return AdminCard(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: AdminTypography.heading),
          const SizedBox(height: 2),
          Text(
            text,
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: AppSpacing.sm),
          const Divider(height: 1),
          const SizedBox(height: AppSpacing.md),
          ...children,
        ],
      ),
    );
  }
}

class _Hint extends StatelessWidget {
  const _Hint(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 0, bottom: 14),
      child: Text(
        text,
        style: AdminTypography.caption.copyWith(color: AppColors.muted),
      ),
    );
  }
}

class _Note extends StatelessWidget {
  const _Note(this.text, {this.warn = false});
  final String text;
  final bool warn;

  @override
  Widget build(BuildContext context) {
    final color = warn ? AppColors.warning : AppColors.info;
    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(AppRadii.md),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.info_outline, size: 18, color: color),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: AdminTypography.caption)),
        ],
      ),
    );
  }
}

/// One labelled text box. Keeps its own text; reports every change.
class _Text extends StatelessWidget {
  const _Text({
    required this.label,
    required this.value,
    required this.onChanged,
    this.hint,
    this.help,
    this.number = false,
    this.decimal = false,
    this.rtl = false,
    this.plain = false,
    this.lines = 1,
    this.maxLength,
    this.suffix,
    this.prefix,
  });

  final String label;
  final String value;
  final ValueChanged<String> onChanged;
  final String? hint;
  final String? help;
  final bool number;
  final bool decimal;
  final bool rtl;
  final bool plain;
  final int lines;
  final int? maxLength;
  final String? suffix;
  final String? prefix;

  @override
  Widget build(BuildContext context) {
    return AdminLabeledField(
      label: label,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextFormField(
            initialValue: value,
            onChanged: onChanged,
            maxLines: lines,
            minLines: lines,
            maxLength: maxLength,
            textDirection: rtl ? TextDirection.rtl : null,
            autocorrect: !plain,
            enableSuggestions: !plain,
            textCapitalization: TextCapitalization.none,
            keyboardType:
                number
                    ? TextInputType.numberWithOptions(
                      decimal: decimal,
                      signed: false,
                    )
                    : (lines > 1
                        ? TextInputType.multiline
                        : TextInputType.text),
            decoration: InputDecoration(
              hintText: hint,
              suffixText: suffix,
              prefixText: prefix,
              counterText: maxLength == null ? null : '',
            ),
          ),
          if (help != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                help!,
                style: AdminTypography.caption.copyWith(color: AppColors.muted),
              ),
            ),
        ],
      ),
    );
  }
}

class _Toggle extends StatelessWidget {
  const _Toggle({
    required this.title,
    required this.text,
    required this.value,
    required this.onChanged,
  });

  final String title;
  final String text;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: () => onChanged(!value),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (text.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(
                      text,
                      style: AdminTypography.caption.copyWith(
                        color: AppColors.muted,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(width: 8),
            Switch(
              value: value,
              activeThumbColor: AppColors.primary,
              onChanged: onChanged,
            ),
          ],
        ),
      ),
    );
  }
}

class _ServicePicker extends StatelessWidget {
  const _ServicePicker({
    required this.options,
    required this.selected,
    required this.emergency,
    required this.onChanged,
  });

  final List<String> options;
  final List<String> selected;
  final Set<String> emergency;
  final ValueChanged<List<String>> onChanged;

  @override
  Widget build(BuildContext context) {
    if (options.isEmpty) {
      return Text(
        'Loading the list of services…',
        style: AdminTypography.caption.copyWith(color: AppColors.muted),
      );
    }
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: [
        for (final name in options)
          FilterChip(
            label: Text(emergency.contains(name) ? '$name · emergency' : name),
            selected: selected.contains(name),
            onSelected:
                (on) => onChanged(
                  on
                      ? [...selected, name]
                      : selected.where((t) => t != name).toList(),
                ),
          ),
      ],
    );
  }
}

class _BillingOption extends StatelessWidget {
  const _BillingOption({
    required this.label,
    required this.row,
    required this.options,
    required this.emergency,
    required this.onChanged,
    required this.onTyped,
  });

  final String label;
  final BillingForm row;
  final List<String> options;
  final Set<String> emergency;
  final VoidCallback onChanged;
  final VoidCallback onTyped;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: row.enabled ? AppColors.surface : AppColors.pageBackground,
        borderRadius: BorderRadius.circular(AppRadii.lg),
        border: Border.all(
          color: row.enabled ? AppColors.primaryLine : AppColors.border,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Toggle(
            title: 'Offer ${label.toLowerCase()} billing',
            text: row.enabled ? '' : 'Not offered to customers.',
            value: row.enabled,
            onChanged: (v) {
              row.enabled = v;
              onChanged();
            },
          ),
          if (row.enabled) ...[
            const SizedBox(height: AppSpacing.sm),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: _Text(
                    label: 'Price',
                    value: row.priceQar,
                    number: true,
                    decimal: true,
                    prefix: '${currentCurrency()} ',
                    onChanged: (v) {
                      row.priceQar = v;
                      onTyped();
                    },
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _Text(
                    label: 'Length',
                    value: row.durationMonths,
                    number: true,
                    suffix: 'months',
                    onChanged: (v) {
                      row.durationMonths = v;
                      onTyped();
                    },
                  ),
                ),
              ],
            ),
            Text(
              'Included services',
              style: AdminTypography.body.copyWith(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 2),
            Text(
              'Free for members, up to the quantity. Leave empty if they only get the discount.',
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
            const SizedBox(height: AppSpacing.sm),
            for (var i = 0; i < row.included.length; i++)
              _IncludedItem(
                key: ValueKey(row.included[i].id),
                index: i,
                inc: row.included[i],
                options: options,
                emergency: emergency,
                onChanged: onChanged,
                onTyped: onTyped,
                onRemove: () {
                  row.included.removeAt(i);
                  onChanged();
                },
              ),
            OutlinedButton.icon(
              onPressed: () {
                row.included.add(IncludedForm());
                onChanged();
              },
              icon: const Icon(Icons.add, size: 18),
              label: const Text('Add included service'),
            ),
          ],
        ],
      ),
    );
  }
}

class _IncludedItem extends StatelessWidget {
  const _IncludedItem({
    super.key,
    required this.index,
    required this.inc,
    required this.options,
    required this.emergency,
    required this.onChanged,
    required this.onTyped,
    required this.onRemove,
  });

  final int index;
  final IncludedForm inc;
  final List<String> options;
  final Set<String> emergency;
  final VoidCallback onChanged;
  final VoidCallback onTyped;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.sm),
      padding: const EdgeInsets.all(10),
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
                  'Included service ${index + 1}',
                  style: AdminTypography.label,
                ),
              ),
              TextButton.icon(
                onPressed: onRemove,
                style: TextButton.styleFrom(foregroundColor: AppColors.danger),
                icon: const Icon(Icons.delete_outline, size: 18),
                label: const Text('Remove'),
              ),
            ],
          ),
          _Text(
            label: 'Quantity',
            value: inc.quota,
            number: true,
            onChanged: (v) {
              inc.quota = v;
              onTyped();
            },
          ),
          AdminDropdown<String>(
            label: 'How often',
            value: inc.per,
            items: planPeriods.keys.toList(),
            itemLabel: (k) => planPeriods[k]!,
            onChanged: (v) {
              inc.per = v ?? 'period';
              onChanged();
            },
          ),
          const _Hint(
            '"Every week" and "Every month" start again on the day of the week or month the '
            'customer bought the package; what is not used by then is lost.',
          ),
          _Text(
            label: 'Counter name (optional)',
            value: inc.bucket,
            hint: 'e.g. wash',
            plain: true,
            help:
                "Leave empty unless a member's usage history already relies on it.",
            onChanged: (v) {
              inc.bucket = v;
              onTyped();
            },
          ),
          Text(
            'Any of these services uses up the quantity',
            style: AdminTypography.label,
          ),
          const SizedBox(height: 6),
          _ServicePicker(
            options: options,
            selected: inc.serviceTypes,
            emergency: emergency,
            onChanged: (list) {
              inc.serviceTypes = list;
              onChanged();
            },
          ),
        ],
      ),
    );
  }
}
