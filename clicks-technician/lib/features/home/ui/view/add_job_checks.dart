import 'package:clicks_technician/core/config/tech_market.dart';
import 'package:clicks_technician/core/helper/phone_input.dart';
import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/l10n/tr.dart';

/// The boxes of Add job that must be right before a job can be created, in
/// the order they appear on the screen.
enum AddJobField { name, phone, make, model, location, issue, price }

/// One box that is empty or wrong, and what the technician should do about
/// it, written under the box itself.
class AddJobProblem {
  const AddJobProblem(this.field, this.message);
  final AddJobField field;
  final String message;

  @override
  String toString() => '${field.name}: $message';
}

/// The customer's number in the technician's country, as the server takes
/// it: the local digits and the country code they go with. Null when it is
/// not a mobile number of that country.
///
/// Egypt: 10 digits after +20, typed with or without the leading 0 or with
/// +20. Qatar (and any country without its own rule yet): the 8 local
/// digits, typed alone or with the country code in front ("974 5500 0364",
/// "+974…", "00974…"; refused until 19 Dec 2026).
({String local, String countryCode})? addJobCustomerPhone(String typed) {
  if (TechMarket.code == 'EG') {
    final local = PhoneInput.egyptMobile(typed);
    return local == null ? null : (local: local, countryCode: '+20');
  }
  // Arabic digits become Western ones; 974 or 00974 in front is dropped.
  final phone = PhoneInput.localDigits(typed);
  return phone.length == 8 ? (local: phone, countryCode: '+974') : null;
}

/// Every box that stops the job, each with its own instruction.
///
/// Until 1.2.21 one message covered all seven boxes, "Fill required fields
/// (phone = 8 digits)": technicians with a correct number were told to fix
/// the number when the car model was the problem (owner's video, 21 Dec
/// 2026: "kayan" typed for a Porsche Cayenne was read as no model at all).
List<AddJobProblem> addJobProblems({
  required String name,
  required String phone,
  required String make,
  required String model,
  required String location,
  required String issue,
  required String price,
}) {
  final out = <AddJobProblem>[];
  if (name.trim().isEmpty) {
    out.add(AddJobProblem(AddJobField.name, t("Add the customer's name")));
  }
  if (phone.trim().isEmpty) {
    out.add(AddJobProblem(AddJobField.phone, t("Enter the customer's number")));
  } else if (addJobCustomerPhone(phone) == null) {
    out.add(AddJobProblem(
      AddJobField.phone,
      TechMarket.code == 'EG'
          ? t("Enter the customer's Egyptian mobile, for example 010 1234 5678")
          : t("Enter the customer's 8-digit number, for example 55123456"),
    ));
  }
  if (make.trim().isEmpty) {
    out.add(AddJobProblem(AddJobField.make, t('Choose or type the car make')));
  }
  if (model.trim().isEmpty) {
    out.add(AddJobProblem(AddJobField.model, t('Choose or type the car model')));
  }
  if (location.trim().isEmpty) {
    out.add(AddJobProblem(
      AddJobField.location,
      t('Add the location or press Use current location'),
    ));
  }
  if (issue.trim().isEmpty) {
    out.add(AddJobProblem(AddJobField.issue, t('Describe the problem')));
  }
  if (price.trim().isEmpty) {
    out.add(AddJobProblem(AddJobField.price, t('Enter the price')));
  } else if (PriceInput.parse(price) == null) {
    out.add(AddJobProblem(
      AddJobField.price,
      t('Enter the price in digits, for example 150 or 150.50'),
    ));
  }
  return out;
}

/// The box's short name, for the message that lists them all.
String addJobFieldName(AddJobField field) => switch (field) {
      AddJobField.name => t('customer name'),
      AddJobField.phone => t('phone number'),
      AddJobField.make => t('car make'),
      AddJobField.model => t('car model'),
      AddJobField.location => t('location'),
      AddJobField.issue => t('issue'),
      AddJobField.price => t('price'),
    };

/// One line naming every box to fix: "Check: car model, location".
String addJobSummary(List<AddJobProblem> problems) {
  if (problems.length == 1) return problems.first.message;
  final names = problems.map((p) => addJobFieldName(p.field)).join(t(', '));
  return t('Check: {fields}', {'fields': names});
}
