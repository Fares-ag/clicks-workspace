/// A JSON object. Values are Object? (never dynamic) so the [J] helpers
/// below apply to every step of a chain like `data.map['asked'].map`.
typedef Json = Map<String, Object?>;

/// Safe reading of loose JSON.
extension J on Object? {
  Json get map => this is Map ? (this as Map).cast<String, Object?>() : <String, Object?>{};
  List<Object?> get list => this is List ? (this as List).cast<Object?>() : const [];
  String str([String fallback = '']) => this == null ? fallback : '$this';
  double? get number {
    final v = this;
    if (v == null) return null;
    if (v is int) return v.toDouble();
    if (v is double) return v;
    return double.tryParse('$v');
  }

  int get whole => (number ?? 0).round();
  bool get yes => this == true;
}
