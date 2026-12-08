package com.roya.clicks_user.watch.data

import org.json.JSONObject

/** The sign-in the phone app hands over (docs/specs/watch-sos/SPEC.md). */
data class Session(val token: String, val baseUrl: String, val language: String) {
    val signedIn: Boolean get() = token.isNotEmpty() && baseUrl.isNotEmpty()
}

data class Vehicle(val id: String, val name: String, val plate: String)

data class Technician(val name: String, val firstName: String, val phone: String?)

data class Fee(val amount: Double, val currency: String)

/** Where the customer's request stands. The words are the server's (GET /api/watch/state). */
enum class Phase(val wire: String) {
    IDLE("idle"),
    FINDING("finding"),
    FEE_DUE("fee_due"),
    ASSIGNED("assigned"),
    EN_ROUTE("en_route"),
    ARRIVED("arrived"),
    IN_PROGRESS("in_progress"),
    ON_HOLD("on_hold"),
    PAYMENT_DUE("payment_due");

    /** A request is running: the watch shows it instead of the SOS button. */
    val live: Boolean get() = this != IDLE && this != PAYMENT_DUE

    companion object {
        /** A word this build does not know is treated as a job under way, never as "nothing". */
        fun of(wire: String?): Phase = entries.firstOrNull { it.wire == wire } ?: IN_PROGRESS
    }
}

data class WatchState(
    val phase: Phase,
    val sosId: String?,
    val jobId: String?,
    val technician: Technician?,
    val etaMinutes: Int?,
    val fee: Fee?,
    val canCancel: Boolean,
    val canRequest: Boolean,
    val supportPhone: String?,
    val vehicles: List<Vehicle>,
    /** "completed" or "cancelled": how the request that has just gone ended. */
    val lastOutcome: String?,
    val lastFinishedId: String?,
) {
    /** The number "Call" dials: the technician once there is one, Sanad before that. */
    val callNumber: String? get() = technician?.phone?.takeIf { it.isNotBlank() } ?: supportPhone

    companion object {
        fun parse(json: JSONObject): WatchState {
            fun text(o: JSONObject, key: String): String? =
                if (o.isNull(key)) null else o.optString(key).takeIf { it.isNotEmpty() }

            val tech = json.optJSONObject("technician")?.let {
                val name = text(it, "name") ?: return@let null
                Technician(name, text(it, "first_name") ?: name, text(it, "phone"))
            }
            val fee = json.optJSONObject("fee")?.let {
                Fee(it.optDouble("amount", 0.0), text(it, "currency") ?: "QAR")
            }
            val vehicles = buildList {
                val rows = json.optJSONArray("vehicles") ?: return@buildList
                for (i in 0 until rows.length()) {
                    val row = rows.optJSONObject(i) ?: continue
                    val id = text(row, "id") ?: continue
                    add(Vehicle(id, text(row, "name") ?: "", text(row, "plate") ?: ""))
                }
            }
            val finished = json.optJSONObject("last_finished")
            return WatchState(
                phase = Phase.of(text(json, "state")),
                sosId = text(json, "sos_id"),
                jobId = text(json, "job_id"),
                technician = tech,
                etaMinutes = if (json.isNull("eta_minutes")) null else json.optInt("eta_minutes").takeIf { it > 0 },
                fee = fee,
                canCancel = json.optBoolean("can_cancel", false),
                canRequest = json.optBoolean("can_request", true),
                supportPhone = text(json, "support_phone"),
                vehicles = vehicles,
                lastOutcome = finished?.let { text(it, "outcome") },
                lastFinishedId = finished?.let { text(it, "job_id") },
            )
        }
    }
}

/** A location reading. [accuracyM] is the radius the watch is sure of, in metres. */
data class Fix(val latitude: Double, val longitude: Double, val accuracyM: Float, val timeMs: Long) {
    /** The phone app's rule: recent, and sure to within 200 m. Anything else is never sent silently. */
    fun reliable(nowMs: Long = System.currentTimeMillis()): Boolean {
        val age = nowMs - timeMs
        return accuracyM <= MAX_ACCURACY_M && (age < 0 || age <= MAX_AGE_MS)
    }

    companion object {
        const val MAX_ACCURACY_M = 200f
        const val MAX_AGE_MS = 2 * 60 * 1000L
    }
}

/** Why the watch could not go on. Each has one screen with one next step. */
enum class Problem {
    SIGN_IN,
    PERMISSION,
    LOCATION_OFF,
    NO_LOCATION,
    NO_CONNECTION,
    OUTSIDE_AREA,
    THROTTLED,
    ALREADY_OPEN,
    SOS_OFF,
    FAILED,
    CANCEL_FAILED;

    companion object {
        /** The server's refusal codes for POST /api/sos, as the phone app reads them. */
        fun ofCreateCode(code: String?): Problem = when (code) {
            "OUTSIDE_COVERAGE", "SERVICE_NOT_AVAILABLE_IN_AREA", "COUNTRY_INACTIVE" -> OUTSIDE_AREA
            "SOS_THROTTLED" -> THROTTLED
            "SOS_ALREADY_ACTIVE", "LIVE_JOB_ACTIVE", "SERVICE_REQUEST_ALREADY_ACTIVE" -> ALREADY_OPEN
            "LAUNCH_PUBLIC_SOS_OFF" -> SOS_OFF
            "SOS_LOCATION_REQUIRED" -> NO_LOCATION
            else -> FAILED
        }
    }
}
