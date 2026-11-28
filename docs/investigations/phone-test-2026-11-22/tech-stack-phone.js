// Technician app phone test: the saved local rig (in-memory Mongo, live server code from the
// main folder) plus the technician Firebase key so real push alerts reach the phone.
// Never touches production.
const fs = require("fs");
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = fs.readFileSync(
  "C:/Users/TS/Downloads/clicks-workspace/clicks-technician/assets/clicks-technician-qa-firebase-adminsdk-fbsvc-fb47f37543.json", "utf8");
process.argv[2] = "C:/Users/TS/Downloads/clicks-workspace/clicks-api";
require("C:/Users/TS/AppData/Local/Temp/claude/f3ca41ff52421395/7bfca8d5-f4aa-47c9-9ae8-b084e0622900/scratchpad/phone/tech-stack3.js");
