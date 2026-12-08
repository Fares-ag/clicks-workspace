part of 'login_cubit.dart';

abstract class LoginState extends Equatable {
  const LoginState();

  @override
  List<Object?> get props => [];
}

class LoginInitial extends LoginState {}

class LoginLoading extends LoginState {
  const LoginLoading(this.step);
  final LoginStep step;

  @override
  List<Object?> get props => [step];
}

class LoginSuccess extends LoginState {}

/// The password was right; the server wants one more thing first.
class LoginNeedsStep extends LoginState {
  const LoginNeedsStep(this.step, {this.message});
  final LoginStep step;
  final String? message;

  @override
  List<Object?> get props => [step, message];
}

class LoginError extends LoginState {
  const LoginError(this.message, {this.step = LoginStep.password});
  final String message;
  final LoginStep step;

  @override
  List<Object?> get props => [message, step];
}
