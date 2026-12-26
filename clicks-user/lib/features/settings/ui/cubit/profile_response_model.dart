class ProfileResponseModel {
  String? id;
  String? phoneNumber;
  String? firstName;
  String? lastName;
  String? email;
  String? status;

  /// Signed up with only a phone number: no name was given yet.
  bool namePending = false;

  ProfileResponseModel({
    this.id,
    this.phoneNumber,
    this.firstName,
    this.lastName,
    this.email,
    this.status,
    this.namePending = false,
  });

  ProfileResponseModel.fromJson(Map<String, dynamic> json) {
    id = json['id'];
    phoneNumber = json['phone_number'];
    firstName = json['first_name'];
    lastName = json['last_name'];
    email = json['email'];
    status = json['status'];
    namePending = json['name_pending'] == true;
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'phone_number': phoneNumber,
      'first_name': firstName,
      'last_name': lastName,
      'email': email,
      'status': status,
    };
  }
}
