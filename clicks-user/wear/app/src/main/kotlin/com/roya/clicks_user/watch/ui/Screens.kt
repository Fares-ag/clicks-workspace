package com.roya.clicks_user.watch.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.viewinterop.AndroidView
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.GoogleMapOptions
import com.google.android.gms.maps.MapView
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.MapStyleOptions
import com.roya.clicks_user.watch.BuildConfig
import com.roya.clicks_user.watch.R
import com.roya.clicks_user.watch.data.Fix
import com.roya.clicks_user.watch.data.Phase
import com.roya.clicks_user.watch.data.Problem
import com.roya.clicks_user.watch.data.Vehicle
import com.roya.clicks_user.watch.data.WatchState
import kotlin.math.roundToInt

/** What a screen can ask the app to do. */
class Actions(
    val held: () -> Unit,
    val confirm: (Fix) -> Unit,
    val pickCar: (Fix, String) -> Unit,
    val askCancel: (WatchState) -> Unit,
    val cancelNo: (WatchState) -> Unit,
    val cancelYes: (WatchState) -> Unit,
    val retry: (Problem) -> Unit,
    val allowLocation: () -> Unit,
    val home: () -> Unit,
    val call: () -> Unit,
    val phone: () -> Unit,
)

@Composable
private fun Stage(content: @Composable BoxScope.() -> Unit) {
    Box(Modifier.fillMaxSize().background(Color.Black), content = content)
}

@Composable
private fun BoxScope.At(top: Number, content: @Composable () -> Unit) {
    Box(Modifier.align(Alignment.TopCenter).offset(y = u(top)).padding(horizontal = u(22))) { content() }
}

// ---------------------------------------------------------------- asking

@Composable
fun HomeScreen(actions: Actions) = Stage {
    var holding by remember { mutableStateOf(false) }
    Glow()
    At(6) { Clock() }
    At(21) { Brand() }
    SosButton(
        90,
        Modifier.align(Alignment.TopCenter).offset(y = u(24.6)),
        onHeld = actions.held,
        onHolding = { holding = it },
    )
    At(155) {
        Words(
            word(if (holding) R.string.keep_holding else R.string.hold_for_help),
            10, weight = FontWeight.Medium, color = Ink.Label, lines = 1,
        )
    }
}

@Composable
fun LocatingScreen() = Stage {
    Radar(Modifier.align(Alignment.TopCenter).offset(y = u(20)), icon = R.drawable.ic_gps)
    At(132) { Words(word(R.string.locating_title), 12, weight = FontWeight.SemiBold, lines = 1) }
    At(150) { Words(word(R.string.locating_body), 9.5, color = Ink.Muted, lines = 1) }
}

@Composable
fun SendingScreen() = Stage {
    Radar(Modifier.align(Alignment.TopCenter).offset(y = u(20)))
    At(134) { Words(word(R.string.sending), 12, weight = FontWeight.SemiBold) }
}

@Composable
fun ConfirmScreen(fix: Fix, place: String?, actions: Actions) = Stage {
    DrawnMap()
    if (BuildConfig.HAS_MAPS_KEY) RealMap(fix)
    // The lower half fades to black so the words can be read.
    Canvas(Modifier.fillMaxSize()) {
        drawRect(
            Brush.verticalGradient(
                0.38f to Color.Transparent, 0.66f to Color.Black.copy(alpha = 0.92f), 0.78f to Color.Black,
            )
        )
    }
    Box(
        Modifier.align(Alignment.TopCenter).offset(y = u(43)).size(u(52))
            .background(Color(0x33EF5A50), CircleShape),
    ) {
        Canvas(Modifier.fillMaxSize()) { drawCircle(Color(0x8CEF5A50), style = Stroke(2f)) }
    }
    Image(
        painterResource(R.drawable.ic_pin), null,
        Modifier.align(Alignment.TopCenter).offset(y = u(42)).size(u(29)),
        colorFilter = ColorFilter.tint(Color(0xFFE5403A)),
    )
    Box(Modifier.align(Alignment.TopCenter).offset(y = u(49.5)).size(u(7)).background(Color.White, CircleShape))
    MapChip(
        word(R.string.fix_on_phone), R.drawable.ic_phone,
        Modifier.align(Alignment.TopCenter).offset(y = u(9)), onClick = actions.phone,
    )
    At(101) { Words(place ?: word(R.string.your_location), 14, weight = FontWeight.SemiBold, lines = 1) }
    At(120) {
        Words(word(R.string.accurate_to, num(fix.accuracyM.roundToInt().coerceAtLeast(1))), 9.5, color = Ink.Muted, lines = 1)
    }
    EdgeButton(word(R.string.send_help_here), top = 142, icon = R.drawable.ic_check) { actions.confirm(fix) }
}

