import 'package:flutter/material.dart';

import '../core/theme.dart';

/// The app's mark: "HQ" on the Sanad red tile.
class HqMark extends StatelessWidget {
  const HqMark({super.key, this.size = 64});
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: BoxDecoration(gradient: Hq.heroGradient, borderRadius: BorderRadius.circular(size * 0.29), boxShadow: Hq.heroShadow),
    child: Text(
      'HQ',
      style: TextStyle(color: Colors.white, fontSize: size * 0.34, fontWeight: FontWeight.w900, letterSpacing: 0.5),
    ),
  );
}
