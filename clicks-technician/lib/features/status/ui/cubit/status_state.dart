part of 'status_cubit.dart';

sealed class StatusState extends Equatable {
  const StatusState();

  @override
  List<Object> get props => [];
}

final class StatusInitial extends StatusState {}

class ChangeStatusTypeStatusState extends StatusState {
  final StatusType type;

  const ChangeStatusTypeStatusState(this.type);


  @override
  List<Object> get props => [type];
}

/// The status could not be read; [problem] says why, for the screen.
class StatusCheckFailedState extends StatusState {
  final String problem;

  const StatusCheckFailedState(this.problem);

  @override
  List<Object> get props => [problem];
}
