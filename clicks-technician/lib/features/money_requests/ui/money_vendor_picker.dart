import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

import '../data/money_request.dart';
import '../logic/money_requests_cubit.dart';
import 'money_request_parts.dart';

/// The form's vendor box: the picked vendor, or "Choose the vendor". A tap
/// opens the list (owner, 9 Dec 2026: "choose the vendor from a mandatory
/// drop-down list", searched by name in Arabic and English).
class MoneyVendorBox extends StatelessWidget {
  const MoneyVendorBox({
    super.key,
    required this.vendor,
    required this.error,
    required this.onTap,
  });

  final MoneyVendor? vendor;
  final String? error;

  /// Null while the request is being sent.
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final picked = vendor;
    final radius = BorderRadius.circular(SanadRadius.field.r);
    final other = picked?.otherName ?? '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(
          button: true,
          label: picked == null ? t('Choose the vendor') : picked.label,
          child: Material(
            color: SanadColors.ground,
            borderRadius: radius,
            child: InkWell(
              key: const ValueKey('money-vendor'),
              borderRadius: radius,
              onTap: onTap,
              child: Container(
                constraints: BoxConstraints(minHeight: 48.h),
                padding: EdgeInsets.symmetric(horizontal: 14.w, vertical: 10.h),
                decoration: BoxDecoration(
                  borderRadius: radius,
                  border: Border.all(
                    color:
                        error != null
                            ? SanadColors.danger
                            : SanadColors.fieldLine,
                  ),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child:
                          picked == null
                              ? Text(
                                t('Choose the vendor'),
                                style: moneyText(14, SanadColors.faint),
                              )
                              : Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    picked.label,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: moneyText(15, SanadColors.ink),
                                  ),
                                  if (other.isNotEmpty)
                                    Text(
                                      other,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: moneyText(12, SanadColors.muted),
                                    ),
                                ],
                              ),
                    ),
                    SizedBox(width: 8.w),
                    Icon(
                      Icons.keyboard_arrow_down_rounded,
                      color: SanadColors.muted,
                      size: 22.r,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        if (error != null)
          Padding(
            padding: EdgeInsetsDirectional.only(start: 14.w, top: 6.h),
            child: Text(error!, style: moneyText(12, SanadColors.danger)),
          ),
      ],
    );
  }
}

/// Opens the vendor list over the form; the vendor tapped, or null when the
/// sheet was closed without one.
Future<MoneyVendor?> showMoneyVendorPicker(BuildContext context) {
  final cubit = context.read<MoneyFormCubit>();
  return showModalBottomSheet<MoneyVendor>(
    context: context,
    isScrollControlled: true,
    backgroundColor: SanadColors.ground,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(
        top: Radius.circular(SanadRadius.sheet.r),
      ),
    ),
    builder:
        (_) => BlocProvider.value(value: cubit, child: const _VendorSheet()),
  );
}

class _VendorSheet extends StatefulWidget {
  const _VendorSheet();

  @override
  State<_VendorSheet> createState() => _VendorSheetState();
}

class _VendorSheetState extends State<_VendorSheet> {
  final _search = TextEditingController();
  String _query = '';

