import 'json.dart';
import 'words.dart';

/// Arabic and Persian digits typed on an Arabic keyboard, as Latin digits;
/// the Arabic decimal point as ".", thousands separators dropped.
String latinDigits(String s) {
  final out = StringBuffer();
  for (final r in s.runes) {
    if (r >= 0x0660 && r <= 0x0669) {
      out.writeCharCode(0x30 + r - 0x0660);
    } else if (r >= 0x06F0 && r <= 0x06F9) {
      out.writeCharCode(0x30 + r - 0x06F0);
    } else if (r == 0x066B) {
      out.write('.');
    } else if (r == 0x066C || r == 0x2C) {
      // thousands separators
    } else {
      out.writeCharCode(r);
    }
  }
  return out.toString();
}

/// A typed amount, or null when it is not a number above 0.
double? typedAmount(String s) {
  final v = double.tryParse(latinDigits(s).trim());
  if (v == null || v.isNaN || v <= 0) return null;
  return (v * 100).round() / 100;
}

/// A money request as /api/finance/money-requests gives it.
class MoneyRequest {
  const MoneyRequest(this.j);
  final Json j;

  String get id => j['id'].str();
  String get label => j['label'].str();
  String get status => j['status'].str();
  String get currency => j['currency'].str('QAR');
  double? get asked => j['amount_requested'].number;
  double? get approvedAmount => j['amount_approved'].number;
  double? get sentAmount => j['amount_sent'].number;

  /// The money the row shows: sent, else approved, else asked.
  double get amount => switch (status) {
    'sent' => sentAmount ?? approvedAmount ?? asked ?? 0,
    'approved' => approvedAmount ?? asked ?? 0,
    _ => asked ?? 0,
  };

  String get technician => j['technician'].map['name'].str();
  String get purpose => j['purpose'].str();
  String purposeIn(Words w) => w.purpose(purpose, j['purpose_label'].str());
  String get jobRef => j['job'].map['reference'].str();
  Json? get vendor => j['vendor'] is Map ? j['vendor'].map : null;
  String vendorName(Words w) => vendor == null ? j['shop'].str() : nameIn(w, vendor!);
  String get transferDetails => vendor?['transfer_details'].str() ?? '';
  String get vendorPhone => vendor?['phone'].str() ?? '';
  String get note => j['note'].str();
  String get financeNote => j['finance_note'].str();
  String get refusedReason => j['refused_reason'].str();
  String get batch => j['batch_number'].str();
  String get reference => j['fawran_reference'].str();
  String get method => j['transfer_method'].str();
  String get sentDate => j['sent_date'].str();
  bool get hasPhoto => j['has_photo'].yes;
  Object? get createdAt => j['created_at'];
  Object? get approvedAt => j['approved_at'];
  Object? get sentAt => j['sent_at'];
  Object? get refusedAt => j['refused_at'];
  String get approvedBy => j['approved_by_name'].str();
  String get sentBy => j['sent_by_name'].str();
  String get refusedBy => j['refused_by_name'].str();
  Json? get settlement => j['settlement'] is Map ? j['settlement'].map : null;
  bool get settled => settlement?['status'].str() == 'closed';
  String get jobCostNote => j['job_cost_note'].str();

  /// How many of the four steps are done: 1 asked, 2 approved, 3 sent, 4 settled.
  int get step => switch (status) {
    'waiting' => 1,
    'approved' => 2,
    'sent' => settled ? 4 : 3,
    _ => 0,
  };

  bool get closed => status == 'refused' || status == 'cancelled';
}
