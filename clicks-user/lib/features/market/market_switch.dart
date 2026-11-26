import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:geolocator/geolocator.dart';

import '../../core/config/market.dart';
import '../../core/config/public_config.dart';
import '../../core/helper/app_context.dart';
import '../../core/helper/app_language.dart';
import '../../core/helper/app_snack_bars.dart';
import '../../core/l10n/l10n.dart';
import '../../core/routing/app_motion.dart';
import '../../core/theme/colors_manager.dart';
import '../membership/membership_cubit.dart';

/// Which country the app is in, and how it changes.
///
/// One app, one account, every country. The country follows the pin:
///
///  - the first time, the app asks. If the phone already knows where it is
///    and that place is in an open country, it offers that one; otherwise
///    it lists the open countries by name (the brand is Sanad RSA in every
///    one of them, so a country is never named by a brand of its own);
///  - afterwards, when a pin lands in another open country, the app asks
///    once whether to switch ([confirmMarketAtPin]);
///  - and the customer can switch by hand from Settings ([showMarketPicker]).
///
/// None of this shows while only one country is open, which is how the app
/// has always been. Language is a separate choice and never moves the
/// country. Switching never touches a job that is already under way.

/// Countries the customer said "not now" to in this run, so one pin does not
/// ask twice.
final Set<String> _declinedThisRun = <String>{};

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

/// The list of open countries. Returns the one chosen, or null.
Future<Market?> showMarketPicker(
  BuildContext context, {
  bool dismissible = true,
}) {
  return showModalBottomSheet<Market>(
    sheetAnimationStyle: AppMotion.sheet,
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    isDismissible: dismissible,
    enableDrag: dismissible,
    backgroundColor: Colors.white,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
    ),
    builder: (sheetContext) => PopScope(
      canPop: dismissible,
      child: _MarketPickerSheet(current: PublicConfig.market),
    ),
  );
}

class _MarketPickerSheet extends StatelessWidget {
  const _MarketPickerSheet({required this.current});

  final Market current;

  @override
  Widget build(BuildContext context) {
    final markets = PublicConfig.markets;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'market.choose_title'.tr(),
            style: const TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w700,
              color: Colors.black87,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            'market.choose_body'.tr(),
            style: const TextStyle(fontSize: 14, height: 1.4, color: Colors.black54),
          ),
          const SizedBox(height: 12),
          for (final market in markets)
            ListTile(
              key: ValueKey('market_${market.code}'),
              contentPadding: EdgeInsets.zero,
              minVerticalPadding: 12,
              title: Text(
                _countryName(market),
                style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
              ),
              trailing: market == current
                  ? const Icon(Icons.check_circle, color: ColorsManager.mainColor)
                  : null,
              onTap: () => Navigator.of(context).pop(market),
            ),
        ],
      ),
    );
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

/// "Switch to Egypt?": the pin is in another open country.
Future<bool> askToSwitchMarket(BuildContext context, Market there) => _ask(
      context,
      title: 'market.switch_title'.tr(
        namedArgs: {'country': _countryName(there)},
      ),
      body: 'market.switch_body'.tr(namedArgs: {'country': _countryName(there)}),
      yes: 'market.switch'.tr(),
      no: 'market.not_now'.tr(),
    );

/// "Are you in Egypt?": the first launch, with the phone already in a country.
Future<bool> askToUseMarket(BuildContext context, Market there) => _ask(
      context,
      title: 'market.suggest_title'.tr(
        namedArgs: {'country': _countryName(there)},
      ),
      body: 'market.suggest_body'.tr(namedArgs: {'country': _countryName(there)}),
      yes: 'market.use'.tr(namedArgs: {'country': _countryName(there)}),
      no: 'market.choose_another'.tr(),
    );

/// Opens the country list from Settings and switches to what is chosen.
Future<void> chooseMarketFromSettings(BuildContext context) async {
  final picked = await showMarketPicker(context);
  if (picked == null || picked == PublicConfig.market) return;
  await switchToMarket(picked);
}

/// Called with a pin (the phone's place, or one the customer dropped). When
/// it is in another open country, asks once whether to switch.
///
/// Returns the market the app is in afterwards. A job already under way is
/// not touched whatever the answer.
Future<Market> confirmMarketAtPin(
  BuildContext context,
  double lat,
  double lng,
) async {
  if (!PublicConfig.hasSeveralMarkets) return PublicConfig.market;
  final there = await PublicConfig.marketAt(lat, lng);
  if (there == null || there == PublicConfig.market) return PublicConfig.market;
  if (_declinedThisRun.contains(there.code)) return PublicConfig.market;
  if (!context.mounted) return PublicConfig.market;
  final yes = await askToSwitchMarket(context, there);
  if (!yes) {
    _declinedThisRun.add(there.code);
    return PublicConfig.market;
  }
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

/// First launch with more than one country open: settle which one the app
/// is in before anything else is shown. Does nothing once a country has
/// been chosen on this phone, or while only one is open.
Future<void> ensureMarketChosen(
  BuildContext context, {
  Future<Position?> Function() knownPlace = _knownPlaceWithoutAsking,
}) async {
  if (!PublicConfig.hasSeveralMarkets) return;
  if (PublicConfig.rememberedMarketCode != null) return;

  final place = await knownPlace();
  if (!context.mounted) return;
  if (place != null) {
    final there = await PublicConfig.marketAt(place.latitude, place.longitude);
    if (!context.mounted) return;
    if (there != null) {
      final yes = await askToUseMarket(context, there);
      if (yes) {
        await switchToMarket(there, announce: false);
        return;
      }
      if (!context.mounted) return;
    }
  }

  // GPS off, unclear, or outside every country: the customer chooses.
  final picked = await showMarketPicker(context, dismissible: false);
  if (picked != null) await switchToMarket(picked, announce: false);
}

/// At start, on a phone that has already chosen a country: if it is now
/// standing in another open one, ask once whether to switch. Uses only a
/// place the phone already knows and is already allowed to give, so the
/// start screen never raises the location question. Does nothing while one
/// country is open.
Future<void> checkMarketAtStart(
  BuildContext context, {
  Future<Position?> Function() knownPlace = _knownPlaceWithoutAsking,
}) async {
  if (!PublicConfig.hasSeveralMarkets) return;
  if (PublicConfig.rememberedMarketCode == null) return;
  final place = await knownPlace();
  if (place == null || !context.mounted) return;
  await confirmMarketAtPin(context, place.latitude, place.longitude);
}

/// Forget what was declined (tests).
void resetMarketPromptsForTests() => _declinedThisRun.clear();
