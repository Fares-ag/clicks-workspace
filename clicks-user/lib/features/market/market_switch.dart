import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:geolocator/geolocator.dart';

import '../../core/config/market.dart';
import '../../core/config/public_config.dart';
import '../../core/helper/app_context.dart';
import '../../core/helper/app_language.dart';
import '../../core/helper/app_snack_bars.dart';
import '../../core/l10n/l10n.dart';
import '../../core/theme/colors_manager.dart';
import '../membership/membership_cubit.dart';
import '../services/booking_locator.dart';

/// Which country the app is in, and how it changes.
///
/// One app, one account, every country. The customer never picks a country
/// from a list (owner's rule, 26 Nov 2026): the app works out where the
/// phone is and, when that is another open country, asks them to accept
/// the change. They answer yes or "not now", nothing else.
///
///  - at start and on arriving at Home, if the phone is already allowed to
///    say where it is ([checkMarketAtStart]);
///  - when a booking finds the phone's place ([confirmMarketAtPin]);
///  - when the customer taps Country in Settings, which looks again
///    ([checkMarketFromSettings]);
///  - an SOS asks nothing and simply follows its pin ([followPinQuietly]).
///
/// Until the phone's place is known the app stays in the country it was
/// last in (Qatar on a new phone). None of this shows while only one
/// country is open, which is how the app has always been. Language is a
/// separate choice and never moves the country. Switching never touches a
/// job that is already under way.

/// Countries the customer said "not now" to in this run, so one pin does not
/// ask twice.
final Set<String> _declinedThisRun = <String>{};

/// True while the question is on the screen, so two checks that finish
/// together (start and Home) do not ask twice.
bool _asking = false;

String _countryName(Market market) => market.name(arabic: appIsArabic);

/// Moves the app to [market] and says so. False when the server could not
/// be reached; the app then stays where it was.
Future<bool> switchToMarket(Market market, {bool announce = true}) async {
  final before = PublicConfig.market;
  final ok = await PublicConfig.switchMarket(market.code);
  if (!ok) {
    PublicConfig.rememberMarket(before.code);
    if (announce) AppSnackBars.errorSnackBar('market.switch_failed'.tr());
    return false;
  }
  if (announce) {
    AppSnackBars.successSnackBar(
      'market.switched'.tr(
        namedArgs: {'country': _countryName(PublicConfig.market)},
      ),
    );
  }
  if (PublicConfig.market != before) _reloadForMarket();
  return true;
}

/// Packages are sold per country: what was loaded for the last one (the
/// packages on sale, whether there are any at all) is asked for again.
void _reloadForMarket() {
  final context = AppContext.navigatorKey.currentContext;
  if (context == null || !context.mounted) return;
  try {
    context.read<MembershipCubit>().load();
  } catch (_) {
    // No packages state above this screen (tests): nothing to reload.
  }
}

Future<bool> _ask(
  BuildContext context, {
  required String title,
  required String body,
  required String yes,
  required String no,
}) async {
  final answer = await showDialog<bool>(
    context: context,
    builder: (dialogContext) => AlertDialog(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      title: Text(
        title,
        style: const TextStyle(
          fontSize: 20,
          fontWeight: FontWeight.w700,
          color: Colors.black87,
        ),
      ),
      content: Text(
        body,
        style: const TextStyle(fontSize: 15, height: 1.45, color: Colors.black87),
      ),
      actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      actions: [
        TextButton(
          style: TextButton.styleFrom(
            foregroundColor: ColorsManager.mainColor,
            minimumSize: const Size(64, 48),
          ),
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: Text(no),
        ),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: ColorsManager.mainColor,
            foregroundColor: Colors.white,
            minimumSize: const Size(96, 48),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          ),
          onPressed: () => Navigator.of(dialogContext).pop(true),
          child: Text(yes),
        ),
      ],
    ),
  );
  return answer == true;
}

/// "Switch to Egypt?": the phone is in another open country.
Future<bool> askToSwitchMarket(BuildContext context, Market there) => _ask(
      context,
      title: 'market.switch_title'.tr(
        namedArgs: {'country': _countryName(there)},
      ),
      body: 'market.switch_body'.tr(namedArgs: {'country': _countryName(there)}),
      yes: 'market.switch'.tr(),
      no: 'market.not_now'.tr(),
    );

