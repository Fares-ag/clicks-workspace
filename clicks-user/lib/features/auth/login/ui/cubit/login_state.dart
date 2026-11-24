part of 'login_cubit.dart';

sealed class LoginState extends Equatable {
  const LoginState();

  @override
  List<Object> get props => [];
}

final class LoginInitial extends LoginState {}

class LoginLoading extends LoginState {}

class LoginSuccess extends LoginState {}

/// A sign-in code is on its way to [phone] (or the one already sent still
/// works): show the code boxes. [at] makes a second send a new state.
class LoginCodeSent extends LoginState {
  final String phone;
  final int at;

  const LoginCodeSent(this.phone, this.at);

  @override
  List<Object> get props => [phone, at];
}

/// Codes cannot be used right now (switched off on the server): show the
/// password form.
class LoginUsePassword extends LoginState {
  final int at;

  const LoginUsePassword(this.at);

  @override
  List<Object> get props => [at];
}

class LoginError extends LoginState {
  final String message;

  const LoginError(this.message);

  @override
  List<Object> get props => [message];
}
