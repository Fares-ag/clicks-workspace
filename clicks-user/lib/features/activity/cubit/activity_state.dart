part of 'activity_cubit.dart';

sealed class ActivityState extends Equatable {
  const ActivityState();
  @override
  List<Object?> get props => [];
}

final class ActivityInitial extends ActivityState {}

final class ActivityLoading extends ActivityState {}

final class ActivitySuccess extends ActivityState {
  final List<JobDto> jobs;

  /// Bookings still waiting for a technician, listed above the jobs.
  final List<Map<String, dynamic>> pendingBookings;
  final bool hasMore;
  final bool loadingMore;
  const ActivitySuccess(
    this.jobs, {
    this.pendingBookings = const [],
    this.hasMore = false,
    this.loadingMore = false,
  });

  @override
  List<Object?> get props => [jobs, pendingBookings, hasMore, loadingMore];
}

final class ActivityFailure extends ActivityState {
  final String message;
  const ActivityFailure(this.message);

  @override
  List<Object?> get props => [message];
}