/// Called with where the phone is. When that is in another open country,
/// asks once whether to switch.
///
/// [askAgain]: ask even after a "not now" in this run (the customer asked
/// for it from Settings). [canAsk]: checked just before the question goes
/// up, so it is not laid over a screen that has since taken over.
///
/// Returns the market the app is in afterwards. A job already under way is
/// not touched whatever the answer.
Future<Market> confirmMarketAtPin(
  BuildContext context,
  double lat,
  double lng, {
  bool askAgain = false,
  bool Function()? canAsk,
}) async {
  if (!PublicConfig.hasSeveralMarkets) return PublicConfig.market;
  final there = await PublicConfig.marketAt(lat, lng);
  if (there == null || there == PublicConfig.market) return PublicConfig.market;
  if (!askAgain && _declinedThisRun.contains(there.code)) {
    return PublicConfig.market;
  }
  if (!context.mounted) return PublicConfig.market;
  if (canAsk != null && !canAsk()) return PublicConfig.market;
  if (_asking) return PublicConfig.market;
  _asking = true;
  final bool yes;
  try {
    yes = await askToSwitchMarket(context, there);
  } finally {
    _asking = false;
  }
  if (!yes) {
    _declinedThisRun.add(there.code);
    return PublicConfig.market;
  }
  _declinedThisRun.remove(there.code);
  await switchToMarket(there);
  return PublicConfig.market;
}

/// For an SOS: no question. The request has already gone to the country
/// its pin is in, so the app simply follows, without holding anything up.
Future<void> followPinQuietly(double lat, double lng) async {
  if (!PublicConfig.hasSeveralMarkets) return;
  final there = await PublicConfig.marketAt(lat, lng);
  if (there == null || there == PublicConfig.market) return;
  await switchToMarket(there, announce: false);
}

/// Where the phone last knew it was, but only if the customer has already
/// allowed location: the first screen never raises the permission question.
Future<Position?> _knownPlaceWithoutAsking() async {
  try {
    final permission = await Geolocator.checkPermission();
    if (permission != LocationPermission.always &&
        permission != LocationPermission.whileInUse) {
      return null;
    }
    return await Geolocator.getLastKnownPosition()
        .timeout(const Duration(seconds: 2));
  } catch (_) {
    return null;
  }
}

/// At start and on arriving at Home: if the phone is standing in another
/// open country, ask once whether to switch. Uses only a place the phone
/// already knows and is already allowed to give, so this never raises the
/// location question, and never offers a list: with no place known the app
/// stays in the country it is in. Does nothing while one country is open.
Future<void> checkMarketAtStart(
  BuildContext context, {
  Future<Position?> Function() knownPlace = _knownPlaceWithoutAsking,
  bool Function()? canAsk,
}) async {
  if (!PublicConfig.hasSeveralMarkets) return;
  final place = await knownPlace();
  if (place == null || !context.mounted) return;
  await confirmMarketAtPin(
    context,
    place.latitude,
    place.longitude,
    canAsk: canAsk,
  );
}

/// Country in Settings: there is nothing to choose, so a tap looks at where
/// the phone is now. In another open country it asks to switch (also after
/// an earlier "not now"); otherwise it says which country the app is in
/// and that it follows the customer's location.
Future<void> checkMarketFromSettings(
  BuildContext context, {
  Future<Position?> Function() findPlace = findPhonePosition,
}) async {
  if (!PublicConfig.hasSeveralMarkets || _looking) return;
  _looking = true;
  try {
    final place = await findPlace();
    if (!context.mounted) return;
    if (place == null) {
      AppSnackBars.errorSnackBar('market.location_unknown'.tr());
      return;
    }
    final before = PublicConfig.market;
    final after = await confirmMarketAtPin(
      context,
      place.latitude,
      place.longitude,
      askAgain: true,
    );
    // Switched: [switchToMarket] has already said so.
    if (after != before) return;
    AppSnackBars.successSnackBar(
      'market.follows_location'.tr(
        namedArgs: {'country': _countryName(PublicConfig.market)},
      ),
    );
  } finally {
    _looking = false;
  }
}

/// True while Settings is finding the phone, so a second tap does nothing.
bool _looking = false;

/// Forget what was declined (tests).
void resetMarketPromptsForTests() {
  _declinedThisRun.clear();
  _asking = false;
  _looking = false;
}
