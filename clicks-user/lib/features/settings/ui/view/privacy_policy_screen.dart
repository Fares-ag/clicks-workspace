import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:easy_localization/easy_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:flutter_widget_from_html_core/flutter_widget_from_html_core.dart';

import '../../../../core/components/clicks_app_header.dart';
import '../../../../core/components/ltr.dart';
import '../../../../core/helper/content_models.dart';
import '../../../../core/helper/content_repository.dart';
import '../../../../core/theme/colors_manager.dart';

/// Written by scripts/sync-privacy-policy.js from the published policy page.
const String bundledPrivacyPolicyAsset = 'assets/legal/privacy_policy.html';

class PrivacyPolicyScreen extends StatefulWidget {
  const PrivacyPolicyScreen({super.key});

  @override
  State<PrivacyPolicyScreen> createState() => _PrivacyPolicyScreenState();
}

class _PrivacyPolicyScreenState extends State<PrivacyPolicyScreen> {
  final ContentRepository _repository = ContentRepository();
  PrivacyPolicyModel? _policy;

  /// The copy shipped inside the app, shown when the server cannot be
  /// reached, so the policy is always readable (a store requirement).
  String? _bundled;
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _loadPrivacyPolicy();
    });
  }

  Future<void> _loadPrivacyPolicy() async {
    try {
      setState(() {
        _isLoading = true;
        _error = null;
      });

      final ar = context.locale.languageCode.toLowerCase().startsWith('ar');
      if (ar) {
        final html = await rootBundle.loadString(
          'assets/legal/privacy-policy.ar.html',
        );
        if (!mounted) return;
        setState(() {
          _policy = PrivacyPolicyModel(
            id: 'bundled-ar',
            content: html,
            version: '2.3',
            isActive: true,
          );
          _isLoading = false;
        });
        return;
      }

      final response = await _repository.getPrivacyPolicy();
      if (!mounted) return;
      setState(() {
        _policy = response.policy;
        _isLoading = false;
      });
    } catch (e) {
      String? bundled;
      try {
        bundled = await rootBundle.loadString(bundledPrivacyPolicyAsset);
      } catch (_) {}
      if (!mounted) return;
      setState(() {
        _bundled = (bundled != null && bundled.trim().isNotEmpty) ? bundled : null;
        _error = _bundled == null ? messageForThrown(e) : null;
        _isLoading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: ColorsManager.canvas,
      appBar: ClicksAppHeader(
        title: 'settings.privacy_policy'.tr(),
        automaticallyImplyLeading: true,
      ),
      body: SafeArea(
        child: _buildBody(),
      ),
    );
  }

  Widget _buildBody() {
    if (_isLoading) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null) {
      return Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(Icons.error_outline, size: 48, color: Colors.red),
            SizedBox(height: 16),
            Padding(
              padding: EdgeInsets.symmetric(horizontal: 24),
              child: Text(_error!, textAlign: TextAlign.center),
            ),
            SizedBox(height: 16),
            ElevatedButton(
              onPressed: _loadPrivacyPolicy,
              child: Text('common.retry'.tr()),
            ),
          ],
        ),
      );
    }

    final live = _policy != null && _policy!.content.isNotEmpty;
    if (!live && _bundled != null) {
      return SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFF3F4F6),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Row(
                children: [
                  Expanded(child: Text('settings.policy_saved_copy'.tr())),
                  TextButton(
                    onPressed: _loadPrivacyPolicy,
                    child: Text('common.retry'.tr()),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            ContentDirection(
              content: _bundled!,
              child: HtmlWidget(
                _bundled!,
                textStyle: TextStyle(
                  fontSize: 14,
                  color: Colors.black.withValues(alpha: 0.9),
                  height: 1.5,
                ),
              ),
            ),
          ],
        ),
      );
    }

    if (!live) {
      return Center(
        child: Text('settings.no_content'.tr()),
      );
    }

    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
      child: ContentDirection(
        content: _policy!.content,
        child: HtmlWidget(
          _policy!.content,
          textStyle: TextStyle(
            fontSize: 14,
            color: Colors.black.withValues(alpha: 0.9),
            height: 1.5,
          ),
        ),
      ),
    );
  }
}
