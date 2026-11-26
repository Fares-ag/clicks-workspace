import 'package:clicks_user/core/config/market.dart';
import 'package:clicks_user/core/config/public_config.dart';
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

  /// A package bought now renews by itself (the card is charged again each
  /// period until the customer cancels). The screens say so before payment.
  final bool autoRenew;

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
    this.autoRenew = false,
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
    bool? autoRenew,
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
      autoRenew: autoRenew ?? this.autoRenew,
    );
  }
}

class MembershipCubit extends Cubit<MembershipState> {
  MembershipCubit() : super(const MembershipState());

  // Raised by every load and reset. A load that was already on its way when
  // the account changed must not put the previous customer's packages back.
  int _generation = 0;

  /// Forget the signed-in customer's packages. Called when an account signs
  /// out or another signs in on this phone, so the next customer never sees
  /// "My packages" or an "included" label that belongs to someone else.
  void reset() {
    _generation++;
    emit(const MembershipState());
  }

  Future<void> load() async {
    final generation = ++_generation;
    emit(state.copyWith(loading: true, error: null));
    try {
      final flags = await MembershipApi.launchFlags();
      if (generation != _generation) return;
      // The debug-build shortcut is for Qatar; another country's answer
      // (it may sell no packages) is always taken as given.
      final enabled = flags.customerMembership ||
          (kDebugMode && PublicConfig.market.code == Market.qatar.code);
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
      if (generation != _generation) return;
      final preview = plans.isEmpty;
      // The sample packages are Qatar's. Another country with nothing on
      // sale and nothing bought has no packages to show at all.
      final qatar = PublicConfig.market.code == Market.qatar.code;
      if (preview && !qatar && mine.isEmpty) {
        emit(const MembershipState(enabled: false));
        return;
      }
      if (preview) {
        plans = qatar ? defaultMembershipPlans : const [];
      }
      emit(MembershipState(
        enabled: true,
        interval: state.interval,
        plans: plans,
        categories: preview ? const [] : categories,
        mine: mine,
        previewCatalog: preview,
        skipcashEnabled: flags.membershipCard,
        // The sample packages cannot be bought, so nothing renews.
        autoRenew:
            !preview && flags.membershipCard && flags.membershipAutoRenew,
      ));
    } catch (err) {
      if (generation != _generation) return;
      if (PublicConfig.market.code != Market.qatar.code) {
        emit(const MembershipState(enabled: false));
        return;
      }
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
