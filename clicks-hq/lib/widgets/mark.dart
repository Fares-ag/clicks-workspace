import 'package:flutter/material.dart';

import '../core/theme.dart';

/// The app's mark: the QTree tree on the Sanad blue tile.
class HqMark extends StatelessWidget {
  const HqMark({super.key, this.size = 64});
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: BoxDecoration(gradient: Hq.heroGradient, borderRadius: BorderRadius.circular(size * 0.29), boxShadow: Hq.heroShadow),
    child: Image.asset('assets/images/qtree-white.png', height: size * 0.66, filterQuality: FilterQuality.high),
  );
}