  @override
  void initState() {
    super.initState();
    // A list that failed while the form was opening is read again here.
    final cubit = context.read<MoneyFormCubit>();
    if (cubit.state.vendors == null && !cubit.state.vendorsLoading) {
      cubit.loadVendors();
    }
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<MoneyFormCubit>().state;
    final cubit = context.read<MoneyFormCubit>();
    final all = state.vendors;
    final shown =
        all == null
            ? const <MoneyVendor>[]
            : all.where((v) => v.matches(_query)).toList();
    final keyboard = MediaQuery.viewInsetsOf(context).bottom;

    return Padding(
      // The list stays above the keyboard while searching.
      padding: EdgeInsets.only(bottom: keyboard),
      child: SafeArea(
        child: SizedBox(
          height: MediaQuery.sizeOf(context).height * 0.72,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SanadSheetHandle(),
              Padding(
                padding: EdgeInsets.fromLTRB(16.w, 0, 16.w, 10.h),
                child: Text(
                  t('Choose the vendor'),
                  style: moneyText(
                    16,
                    SanadColors.ink,
                    weight: FontWeight.w700,
                  ),
                ),
              ),
              Padding(
                padding: EdgeInsets.symmetric(horizontal: 16.w),
                child: TextField(
                  key: const ValueKey('money-vendor-search'),
                  controller: _search,
                  textInputAction: TextInputAction.search,
                  autocorrect: false,
                  style: moneyText(15, SanadColors.ink),
                  onChanged: (typed) => setState(() => _query = typed),
                  decoration: moneyFieldDecoration(
                    hint: t('Search by name, in English or Arabic'),
                  ).copyWith(
                    prefixIcon: Icon(
                      Icons.search,
                      color: SanadColors.muted,
                      size: 20.r,
                    ),
                    prefixIconConstraints: BoxConstraints(
                      minWidth: 40.w,
                      minHeight: 0,
                    ),
                    suffixIcon:
                        _query.isEmpty
                            ? null
                            : IconButton(
                              tooltip: t('Clear'),
                              icon: Icon(
                                Icons.close,
                                color: SanadColors.muted,
                                size: 18.r,
                              ),
                              onPressed: () {
                                _search.clear();
                                setState(() => _query = '');
                              },
                            ),
                  ),
                ),
              ),
              SizedBox(height: 6.h),
              Expanded(child: _body(state, cubit, all, shown)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _body(
    MoneyFormState state,
    MoneyFormCubit cubit,
    List<MoneyVendor>? all,
    List<MoneyVendor> shown,
  ) {
    if (all == null) {
      if (state.vendorsError != null) {
        return _Message(
          text: state.vendorsError!,
          action: t('Retry'),
          onAction: cubit.loadVendors,
        );
      }
      return const Center(
        child: CircularProgressIndicator(color: SanadColors.red),
      );
    }
    if (all.isEmpty) {
      return _Message(
        text: t(
          'There are no vendors yet. Ask finance to add the vendor, then try again.',
        ),
        action: t('Retry'),
        onAction: state.vendorsLoading ? null : cubit.loadVendors,
      );
    }
    if (shown.isEmpty) {
      return _Message(
        text: t(
          'No vendor has this name. Check the spelling, or ask finance to add the vendor.',
        ),
      );
    }
    return ListView.separated(
      padding: EdgeInsets.only(bottom: 12.h),
      itemCount: shown.length,
      separatorBuilder:
          (_, __) => Divider(
            height: 1,
            thickness: 1,
            indent: 16.w,
            endIndent: 16.w,
            color: SanadColors.line,
          ),
      itemBuilder: (context, index) {
        final vendor = shown[index];
        final picked = state.vendor?.id == vendor.id;
        final other = vendor.otherName;
        return InkWell(
          onTap: () => Navigator.of(context).pop(vendor),
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 16.w, vertical: 12.h),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        vendor.label,
                        style: moneyText(
                          15,
                          SanadColors.ink,
                          weight: picked ? FontWeight.w700 : FontWeight.w500,
                        ),
                      ),
                      if (other.isNotEmpty) ...[
                        SizedBox(height: 2.h),
                        Text(other, style: moneyText(13, SanadColors.muted)),
                      ],
                    ],
                  ),
                ),
                if (picked) ...[
                  SizedBox(width: 8.w),
                  Icon(Icons.check_rounded, color: SanadColors.red, size: 22.r),
                ],
              ],
            ),
          ),
        );
      },
    );
  }
}

/// The list's one-sentence states: nothing loaded, nothing there, no match.
class _Message extends StatelessWidget {
  const _Message({required this.text, this.action, this.onAction});

  final String text;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: EdgeInsets.symmetric(horizontal: 28.w),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              text,
              textAlign: TextAlign.center,
              style: moneyText(14, SanadColors.muted, height: 1.4),
            ),
            if (action != null) ...[
              SizedBox(height: 12.h),
              TextButton(
                onPressed: onAction,
                style: TextButton.styleFrom(foregroundColor: SanadColors.red),
                child: Text(
                  action!,
                  style: moneyText(
                    14,
                    SanadColors.red,
                    weight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
