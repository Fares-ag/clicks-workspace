import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import '../helper/app_language.dart';

/// Keeps its child left-to-right when the app is in Arabic.
class Ltr extends StatelessWidget {
  const Ltr({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Directionality(textDirection: ui.TextDirection.ltr, child: child);
  }
}

/// Lays its child out in the direction of the language [content] is written in.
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
