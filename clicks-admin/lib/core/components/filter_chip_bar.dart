import 'package:flutter/material.dart';

import '../theme/admin_breakpoints.dart';
import '../theme/admin_typography.dart';
import '../theme/app_colors.dart';
import '../theme/app_spacing.dart';

class FilterChipBar extends StatelessWidget {
  const FilterChipBar({
    super.key,
    required this.options,
    required this.selected,
    required this.onSelected,
  });

  final List<FilterChipOption> options;
  final String selected;
  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context) {
    final chips =
        options.map((opt) {
          final active = selected == opt.value;
          return Semantics(
            button: true,
            selected: active,
            child: Material(
              color: active ? AppColors.primary : AppColors.surface,
              borderRadius: BorderRadius.circular(18),
              child: InkWell(
                onTap: () => onSelected(opt.value),
                borderRadius: BorderRadius.circular(18),
                child: Container(
                  height: 36,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  alignment: Alignment.center,
                  child: Text(
                    opt.label,
                    maxLines: 1,
                    style: AdminTypography.body.copyWith(
                      fontSize: 14,
                      height: 1.2,
                      fontWeight: FontWeight.w600,
                      color: active ? Colors.white : const Color(0xFF374151),
                    ),
                  ),
                ),
              ),
            ),
          );
        }).toList();

    if (AdminBreakpoints.isCompact(context)) {
      return SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            for (var i = 0; i < chips.length; i++) ...[
              if (i > 0) const SizedBox(width: 8),
              chips[i],
            ],
          ],
        ),
      );
    }

    return Wrap(
      spacing: AppSpacing.sm,
      runSpacing: AppSpacing.sm,
      children: chips,
    );
  }
}

class FilterChipOption {
  const FilterChipOption({required this.label, required this.value});
  final String label;
  final String value;
}
