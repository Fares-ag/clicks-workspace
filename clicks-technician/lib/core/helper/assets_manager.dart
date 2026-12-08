import 'package:flutter/widgets.dart';

class AssetsManager {
  // SVG
  static const String logoSvg = "assets/icons/clicks_logo.svg";
  static const String arrowSvg = "assets/icons/arrow.svg";
  static const String loginIconSvg = "assets/icons/login_icon.svg";
  static const String clicksLogoSvg = "assets/icons/clicks_logo.svg";
  static const String uploadSvg = "assets/icons/upload.svg";
  static const String phoneSvg = "assets/icons/phone.svg";
  static const String userSvg = "assets/icons/user.svg";
  static const String rightArrowSvg = "assets/icons/right_arrow.svg";

  // IMAGES
  static const String logoImage = "assets/images/sanad_rsa_logo.png";
  static const String logoHeader = "assets/images/sanad_rsa_logo_header.png";
  static const String logoArabic = "assets/images/sanad_rsa_logo_ar.png";

  /// The logo for the app's language: "Sanad RSA Technician" in English,
  /// سند over "للفنيين" in Arabic. [stacked] picks the splash version.
  static String logoFor(BuildContext context, {bool stacked = false}) =>
      Localizations.localeOf(context).languageCode == 'ar'
          ? logoArabic
          : (stacked ? logoImage : logoHeader);
  static const String loginBgImage = "assets/images/login_bg.png";
  /// Figma Home page/online hero (node 56426:275520)
  static const String homeHeroTech = "assets/images/home_hero_tech.png";
}