/** A drawn street map: what the confirm screen shows until, or instead of, the real map. */
@Composable
private fun DrawnMap() {
    Canvas(Modifier.fillMaxSize()) {
        val s = size.width / 384f
        val road = Color(0xFF3A424D)
        val land = Color(0xFF1B1F25)
        val park = Color(0xFF1C3A2A)
        val water = Color(0xFF14304A)
        val lane = Color(0xFF2A3038)
        val parks = setOf(0 to 2, 3 to 1, 4 to 4, 1 to 5, -1 to 3)
        drawRect(road)
        withTransform({
            translate(-22.5f * s, -58.5f * s)
            rotate(-16f, Offset.Zero)
            scale(s, s, Offset.Zero)
        }) {
            for (i in -5 until 9) for (j in -5 until 10) {
                val x = i * 78f + if (Math.floorMod(i, 3) == 0) 7f else 0f
                val y = j * 84f + if (Math.floorMod(j, 3) == 1) 7f else 0f
                val w = (i + 1) * 78f - 8f - x
                val h = (j + 1) * 84f - 8f - y
                val fill = when {
                    j < -2 -> water
                    (i to j) in parks -> park
                    else -> land
                }
                drawRoundRect(fill, Offset(x, y), Size(w, h), CornerRadius(5f, 5f))
                if (fill == land && Math.floorMod(i + j, 2) == 0) {
                    drawRect(lane, Offset(x, y + h / 2 - 2f), Size(w, 4f))
                }
            }
        }
    }
}

/** Google's map of the place, in the watch's dark style. It appears only once its tiles have loaded. */
@Composable
private fun RealMap(fix: Fix) {
    val context = LocalContext.current
    var loaded by remember { mutableStateOf(false) }
    val lift = with(LocalDensity.current) { u(54).roundToPx() }
    val mapView = remember {
        MapView(context, GoogleMapOptions().liteMode(true).mapToolbarEnabled(false).compassEnabled(false))
    }
    DisposableEffect(mapView) {
        mapView.onCreate(null)
        mapView.onStart()
        mapView.onResume()
        mapView.getMapAsync { map ->
            try {
                map.setMapStyle(MapStyleOptions.loadRawResourceStyle(context, R.raw.map_dark))
            } catch (_: Exception) {
            }
            // The pin sits above the middle of the screen, so the map is lifted to match.
            map.setPadding(0, 0, 0, lift)
            map.moveCamera(CameraUpdateFactory.newLatLngZoom(LatLng(fix.latitude, fix.longitude), 16f))
            map.setOnMapLoadedCallback { loaded = true }
        }
        onDispose {
            mapView.onPause()
            mapView.onStop()
            mapView.onDestroy()
        }
    }
    AndroidView({ mapView }, Modifier.fillMaxSize().alpha(if (loaded) 1f else 0f))
}

