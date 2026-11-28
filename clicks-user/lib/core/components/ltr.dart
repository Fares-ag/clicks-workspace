import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import '../helper/app_language.dart';

/// Keeps its child left-to-right when the app is in Arabic.
///
/// For the few things that are written left to right in every language and
/// that a mirrored layout would scramble: a phone number being typed, the
/// boxes of a verification code. Text that merely *contains* such a value
/// (a sentence with a phone number in it) should use `ltrText()` instead,
/// which isolates the value without touching the layout around it.
class Ltr extends StatelessWidget {
  const Ltr({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Directionality(textDirection: ui.TextDirection.ltr, child: child);
  }
}

/// Lays its child out in the direction of the language [content] is written
/// in, whatever language the app is in. See [contentIsArabic].
class ContentDirection extends StatelessWidget {
  const ContentDirection({super.key, required this.content, required this.child});

  final String content;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection:
          contentIsArabic(content) ? ui.TextDirection.rtl : ui.TextDirection.ltr,
      child: child,
    );
  }
}
