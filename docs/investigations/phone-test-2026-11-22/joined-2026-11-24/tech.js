// Acts as the technician Khalid against the local test stack (never production).
//   node tech.js <step> [jobId] [lat] [lng] [extra json]
// steps: jobs | accept | enroute | loc | arrive | start | price | cash | complete | raw METHOD PATH [json]
const BASE = "http://127.0.0.1:5098";
const [step, a, b, c, d] = process.argv.slice(2);

(async () => {
  const token = require("fs").readFileSync(require("path").join(__dirname, "techtoken.next"), "utf8").trim();
  const call = async (method, p, body) => {
    const r = await fetch(`${BASE}${p}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) {}
    return { status: r.status, body: j };
  };
  const brief = (r) => console.log(r.status, JSON.stringify(r.body, (k, v) => (typeof v === "string" && v.length > 120 ? v.slice(0, 120) + "…" : v)).slice(0, 700));
  const pos = { latitude: Number(b), longitude: Number(c) };
  if (step === "jobs") {
    const r = await call("GET", "/api/technicians/jobs");
    const list = r.body?.jobs || r.body?.data || r.body || [];
    console.log(r.status, (Array.isArray(list) ? list : []).map((j) => `${j._id} ${j.jobType} ${j.job_status} pay=${j.payment_status}`).join("\n"));
  } else if (step === "accept") brief(await call("POST", `/api/technicians/jobs/${a}/accept`));
  else if (step === "enroute") brief(await call("PATCH", `/api/jobs/${a}/status`, { job_status: "en_route" }));
  else if (step === "loc") brief(await call("PATCH", "/api/technicians/location", { latitude: Number(a), longitude: Number(b) }));
  else if (step === "arrive") brief(await call("POST", `/api/jobs/${a}/arrive`, pos));
  else if (step === "start") brief(await call("POST", `/api/jobs/${a}/start`, pos));
  else if (step === "cash") brief(await call("POST", `/api/jobs/${a}/payment`, { payment_method: "cash" }));
  else if (step === "complete") brief(await call("POST", `/api/jobs/${a}/complete`, b ? JSON.parse(b) : undefined));
  else if (step === "raw") brief(await call(a, b, c ? JSON.parse(c) : undefined));
  else console.log("unknown step");
})().catch((e) => { console.error(e.message); process.exit(1); });
