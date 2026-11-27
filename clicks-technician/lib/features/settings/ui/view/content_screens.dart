import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/helper/html_plain.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

enum ContentPageType { faqs, privacy, terms }

/// Read-only content from GET /api/content/* (public).
class ContentPageScreen extends StatefulWidget {
  const ContentPageScreen({super.key, required this.type});

  final ContentPageType type;

  @override
  State<ContentPageScreen> createState() => _ContentPageScreenState();
}

class _ContentPageScreenState extends State<ContentPageScreen> {
  bool _loading = true;
  String? _error;
  String _body = '';
  List<Map<String, String>> _faqs = [];

  String get _title {
    switch (widget.type) {
      case ContentPageType.faqs:
        return t("FAQ's");
      case ContentPageType.privacy:
        return t('Privacy Policy');
      case ContentPageType.terms:
        return t('Terms & Conditions');
    }
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      switch (widget.type) {
        case ContentPageType.faqs:
          final res = await DioHelper.getData(
            url: EndPoints.faqs,
            auth: false,
          );
          if (res.statusCode == 200) {
            final list = res.data['faqs'];
            _faqs = [];
            if (list is List) {
              for (final e in list) {
                if (e is! Map) continue;
                _faqs.add({
                  'q': (e['question'] ?? '').toString(),
                  'a': htmlToPlainText((e['answer'] ?? '').toString()),
                });
              }
            }
            if (_faqs.isEmpty) {
              _error = t('No FAQs available yet');
            }
          } else {
            _error = DioHelper.errorMessage(res) ?? t('Failed to load FAQs');
          }
          break;
        case ContentPageType.privacy:
          final res = await DioHelper.getData(
            url: EndPoints.privacyPolicy,
            auth: false,
          );
          if (res.statusCode == 200) {
            final policy = res.data['policy'];
            final content =
                policy is Map ? (policy['content'] ?? '').toString() : '';
            _body = htmlToPlainText(content);
            if (_body.isEmpty) _error = t('No privacy policy found');
          } else {
            _error = DioHelper.errorMessage(res) ??
                t('Failed to load privacy policy');
          }
          break;
        case ContentPageType.terms:
          final res = await DioHelper.getData(
            url: EndPoints.termsConditions,
            auth: false,
          );
          if (res.statusCode == 200) {
            final terms = res.data['terms'];
            final content =
                terms is Map ? (terms['content'] ?? '').toString() : '';
            _body = htmlToPlainText(content);
            if (_body.isEmpty) _error = t('No terms found');
          } else {
            _error = DioHelper.errorMessage(res) ?? t('Failed to load terms');
          }
          break;
      }
    } catch (_) {
      _error = t('Failed to load content');
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: SanadColors.ground,
      appBar: SanadAppBar(title: _title),
      body: _loading
          ? const Center(
              child: CircularProgressIndicator(color: SanadColors.red),
            )
          : _error != null
              ? Center(
                  child: Padding(
                    padding: EdgeInsets.all(24.w),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!,
                            textAlign: TextAlign.center,
                            style: _text(14, SanadColors.muted)),
                        SizedBox(height: 12.h),
                        TextButton(
                          onPressed: _load,
                          child: Text(t('Retry')),
                        ),
                      ],
                    ),
                  ),
                )
              : widget.type == ContentPageType.faqs
                  ? ListView.separated(
                      padding: EdgeInsets.all(16.w),
                      itemCount: _faqs.length,
                      separatorBuilder: (_, __) => Divider(height: 24.h),
                      itemBuilder: (context, i) {
                        final f = _faqs[i];
                        return Directionality(
                          textDirection:
                              _directionOf('${f['q'] ?? ''} ${f['a'] ?? ''}'),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                f['q'] ?? '',
                                style: _text(14, SanadColors.ink,
                                    weight: FontWeight.w700),
                              ),
                              SizedBox(height: 6.h),
                              Text(
                                f['a'] ?? '',
                                style: _text(14, SanadColors.muted),
                              ),
                            ],
                          ),
                        );
                      },
                    )
                  : SingleChildScrollView(
                      padding: EdgeInsets.all(16.w),
                      child: Directionality(
                        textDirection: _directionOf(_body),
                        child: SelectableText(
                          _body,
                          style: _text(14, SanadColors.ink, height: 1.45),
                        ),
                      ),
                    ),
    );
  }
}

/// What the office wrote (FAQs, the policy, the terms) is laid out in the
/// direction of its own language, not the app's: an English policy reads
/// left to right in the Arabic app, and an Arabic one right to left in the
/// English app.
TextDirection _directionOf(String content) =>
    contentIsArabic(content) ? TextDirection.rtl : TextDirection.ltr;

TextStyle _text(
  double size,
  Color color, {
  FontWeight weight = FontWeight.w400,
  double? height,
}) =>
    TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
      height: height,
    );
