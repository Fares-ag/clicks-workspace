import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter_bloc/flutter_bloc.dart';

import 'membership_api.dart';
import 'membership_models.dart';

class MembershipState {
  final bool loading;
  final bool enabled;
  final String interval;
  final List<MembershipPlan> plans;

  /// The kinds of package on sale, in display order (empty: one kind only).
  final List<MembershipCategory> categories;
  final List<CustomerMembership> mine;
  final String? error;
  /// True when showing local catalog because API returned no plans.
  final bool previewCatalog;
  final bool skipcashEnabled;

  const MembershipState({
    this.loading = false,
    this.enabled = false,
    this.interval = 'month',
    this.plans = const [],
    this.categories = const [],
    this.mine = const [],
    this.error,
    this.previewCatalog = false,
    this.skipcashEnabled = false,
  });

  CustomerMembership? get active {
    for (final sub in mine) {
      if (sub.isActive) return sub;
    }
    return null;
  }

  /// Every live package: a customer can hold several (one per kind per car).
  List<CustomerMembership> get activeList =>
      mine.where((sub) => sub.isActive).toList();

  MembershipCover coverFor(String serviceType) =>
      coverForService(serviceType: serviceType, subscriptions: mine);

  MembershipState copyWith({
    bool? loading,
    bool? enabled,
    String? interval,
    List<MembershipPlan>? plans,
    List<MembershipCategory>? categories,
    List<CustomerMembership>? mine,
    String? error,
    bool? previewCatalog,
    bool? skipcashEnabled,
  }) {
    return MembershipState(
      loading: loading ?? this.loading,
      enabled: enabled ?? this.enabled,
      interval: interval ?? this.interval,
      plans: plans ?? this.plans,
      categories: categories ?? this.categories,
      mine: mine ?? this.mine,
      error: error,
      previewCatalog: previewCatalog ?? this.previewCatalog,
      skipcashEnabled: skipcashEnabled ?? this.skipcashEnabled,
    );
  }
}

class MembershipCubit extends Cubit<MembershipState> {
  MembershipCubit() : super(const MembershipState());

  Future<void> load() async {
    emit(state.copyWith(loading: true, error: null));
    try {
      final flags = await MembershipApi.launchFlags();
      final enabled = flags.customerMembership || kDebugMode;
      if (!enabled) {
        emit(const MembershipState(enabled: false));
        return;
      }
      final token = CacheHelper.getAuthToken();
      var plans = <MembershipPlan>[];
      var categories = <MembershipCategory>[];
      var mine = <CustomerMembership>[];
      if (token != null && token.isNotEmpty) {
        try {
          final catalog = await MembershipApi.catalog();
          plans = catalog.plans;
          categories = catalog.categories;
        } catch (_) {}
        try {
          mine = await MembershipApi.mine();
        } catch (_) {}
      }
      final preview = plans.isEmpty;
      if (preview) {
        plans = defaultMembershipPlans;
      }
      emit(MembershipState(
        enabled: true,
        interval: state.interval,
        plans: plans,
        categories: preview ? const [] : categories,
        mine: mine,
        previewCatalog: preview,
        skipcashEnabled: flags.membershipCard,
      ));
    } catch (err) {
      emit(MembershipState(
        enabled: true,
        interval: state.interval,
        plans: defaultMembershipPlans,
        previewCatalog: true,
        error: err.toString(),
      ));
    }
  }

  void setInterval(String interval) {
    if (interval != 'month' && interval != 'year') return;
    emit(state.copyWith(interval: interval));
  }
}
