/// Endpoints of the Businesses, Partners and Sources pages (website
/// store/businessApi.js, partnerApi.js, sourceApi.js).
class BusinessApi {
  BusinessApi._();

  static const businesses = '/businesses';
  static String business(String id) => '/businesses/$id';
  static String businessStats(String id) => '/businesses/$id/stats';
  static String businessUsers(String id) => '/businesses/$id/users';
  static String businessUser(String id, String userId) =>
      '/businesses/$id/users/$userId';
  static String businessUserReset(String id, String userId) =>
      '/businesses/$id/users/$userId/reset-password';

  static const partners = '/partners';
  static String partner(String id) => '/partners/$id';
  static String partnerEarnings(String id) => '/partners/$id/earnings';
  static String partnerWithdrawals(String id) => '/partners/$id/withdrawals';
  static String partnerWithdrawal(String id, String withdrawalId) =>
      '/partners/$id/withdrawals/$withdrawalId';
  static String partnerNextPeriod(String id) =>
      '/partners/$id/start-next-period';

  static const sources = '/sources';
  static String source(String id) => '/sources/$id';
  static String subSource(String id, String subId) =>
      '/sources/$id/subsources/$subId';

  static const jobs = '/jobs';

  static const businessesPath = '/businesses';
  static const businessNewPath = '/businesses/new';
  static String businessPath(String id) => '/businesses/$id';
  static String partnerPath(String id) => '/partners/$id';
}
