package com.roya.clicks_user.watch

import com.roya.clicks_user.watch.data.Fix
import com.roya.clicks_user.watch.data.Phase
import com.roya.clicks_user.watch.data.Problem
import com.roya.clicks_user.watch.data.WatchState
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The watch reads the server's answer (docs/specs/watch-sos/API.md) the way the spec says. */
class ModelTest {

    @Test
    fun `a request on the way is read in full`() {
        val state = WatchState.parse(
            JSONObject(
                """
                {"state":"en_route","sos_id":null,"job_id":"j1",
                 "technician":{"name":"Ahmed Al-Mansouri","first_name":"Ahmed","phone":"+97455512087"},
                 "eta_minutes":12,"fee":null,"can_cancel":false,"can_request":false,
                 "support_phone":"70090118",
                 "vehicles":[{"id":"v1","name":"Toyota Land Cruiser","plate":"384721"}],
                 "last_finished":null}
                """
            )
        )
        assertEquals(Phase.EN_ROUTE, state.phase)
        assertEquals(12, state.etaMinutes)
        assertEquals("Ahmed", state.technician?.firstName)
        assertEquals("+97455512087", state.callNumber)
        assertEquals("Toyota Land Cruiser", state.vehicles.single().name)
        assertNull(state.sosId)
    }

    @Test
    fun `before a technician is assigned, Call dials Sanad`() {
        val state = WatchState.parse(JSONObject("""{"state":"finding","sos_id":"s1","can_cancel":true,"support_phone":"70090118"}"""))
        assertEquals(Phase.FINDING, state.phase)
        assertEquals("70090118", state.callNumber)
        assertTrue(state.canCancel)
        assertTrue(state.phase.live)
    }

    @Test
    fun `a state this build does not know is a job under way, never nothing`() {
        assertEquals(Phase.IN_PROGRESS, Phase.of("at_garage"))
        assertFalse(Phase.IDLE.live)
        assertFalse(Phase.PAYMENT_DUE.live)
    }

    @Test
    fun `the fee and the way a request ended are read`() {
        val due = WatchState.parse(JSONObject("""{"state":"fee_due","fee":{"amount":100,"currency":"QAR"}}"""))
        assertEquals(100.0, due.fee!!.amount, 0.0)
        val idle = WatchState.parse(JSONObject("""{"state":"idle","last_finished":{"job_id":"j9","outcome":"completed"}}"""))
        assertEquals("completed", idle.lastOutcome)
        assertEquals("j9", idle.lastFinishedId)
    }

    @Test
    fun `a location is trusted only when recent and sure to 200 m, as on the phone`() {
        val now = 1_000_000_000L
        assertTrue(Fix(25.28, 51.53, 8f, now - 5_000).reliable(now))
        assertFalse(Fix(25.28, 51.53, 250f, now - 5_000).reliable(now))
        assertFalse(Fix(25.28, 51.53, 8f, now - 3 * 60 * 1000).reliable(now))
    }

    @Test
    fun `each refusal has its own screen`() {
        assertEquals(Problem.OUTSIDE_AREA, Problem.ofCreateCode("OUTSIDE_COVERAGE"))
        assertEquals(Problem.THROTTLED, Problem.ofCreateCode("SOS_THROTTLED"))
        assertEquals(Problem.ALREADY_OPEN, Problem.ofCreateCode("SOS_ALREADY_ACTIVE"))
        assertEquals(Problem.SOS_OFF, Problem.ofCreateCode("LAUNCH_PUBLIC_SOS_OFF"))
        assertEquals(Problem.FAILED, Problem.ofCreateCode(null))
    }
}