@Composable
fun PickCarScreen(fix: Fix, vehicles: List<Vehicle>, actions: Actions) = Stage {
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = u(14), bottom = u(40), start = u(20), end = u(20)),
        verticalArrangement = Arrangement.spacedBy(u(5)),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item { Words(word(R.string.which_car), 12, Modifier.padding(bottom = u(3)), FontWeight.SemiBold, lines = 1) }
        items(vehicles) { car ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .height(u(40))
                    .clip(RoundedCornerShape(u(15)))
                    .background(Ink.Row)
                    .clickable { actions.pickCar(fix, car.id) }
                    .padding(horizontal = u(10)),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(u(23)).background(Ink.Tonal, CircleShape), contentAlignment = Alignment.Center) {
                    Image(painterResource(R.drawable.ic_car), null, Modifier.size(u(14)), colorFilter = ColorFilter.tint(Ink.RedHi))
                }
                Spacer(Modifier.width(u(7)))
                Column {
                    androidx.compose.foundation.text.BasicText(
                        car.name.ifBlank { car.plate },
                        style = androidx.compose.ui.text.TextStyle(
                            color = Color.White, fontSize = t(9.8), fontWeight = FontWeight.SemiBold, fontFamily = Poppins,
                        ),
                        maxLines = 1,
                        overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                    )
                    if (car.plate.isNotBlank() && car.name.isNotBlank()) {
                        androidx.compose.foundation.text.BasicText(
                            car.plate,
                            style = androidx.compose.ui.text.TextStyle(color = Ink.Muted, fontSize = t(8.5), fontFamily = Poppins),
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

// ------------------------------------------------------------- following

@Composable
fun LiveScreen(state: WatchState, etaStart: Int?, actions: Actions) {
    val first = state.technician?.firstName
    when (state.phase) {
        Phase.FINDING -> Stage {
            // One sonar ping per sweep, for as long as the search is on screen.
            SonarPing()
            Radar(Modifier.align(Alignment.TopCenter).offset(y = u(20)))
            At(132) { Words(word(R.string.finding_title), 12, weight = FontWeight.SemiBold, lines = 1) }
            if (state.canCancel) {
                Pill(
                    word(R.string.cancel), red = false,
                    modifier = Modifier.align(Alignment.TopCenter).offset(y = u(153)).height(u(25)),
                ) { actions.askCancel(state) }
            }
        }

        Phase.FEE_DUE -> Message(
            R.drawable.ic_card, word(R.string.pay_title),
            word(R.string.pay_body, state.fee?.let { "${it.currency} ${num(it.amount.roundToInt())}" } ?: ""),
        ) { Pill(word(R.string.open_on_phone), red = true, icon = R.drawable.ic_phone, onClick = actions.phone) }

        Phase.ASSIGNED -> Stage {
            Glow(0.30f, 0.42f)
            StatusDisc(initials = initialsOf(state.technician?.name), modifier = Modifier.align(Alignment.TopCenter).offset(y = u(8.75)))
            At(73) { Words(state.technician?.name ?: word(R.string.your_technician), 12, weight = FontWeight.SemiBold, lines = 1) }
            At(91) { Words(word(R.string.your_technician), 9.5, color = Ink.Muted, lines = 1) }
            CallAndPhone(125, actions.call, actions.phone)
        }

        Phase.EN_ROUTE -> Stage {
            Glow(0.30f, 0.42f)
            val eta = state.etaMinutes
            val start = etaStart ?: eta
            EdgeRing(if (eta != null && start != null && start > 0) (1f - eta.toFloat() / start).coerceIn(0.06f, 0.97f) else 0.06f)
            val body = if (first != null) word(R.string.coming_named, first) else word(R.string.coming)
            if (eta != null) {
                At(20) { Words(word(R.string.on_the_way), 10, weight = FontWeight.Medium, color = Ink.Label, lines = 1) }
                // Arabic digits and words sit lower in their line than Latin ones: on a real
                // watch "دقيقة" dropped onto the line below, so in Arabic it is centred on the number.
                val arabic = LocalLanguage.current == "ar"
                Row(
                    Modifier.align(Alignment.TopCenter).offset(y = u(31)),
                    verticalAlignment = if (arabic) Alignment.CenterVertically else Alignment.Bottom,
                ) {
                    Words(num(eta), 49, weight = FontWeight.Bold, lines = 1, lineHeight = 56)
                    Spacer(Modifier.width(u(4.5)))
                    Words(word(R.string.min), 14.5, Modifier.padding(bottom = u(if (arabic) 0 else 9)), FontWeight.Medium, Ink.Muted, lines = 1)
                }
                At(90) { Words(body, 9.5, color = Ink.Muted, lines = 1) }
            } else {
                At(44) { Words(word(R.string.on_the_way), 17, weight = FontWeight.SemiBold, lines = 1) }
                At(72) { Words(body, 9.5, color = Ink.Muted) }
            }
            CallAndPhone(119, actions.call, actions.phone)
        }

        Phase.ARRIVED -> Stage {
            Glow(0.30f, 0.42f)
            EdgeRing(1f)
            StatusDisc(R.drawable.ic_pin, modifier = Modifier.align(Alignment.TopCenter).offset(y = u(10.75)))
            At(81) {
                Words(if (first != null) word(R.string.arrived_named, first) else word(R.string.arrived), 13.5, weight = FontWeight.SemiBold, lines = 1)
            }
            At(101) { Words(word(R.string.at_your_location), 9.5, color = Ink.Muted, lines = 1) }
            CallAndPhone(125, actions.call, actions.phone)
        }

        Phase.ON_HOLD -> Stage {
            Glow(0.30f, 0.30f)
            StatusDisc(R.drawable.ic_pause, quiet = true, modifier = Modifier.align(Alignment.TopCenter).offset(y = u(8.75)))
            At(72) { Words(word(R.string.on_hold_title), 12, weight = FontWeight.SemiBold, lines = 1) }
            At(89) { Words(word(R.string.on_hold_body), 9.5, color = Ink.Muted) }
            CallAndPhone(128, actions.call, actions.phone)
        }

        else -> Stage {
            Glow(0.30f, 0.42f)
            StatusDisc(R.drawable.ic_wrench, modifier = Modifier.align(Alignment.TopCenter).offset(y = u(8.75)))
            At(72) { Words(word(R.string.in_progress_title), 12, weight = FontWeight.SemiBold, lines = 1) }
            At(89) { Words(if (first != null) word(R.string.working_named, first) else word(R.string.working), 9.5, color = Ink.Muted) }
            CallAndPhone(128, actions.call, actions.phone)
        }
    }
}

private fun initialsOf(name: String?): String {
    val parts = name.orEmpty().split(' ', '-').filter { it.isNotBlank() && !it.equals("al", ignoreCase = true) }
    return parts.take(2).joinToString("") { it.first().uppercase() }.ifEmpty { "S" }
}

@Composable
fun FinishedScreen(outcome: String, actions: Actions) = Stage {
    val done = outcome == "completed"
    Glow(0.32f, if (done) 0.42f else 0.2f)
    StatusDisc(
        if (done) R.drawable.ic_check else R.drawable.ic_warn, quiet = !done,
        modifier = Modifier.align(Alignment.TopCenter).offset(y = u(13.75)),
    )
    At(79) { Words(word(if (done) R.string.complete_title else R.string.cancelled_title), 13.5, weight = FontWeight.SemiBold, lines = 1) }
    At(98) { Words(word(if (done) R.string.complete_body else R.string.cancelled_body), 9.5, color = Ink.Muted) }
    Pill(word(R.string.done), red = false, modifier = Modifier.align(Alignment.TopCenter).offset(y = u(if (done) 122 else 132)), onClick = actions.home)
}

@Composable
fun NoticeScreen(opened: Boolean) = Stage {
    Box(
        Modifier.align(Alignment.TopCenter).offset(y = u(42)).size(u(52)).background(Ink.Tonal, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Image(
            painterResource(if (opened) R.drawable.ic_phone else R.drawable.ic_warn), null,
            Modifier.size(u(27)), colorFilter = ColorFilter.tint(Ink.RedHi),
        )
    }
    At(106) { Words(word(if (opened) R.string.opened_on_phone else R.string.phone_not_reached), 12.5, weight = FontWeight.SemiBold) }
}

@Composable
fun CancelAskScreen(state: WatchState, actions: Actions) =
    Message(R.drawable.ic_warn, word(R.string.cancel_title), word(R.string.cancel_body)) {
        Row(horizontalArrangement = Arrangement.spacedBy(u(6))) {
            Pill(word(R.string.no), red = false) { actions.cancelNo(state) }
            Pill(word(R.string.yes_cancel), red = true) { actions.cancelYes(state) }
        }
    }

// ----------------------------------------------------- when in the way

/** One icon, one line of what happened, one line of what to do, one button. */
@Composable
private fun Message(icon: Int, title: String, body: String, button: @Composable () -> Unit) = Stage {
    Column(
        Modifier.fillMaxSize().padding(top = u(21), start = u(22), end = u(22)),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(u(41)).background(Ink.Tonal, CircleShape), contentAlignment = Alignment.Center) {
            Image(painterResource(icon), null, Modifier.size(u(21)), colorFilter = ColorFilter.tint(Ink.RedHi))
        }
        Spacer(Modifier.height(u(7)))
        Words(title, 12, weight = FontWeight.SemiBold)
        Spacer(Modifier.height(u(2)))
        Words(body, 9.5, color = Ink.Muted)
        Spacer(Modifier.height(u(8)))
        button()
    }
}

@Composable
fun TroubleScreen(problem: Problem, actions: Actions) {
    val retry: @Composable () -> Unit = {
        Pill(word(R.string.try_again), red = false) { actions.retry(problem) }
    }
    val callSanad: @Composable () -> Unit = {
        Pill(word(R.string.call_sanad), red = true, icon = R.drawable.ic_call, onClick = actions.call)
    }
    when (problem) {
        Problem.SIGN_IN -> Message(R.drawable.ic_phone, word(R.string.sign_in_title), word(R.string.sign_in_body), retry)
        Problem.PERMISSION -> Message(R.drawable.ic_gps, word(R.string.permission_title), word(R.string.permission_body)) {
            Pill(word(R.string.allow), red = true, onClick = actions.allowLocation)
        }
        Problem.LOCATION_OFF -> Message(R.drawable.ic_gps, word(R.string.location_off_title), word(R.string.location_off_body), retry)
        Problem.NO_LOCATION -> Message(R.drawable.ic_gps, word(R.string.no_location_title), word(R.string.no_location_body), retry)
        Problem.NO_CONNECTION -> Message(R.drawable.ic_warn, word(R.string.no_connection_title), word(R.string.no_connection_body), retry)
        Problem.OUTSIDE_AREA -> Message(R.drawable.ic_pin, word(R.string.outside_title), word(R.string.outside_body), callSanad)
        Problem.THROTTLED -> Message(R.drawable.ic_warn, word(R.string.throttled_title), word(R.string.throttled_body), callSanad)
        Problem.SOS_OFF -> Message(R.drawable.ic_warn, word(R.string.sos_off_title), word(R.string.sos_off_body), callSanad)
        Problem.ALREADY_OPEN -> Message(R.drawable.ic_phone, word(R.string.busy_title), word(R.string.busy_body)) {
            Pill(word(R.string.open_on_phone), red = true, icon = R.drawable.ic_phone, onClick = actions.phone)
        }
        Problem.CANCEL_FAILED -> Message(R.drawable.ic_warn, word(R.string.cancel_failed_title), word(R.string.cancel_failed_body)) {
            Pill(word(R.string.done), red = false) { actions.retry(problem) }
        }
        Problem.FAILED -> Message(R.drawable.ic_warn, word(R.string.failed_title), word(R.string.failed_body), retry)
    }
}

@Composable
fun LoadingScreen() = Stage {
    Glow(strength = 0.25f)
    At(84) { Brand() }
}
