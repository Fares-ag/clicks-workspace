/** "+974 5500 0142"; other countries' numbers are left as they are. */
export function showPhone(phone) {
  const m = /^\+974(\d{4})(\d{4})$/.exec(String(phone || ""));
  return m ? `+974 ${m[1]} ${m[2]}` : String(phone || "");
}

/** "1:04", for how long a call was. */
export function showLength(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Who a missed caller is, in a few words. */
export function describeMissed(caller, times) {
  const parts = [];
  if (caller?.openJob) parts.push("Open job");
  else if (caller?.openLead) parts.push("Open lead");
  if (caller?.pastJobs) parts.push(`Client, ${caller.pastJobs} past job${caller.pastJobs === 1 ? "" : "s"}`);
  else if (caller?.known && !parts.length) parts.push("Client");
  if (!caller?.known) parts.push("Not in Sanad");
  if (times > 1) parts.push(`missed ${times} times`);
  return parts.join(" · ");
}

/** What the Add New Lead form is opened with. */
export function leadFromCall({ callId = "", phone = "", caller } = {}) {
  return { fromCall: { callId, phone, name: caller?.name || "", customerId: caller?.customer_id || "" } };
}

/** The source that means "they phoned us", if this country has one. */
export function phoneSource(sources) {
  return (sources || []).find((s) => /^(phone|phone call|call|calls|call cent(er|re))$/i.test(String(s.mainSourceName || "").trim())) || null;
}

const JOB_LINE = {
  pending: () => "Waiting for a technician",
  assigned: (t) => (t ? `Sent to ${t}, not accepted yet` : "Waiting for a technician"),
  accepted: (t) => `${t || "The technician"} has accepted`,
  en_route: (t) => `${t || "The technician"} is on the way`,
  arrived: (t) => `${t || "The technician"} has arrived`,
  in_progress: (t) => `${t || "The technician"} is working on it`,
  on_hold: () => "On hold",
};

/** Where an open job stands, as a sentence to say to the caller. */
export function jobLine(job) {
  return JOB_LINE[job?.status]?.(job.technician) || "";
}
