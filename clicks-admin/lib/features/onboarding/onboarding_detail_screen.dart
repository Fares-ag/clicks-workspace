import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_detail_header.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_info_list.dart';
import '../../core/components/admin_page_content.dart';
import '../../core/components/admin_page_scaffold.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'free_inspection_card.dart';
import 'onboarding_logic.dart';
import 'onboarding_widgets.dart';

/// One onboarding customer: account, invite, follow-up, notes, free
/// inspection, cars and past jobs. Every change answers with the whole
/// record, which is shown at once (no second load).
class OnboardingDetailScreen extends StatefulWidget {
  const OnboardingDetailScreen({super.key, required this.onboardingId});
  final String onboardingId;

  @override
  State<OnboardingDetailScreen> createState() => _OnboardingDetailScreenState();
}

class _OnboardingDetailScreenState extends State<OnboardingDetailScreen>
    with WidgetsBindingObserver, PollWhileVisible {
  Map<String, dynamic>? _data;
  List<PickOption> _staff = const [];
  bool _loading = true;
  String? _error;
  String? _busy;

  // Message / invite.
  String _language = 'en';
  bool _messageEdited = false;
  bool _messageEmpty = false;
  final _message = TextEditingController();

  // Notes.
  final _noteText = TextEditingController();
  bool _allNotes = false;

  // Edit details.
  bool _editing = false;
  final _first = TextEditingController();
  final _last = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();

  // New car.
  CarDraft? _newCar;

  String get _id => widget.onboardingId;

  @override
  Duration get pollEvery => const Duration(seconds: 30);

  @override
  void onPollTick() => _refreshQuiet();

  /// True while initState runs: the remembered record is shown without setState.
  bool _initing = true;

  @override
  void initState() {
    super.initState();
    // Refreshed while the page is open, so a customer who confirms in the
    // app (or asks for another time) shows up without a reload.
    final seenStaff = DioHelper.remembered(OnboardingApi.staff);
    if (seenStaff != null) _staff = _parseStaff(seenStaff.data);
    _load();
    _initing = false;
    _loadStaff();
    startPolling();
  }

  @override
  void dispose() {
    stopPolling();
    for (final c in [_message, _noteText, _first, _last, _phone, _email]) {
      c.dispose();
    }
    super.dispose();
  }

  List<PickOption> _parseStaff(dynamic data) =>
      asMapList(asMap(data)['staff'])
          .map(
            (s) => PickOption(
              str(s['id']),
              str(s['name']),
              subtitle: str(s['role']),
            ),
          )
          .toList();

  Future<void> _loadStaff() async {
    final res = await DioHelper.getData(url: OnboardingApi.staff);
    if (!mounted || !DioHelper.isOk(res)) return;
    setState(() => _staff = _parseStaff(res.data));
  }

  Future<void> _load() async {
    final res = await DioHelper.getWithMemory(
      url: OnboardingApi.detail(_id),
      onData: (data) {
        if (!mounted || data is! Map) return;
        if (_initing) {
          _apply(data);
        } else {
          setState(() => _apply(data));
        }
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(res) && _data == null) {
        _error =
            DioHelper.errorMessage(res) ?? 'This customer could not be loaded.';
      }
    });
  }

  /// A background refresh: one request, shown in place.
  Future<void> _refreshQuiet() async {
    final res = await DioHelper.getData(url: OnboardingApi.detail(_id));
    if (!mounted || !DioHelper.isOk(res) || res.data is! Map) return;
    setState(() => _apply(res.data as Map));
  }

  /// Shows a record from the server (a load or the answer to a change).
  void _apply(Map data) {
    _data = Map<String, dynamic>.from(data);
    _error = null;
    _loading = false;
    if (!_messageEdited) {
      _message.text = _suggestedMessage();
      _messageEmpty = false;
    }
  }

  Map<String, dynamic> get _onboarding => asMap(_data?['onboarding']);
  Map<String, dynamic> get _customer => asMap(_data?['customer']);
  bool get _signedIn => _onboarding['status'] == 'signed_in';

  /// The invite before the customer signs in, a plain message after.
  String _suggestedMessage() {
    final first = str(_customer['first_name']);
    return _signedIn
        ? customerMessage(
          firstName: first,
          language: _language,
          inspection:
              _data?['inspection'] is Map ? _data!['inspection'] as Map : null,
        )
        : inviteMessage(
          firstName: first,
          phone: str(_customer['phone_number']),
          language: _language,
        );
  }

  /// Runs one change, shows the answer and says how it went.
  Future<bool> _run(
    Future<Response> Function() call, {
    required String failure,
    String? done,
  }) async {
    final res = await call();
    if (!mounted) return false;
    if (DioHelper.isOk(res)) {
      if (res.data is Map && (res.data as Map)['onboarding'] is Map) {
        setState(() => _apply(res.data as Map));
      } else {
        _load();
      }
      if (done != null && done.isNotEmpty) showToast(context, done);
      return true;
    }
    showToast(context, DioHelper.errorMessage(res) ?? failure, error: true);
    return false;
  }

  Future<bool> _busyRun(
    String key,
    Future<Response> Function() call, {
    required String failure,
    String? done,
  }) async {
    setState(() => _busy = key);
    final ok = await _run(call, failure: failure, done: done);
    if (mounted) setState(() => _busy = null);
    return ok;
  }

  Future<bool> _patch(
    Map<String, dynamic> body,
    String key,
    String failure,
    String done,
  ) => _busyRun(
    key,
    () => DioHelper.patchData(url: OnboardingApi.detail(_id), data: body),
    failure: failure,
    done: done,
  );

  // --- Invite and messages ----------------------------------------------------

  void _setLanguage(String lang) {
    setState(() {
      _language = lang;
      _messageEdited = false;
      _message.text = _suggestedMessage();
      _messageEmpty = false;
    });
  }

  String get _phoneNumber => str(_customer['phone_number']);

  Future<void> _sendInvite(String channel) async {
    final text = _message.text;
    if (channel == 'whatsapp') {
      await openWhatsApp(context, _phoneNumber, text: text);
    } else if (channel == 'sms') {
      final ok = await _openSms(text);
      if (!ok) return;
    } else if (channel == 'copy') {
      if (!await copyText(context, text)) return;
    }
    if (!mounted) return;
    await _busyRun(
      'invite:$channel',
      () => DioHelper.postData(
        url: OnboardingApi.invite(_id),
        data: {'channel': channel},
      ),
      failure: 'The invite could not be recorded.',
      done:
          channel == 'copy'
              ? 'Message copied and invite recorded.'
              : 'Invite recorded.',
    );
  }

  Future<bool> _openSms(String text) async {
    final digits = _phoneNumber.replaceAll(RegExp(r'[^\d+]'), '');
    final uri = Uri.parse('sms:$digits?body=${Uri.encodeComponent(text)}');
    var ok = false;
    try {
      ok = await launchUrl(uri);
    } catch (_) {
      ok = false;
    }
    if (!ok && mounted) {
      showToast(context, 'The messages app did not open', error: true);
    }
    return ok;
  }

  /// After sign-in: WhatsApp opens with the message, and it is noted.
  Future<void> _messageCustomer(bool whatsapp) async {
    final text = _message.text;
    if (whatsapp) {
      await openWhatsApp(context, _phoneNumber, text: text);
    } else if (!await copyText(context, text)) {
      return;
    }
    if (!mounted) return;
    await _busyRun(
      whatsapp ? 'msg:wa' : 'msg:copy',
      () => DioHelper.postData(
        url: OnboardingApi.notes(_id),
        data: {
          'kind': 'note',
          'text': messageNote(whatsapp: whatsapp, message: text),
        },
      ),
      failure: 'The message was not noted on the account.',
      done: whatsapp ? '' : 'Message copied.',
    );
  }

  // --- Follow-up --------------------------------------------------------------

  Future<void> _chooseFollowUp() async {
    final picked = await pickDateTime(
      context,
      initial:
          QatarDate.parse(_onboarding['follow_up_at']) ??
          DateTime.now()
              .add(const Duration(days: 1))
              .copyWith(hour: 10, minute: 0),
      title: 'Call back at',
    );
    if (picked == null || !mounted) return;
    await _patch(
      {'follow_up_at': QatarDate.toServer(picked)},
      'followup',
      'The follow-up date could not be saved.',
      'Follow-up date saved.',
    );
  }

  Future<void> _chooseOwner() async {
    final current = str(asMap(_onboarding['assigned_to'])['id']);
    final picked = await showPickSheet(
      context,
      title: 'Followed by',
      options: _staff,
      selected: current,
    );
    if (picked == null || picked == current || !mounted) return;
    await _patch(
      {'assigned_to': picked},
      'owner',
      'The customer could not be handed over.',
      'Handed over.',
    );
  }

  // --- Notes ------------------------------------------------------------------

  Future<void> _addNote(String kind) async {
    final text = _noteText.text.trim();
    if (text.isEmpty) return;
    final ok = await _busyRun(
      'note:$kind',
      () => DioHelper.postData(
        url: OnboardingApi.notes(_id),
        data: {'text': text, 'kind': kind},
      ),
      failure: 'The note could not be saved.',
      done: kind == 'call' ? 'Call saved.' : 'Note added.',
    );
    if (ok && mounted) {
      _noteText.clear();
      FocusManager.instance.primaryFocus?.unfocus();
    }
  }

  // --- Details ----------------------------------------------------------------

  void _startEditing() {
    _first.text = str(_customer['first_name']);
    _last.text = str(_customer['last_name']);
    _phone.text = _phoneNumber;
    _email.text = str(_customer['email']);
    setState(() => _editing = true);
  }

  Future<void> _saveDetails() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final ok = await _patch(
      {
        'first_name': _first.text.trim(),
        'last_name': _last.text.trim(),
        'phone_number': _phone.text.trim(),
        'email': _email.text.trim(),
      },
      'details',
      'The details could not be saved.',
      'Details saved.',
    );
    if (ok && mounted) {
      setState(() {
        _editing = false;
        _messageEdited = false;
        _message.text = _suggestedMessage();
        _messageEmpty = false;
      });
    }
  }

  // --- Cars -------------------------------------------------------------------

  Future<void> _addCar() async {
    final car = _newCar;
    if (car == null) return;
    final count = asMapList(_data?['vehicles']).length;
    final issue = car.problem(count + 1);
    if (issue.isNotEmpty) {
      showToast(context, '$issue.', error: true);
      return;
    }
    final ok = await _busyRun(
      'car:add',
      () => DioHelper.postData(
        url: OnboardingApi.vehicles(_id),
        data: car.toPayload(),
      ),
      failure: 'The car could not be added.',
      done: 'Car added.',
    );
    if (ok && mounted) setState(() => _newCar = null);
  }

  Future<void> _removeCar(Map<String, dynamic> v) async {
    final sure = await confirmAction(
      context,
      title: 'Remove this car?',
      message:
          '${carLabel(v)}${str(v['plate']).isNotEmpty ? ', plate ${str(v['plate'])}' : ''}',
      confirm: 'Remove',
      danger: true,
    );
    if (!sure || !mounted) return;
    await _busyRun(
      'car:${str(v['id'])}',
      () => DioHelper.deleteData(url: OnboardingApi.vehicle(_id, str(v['id']))),
      failure: 'The car could not be removed.',
      done: 'Car removed.',
    );
  }

  // --- Build ------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final data = _data;
    if (data == null) {
      if (_loading) {
        return const Center(child: CircularProgressIndicator(strokeWidth: 2));
      }
      return AdminEmptyState(
        message: _error ?? 'This customer could not be loaded.',
        iconAsset: 'assets/icons/warning.svg',
        action: PrimaryButton(
          label: 'Try again',
          onPressed: () {
            setState(() => _loading = true);
            _load();
          },
        ),
      );
    }
    final o = _onboarding;
    final c = _customer;
    final name = '${str(c['first_name'])} ${str(c['last_name'])}'.trim();
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _refreshQuiet,
      child: AdminPageContent(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 48),
        children: [
          AdminDetailHeader(
            showBack: false,
            title: name.isEmpty ? 'Customer' : name,
            subtitle: _phoneNumber,
            trailing: OnbBadge(statusMeta(str(o['status']))),
          ),
          const SizedBox(height: AppSpacing.sm),
          CardActions(
            children: [
              SmallAction(
                label: 'Call',
                icon: Icons.call,
                primary: true,
                onPressed: () => callNumber(context, _phoneNumber),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          _accountSection(o, c),
          _signedIn ? _messageSection() : _inviteSection(o),
          _followUpSection(o),
          _notesSection(o),
          FreeInspectionCard(
            id: _id,
            inspection:
                data['inspection'] is Map ? asMap(data['inspection']) : null,
            vehicles: asMapList(data['vehicles']),
            signedIn: _signedIn,
            run: _run,
          ),
          _carsSection(asMapList(data['vehicles'])),
          _historySection(asMap(data['history'])),
        ],
      ),
    );
  }

  Widget _accountSection(Map<String, dynamic> o, Map<String, dynamic> c) {
    final createdBy = str(asMap(o['created_by'])['name']);
    final phoneChanged =
        _editing &&
        _phone.text.replaceAll(RegExp(r'\D'), '') !=
            _phoneNumber.replaceAll(RegExp(r'\D'), '');
    return OnbSection(
      title: 'Account',
      trailing: _editing ? null : OnbLink('Edit details', onTap: _startEditing),
      children: [
        if (_editing) ...[
          AdminLabeledField(
            label: 'First name',
            required: true,
            child: TextField(
              controller: _first,
              keyboardType: TextInputType.name,
              textCapitalization: TextCapitalization.words,
              textInputAction: TextInputAction.next,
            ),
          ),
          AdminLabeledField(
            label: 'Last name',
            required: true,
            child: TextField(
              controller: _last,
              keyboardType: TextInputType.name,
              textCapitalization: TextCapitalization.words,
              textInputAction: TextInputAction.next,
            ),
          ),
          AdminLabeledField(
            label: 'Mobile',
            required: true,
            child: TextField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              textInputAction: TextInputAction.next,
              inputFormatters: [LengthLimitingTextInputFormatter(24)],
              decoration: const InputDecoration(hintText: '+974 5551 2345'),
              onChanged: (_) => setState(() {}),
            ),
          ),
          AdminLabeledField(
            label: 'Email (optional)',
            child: TextField(
              controller: _email,
              keyboardType: TextInputType.emailAddress,
              autocorrect: false,
              enableSuggestions: false,
              textInputAction: TextInputAction.done,
            ),
          ),
          if (phoneChanged)
            OnbHint(
              'Changing the mobile number moves this account to the new number. The old number will '
              'no longer have an account${_signedIn ? ', and the customer signs in again with the new one' : ''}.',
            ),
          CardActions(
            children: [
              SmallAction(
                label: 'Cancel',
                onPressed:
                    _busy == 'details'
                        ? null
                        : () => setState(() => _editing = false),
              ),
              SmallAction(
                label: 'Save details',
                primary: true,
                loading: _busy == 'details',
                onPressed: _saveDetails,
              ),
            ],
          ),
          const SizedBox(height: 8),
        ] else
          AdminInfoList(
            items: [
              AdminInfoItem(
                label: 'Mobile',
                value: _phoneNumber.isEmpty ? '—' : _phoneNumber,
              ),
              AdminInfoItem(
                label: 'Email',
                value:
                    str(c['email']).isEmpty ? 'Not given yet' : str(c['email']),
              ),
              AdminInfoItem(
                label: 'Customer ID',
                value: str(c['client_id']).isEmpty ? '—' : str(c['client_id']),
              ),
              AdminInfoItem(
                label: 'Added',
                value:
                    '${formatDate(o['created_at'])}${createdBy.isNotEmpty ? ' by $createdBy' : ''}',
              ),
            ],
          ),
        OnbBox(
          kind: _signedIn ? OnbBoxKind.good : OnbBoxKind.plain,
          child: Text(
            _signedIn
                ? 'The customer signed in to the app on ${formatDate(o['signed_in_at'], withTime: true)}. They can change their details and cars in the app too.'
                : 'Waiting for the customer to sign in to the app. Until then nobody is using this account.',
          ),
        ),
      ],
    );
  }

  Widget _languageSwitch() {
    return SegmentedButton<String>(
      showSelectedIcon: false,
      style: SegmentedButton.styleFrom(
        visualDensity: VisualDensity.compact,
        selectedBackgroundColor: AppColors.primaryTint,
        selectedForegroundColor: AppColors.primary,
      ),
      segments: const [
        ButtonSegment(value: 'en', label: Text('English')),
        ButtonSegment(value: 'ar', label: Text('العربية')),
      ],
      selected: {_language},
      onSelectionChanged: (s) => _setLanguage(s.first),
    );
  }

  Widget _messageBox(int lines) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: TextField(
        controller: _message,
        minLines: lines,
        maxLines: 10,
        keyboardType: TextInputType.multiline,
        textCapitalization: TextCapitalization.sentences,
        textDirection:
            _language == 'ar' ? TextDirection.rtl : TextDirection.ltr,
        onChanged: (text) {
          // Rebuild only when the buttons change (edited, or emptied).
          final empty = text.trim().isEmpty;
          if (!_messageEdited || empty != _messageEmpty) {
            setState(() {
              _messageEdited = true;
              _messageEmpty = empty;
            });
          }
        },
      ),
    );
  }

  Widget _inviteSection(Map<String, dynamic> o) {
    final count = asInt(o['invite_count']);
    return OnbSection(
      title: 'Invite to the app',
      children: [
        Align(alignment: Alignment.centerLeft, child: _languageSwitch()),
        const SizedBox(height: 8),
        const OnbHint(
          'The customer downloads the app, taps Sign in and enters this number. A code is sent to '
          'the phone by text message.',
        ),
        _messageBox(6),
        CardActions(
          children: [
            SmallAction(
              label: 'Open in WhatsApp',
              icon: Icons.chat_outlined,
              primary: true,
              loading: _busy == 'invite:whatsapp',
              onPressed: () => _sendInvite('whatsapp'),
            ),
            SmallAction(
              label: 'Send by SMS',
              icon: Icons.sms_outlined,
              loading: _busy == 'invite:sms',
              onPressed: () => _sendInvite('sms'),
            ),
            SmallAction(
              label: 'Copy message',
              icon: Icons.copy,
              loading: _busy == 'invite:copy',
              onPressed: () => _sendInvite('copy'),
            ),
            SmallAction(
              label: 'I told them by phone',
              icon: Icons.call_outlined,
              loading: _busy == 'invite:call',
              onPressed: () => _sendInvite('call'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        OnbHint(
          count > 0
              ? 'Invited $count time${count == 1 ? '' : 's'}, last on ${formatDate(o['invited_at'], withTime: true)}.'
              : 'No invite recorded yet.',
        ),
      ],
    );
  }

  Widget _messageSection() {
    final empty = _messageEmpty;
    final noting = _busy == 'msg:wa' || _busy == 'msg:copy';
    return OnbSection(
      title: 'Message on WhatsApp',
      children: [
        Align(alignment: Alignment.centerLeft, child: _languageSwitch()),
        const SizedBox(height: 8),
        const OnbHint(
          'The customer is in the app, so there is no invite to send. Write to them here; WhatsApp '
          'opens with the message ready, and it is noted on this account.',
        ),
        _messageBox(5),
        CardActions(
          children: [
            SmallAction(
              label: 'Open in WhatsApp',
              icon: Icons.chat_outlined,
              primary: true,
              loading: _busy == 'msg:wa',
              onPressed: empty || noting ? null : () => _messageCustomer(true),
            ),
            SmallAction(
              label: 'Copy message',
              icon: Icons.copy,
              loading: _busy == 'msg:copy',
              onPressed: empty || noting ? null : () => _messageCustomer(false),
            ),
            if (_messageEdited)
              SmallAction(
                label: 'Start again',
                onPressed:
                    () => setState(() {
                      _messageEdited = false;
                      _message.text = _suggestedMessage();
                      _messageEmpty = false;
                    }),
              ),
          ],
        ),
      ],
    );
  }

  Widget _followUpSection(Map<String, dynamic> o) {
    final status = str(o['status']);
    final followUp = o['follow_up_at'];
    final due = followUp != null && isDue(followUp);
    final owner = asMap(o['assigned_to']);
    return OnbSection(
      title: 'Follow-up',
      children: [
        Text('Status', style: AdminTypography.label),
        const SizedBox(height: 6),
        if (_signedIn) ...[
          Align(
            alignment: Alignment.centerLeft,
            child: OnbBadge(statusMeta('signed_in')),
          ),
          const SizedBox(height: 4),
          const OnbHint('Set by the app when the customer signed in.'),
        ] else
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final s in manualStatuses)
                  ChoiceChip(
                    label: Text(statusMeta(s).label),
                    selected: s == status,
                    // The chosen one stays tappable (a no-op) so it does
                    // not look switched off.
                    onSelected:
                        _busy == 'status'
                            ? null
                            : (_) =>
                                s == status
                                    ? null
                                    : _patch(
                                      {'status': s},
                                      'status',
                                      'The status could not be changed.',
                                      'Status saved.',
                                    ),
                  ),
              ],
            ),
          ),
        AdminLabeledField(
          label: due ? 'Call back on · due' : 'Call back on',
          child: Row(
            children: [
              Expanded(
                child: OnbTapField(
                  text: followUp == null ? '' : formatWhen(followUp),
                  placeholder: 'Not set. Tap to choose',
                  icon: Icons.event,
                  onTap: _busy == 'followup' ? null : _chooseFollowUp,
                ),
              ),
              if (followUp != null)
                OnbLink(
                  'Clear',
                  onTap:
                      _busy == 'followup'
                          ? null
                          : () => _patch(
                            {'follow_up_at': null},
                            'followup',
                            'The follow-up date could not be saved.',
                            'Follow-up date cleared.',
                          ),
                ),
            ],
          ),
        ),
        AdminLabeledField(
          label: 'Followed by',
          child: OnbTapField(
            text: str(owner['name']),
            placeholder: 'Choose a person',
            onTap: _staff.isEmpty || _busy == 'owner' ? null : _chooseOwner,
          ),
        ),
      ],
    );
  }

  Widget _notesSection(Map<String, dynamic> o) {
    final notes = asMapList(o['notes']);
    final shown = _allNotes || notes.length <= 5 ? notes : notes.sublist(0, 5);
    final hasText = _noteText.text.trim().isNotEmpty;
    final saving = _busy == 'note:note' || _busy == 'note:call';
    return OnbSection(
      title: 'Notes',
      children: [
        TextField(
          controller: _noteText,
          minLines: 2,
          maxLines: 6,
          keyboardType: TextInputType.multiline,
          textCapitalization: TextCapitalization.sentences,
          inputFormatters: [LengthLimitingTextInputFormatter(2000)],
          decoration: const InputDecoration(
            hintText: 'What was said, or what to do next',
          ),
          onChanged: (_) => setState(() {}),
        ),
        CardActions(
          children: [
            SmallAction(
              label: 'Add note',
              primary: true,
              loading: _busy == 'note:note',
              onPressed: !hasText || saving ? null : () => _addNote('note'),
            ),
            SmallAction(
              label: 'Save as a call',
              icon: Icons.call_outlined,
              loading: _busy == 'note:call',
              onPressed: !hasText || saving ? null : () => _addNote('call'),
            ),
          ],
        ),
        const SizedBox(height: 10),
        for (final n in shown) _NoteRow(note: n),
        if (shown.length < notes.length)
          OnbLink(
            'Show all ${notes.length} notes',
            onTap: () => setState(() => _allNotes = true),
          ),
      ],
    );
  }

  Widget _carsSection(List<Map<String, dynamic>> vehicles) {
    final car = _newCar;
    return OnbSection(
      title: 'Cars',
      trailing:
          car != null
              ? null
              : OnbLink(
                '+ Add a car',
                onTap: () => setState(() => _newCar = CarDraft()),
              ),
      children: [
        if (vehicles.isEmpty && car == null)
          const OnbHint('No cars on this account yet.'),
        for (final v in vehicles)
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Row(
              children: [
                const Icon(
                  Icons.directions_car_outlined,
                  size: 18,
                  color: AppColors.muted,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        carLabel(v),
                        style: AdminTypography.body.copyWith(
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      if (str(v['color']).isNotEmpty ||
                          str(v['plate']).isNotEmpty)
                        Text(
                          [
                            str(v['color']),
                            if (str(v['plate']).isNotEmpty)
                              'plate ${str(v['plate'])}',
                          ].where((s) => s.isNotEmpty).join(' · '),
                          style: AdminTypography.caption,
                        ),
                    ],
                  ),
                ),
                _busy == 'car:${str(v['id'])}'
                    ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                    : OnbLink(
                      'Remove',
                      danger: true,
                      onTap: () => _removeCar(v),
                    ),
              ],
            ),
          ),
        if (car != null) ...[
          CarFields(
            key: ValueKey(car.key),
            car: car,
            title: 'New car',
            onChanged: () => setState(() {}),
          ),
          CardActions(
            children: [
              SmallAction(
                label: 'Cancel',
                onPressed:
                    _busy == 'car:add'
                        ? null
                        : () => setState(() => _newCar = null),
              ),
              SmallAction(
                label: 'Add car',
                primary: true,
                loading: _busy == 'car:add',
                onPressed: _addCar,
              ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _historySection(Map<String, dynamic> h) {
    final count = asInt(h['count']);
    final spent = num.tryParse('${h['total_spent']}') ?? 0;
    final jobs = asMapList(h['recent']);
    return OnbSection(
      title: 'Past jobs under this number',
      children: [
        if (count == 0)
          const OnbHint('No past jobs under this number.')
        else ...[
          OnbHint(
            '$count job${count == 1 ? '' : 's'}, ${asInt(h['completed'])} completed, last on '
            '${formatDate(h['last_job_at'])}${spent > 0 ? ', ${formatMoney(spent)} spent' : ''}.',
          ),
          for (var i = 0; i < jobs.length; i++) ...[
            if (i > 0) const Divider(height: 14),
            _JobRow(job: jobs[i]),
          ],
        ],
      ],
    );
  }
}

class _NoteRow extends StatelessWidget {
  const _NoteRow({required this.note});
  final Map<String, dynamic> note;

  @override
  Widget build(BuildContext context) {
    final kind = str(note['kind']);
    final color = switch (kind) {
      'call' => AppColors.info,
      'system' => AppColors.muted,
      _ => AppColors.primary,
    };
    final by = str(note['by_name']);
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.only(left: 10),
      decoration: BoxDecoration(
        border: Border(left: BorderSide(color: color, width: 3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text.rich(
            TextSpan(
              children: [
                TextSpan(
                  text: noteKindLabel[kind] ?? 'Note',
                  style: AdminTypography.caption.copyWith(
                    color: color,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                TextSpan(
                  text:
                      '  ${formatDate(note['at'], withTime: true)}${by.isNotEmpty ? ' · $by' : ''}',
                  style: AdminTypography.caption,
                ),
              ],
            ),
          ),
          Text(str(note['text']), style: AdminTypography.body),
        ],
      ),
    );
  }
}

class _JobRow extends StatelessWidget {
  const _JobRow({required this.job});
  final Map<String, dynamic> job;

  @override
  Widget build(BuildContext context) {
    final price = num.tryParse('${job['price']}') ?? 0;
    final status = str(job['status']).replaceAll('_', ' ');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                str(job['issue']).isEmpty ? '—' : str(job['issue']),
                style: AdminTypography.body.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            Text(
              price > 0 ? formatMoney(price) : '—',
              style: AdminTypography.body,
            ),
          ],
        ),
        Text(
          [
            formatDate(job['date']),
            if (str(job['vehicle']).isNotEmpty) str(job['vehicle']),
            if (status.isNotEmpty)
              '${status[0].toUpperCase()}${status.substring(1)}',
          ].join(' · '),
          style: AdminTypography.caption,
        ),
      ],
    );
  }
}
