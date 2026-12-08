package com.roya.clicks_user.watch.ui

import android.content.res.Configuration
import android.content.res.Resources
import android.text.format.DateFormat
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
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
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import com.roya.clicks_user.watch.R
import kotlinx.coroutines.delay
import java.text.NumberFormat
import java.util.Date
import java.util.Locale

/** The colours of the watch app: black, Sanad red, and one light red for small accents. */
object Ink {
    val Red = Color(0xFF981F1F)
    val RedMid = Color(0xFFC62F2B)
    val RedBright = Color(0xFFEF5A50)
    val RedDeep = Color(0xFF7D1616)
    val RedHi = Color(0xFFFF8F85)
    val Tonal = Color(0xFF33221F)
    val OnTonal = Color(0xFFFFDAD5)
    val Muted = Color(0xFFCFC3C0)
    val Label = Color(0xFFF3E6E3)
    val Track = Color(0xFF2A1F1E)
    val Row = Color(0xFF1F1A19)
}

val Poppins = FontFamily(
    Font(R.font.poppins_regular, FontWeight.Normal),
    Font(R.font.poppins_medium, FontWeight.Medium),
    Font(R.font.poppins_semibold, FontWeight.SemiBold),
    Font(R.font.poppins_bold, FontWeight.Bold),
)

/** One design unit: the screens are drawn for a 192 dp watch and scale with the real one. */
val LocalUnit = compositionLocalOf { 1f }

/** The wording in the phone app's language, whatever language the watch itself is set to. */
val LocalWords = compositionLocalOf<Resources> { error("no words") }
val LocalLanguage = compositionLocalOf { "en" }

@Composable
fun WatchTheme(language: String, content: @Composable () -> Unit) {
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    val lang = if (language == "ar") "ar" else "en"
    val words = remember(lang, configuration) {
        val localized = Configuration(configuration).apply { setLocale(Locale.forLanguageTag(lang)) }
        context.createConfigurationContext(localized).resources
    }
    val unit = minOf(configuration.screenWidthDp, configuration.screenHeightDp) / 192f
    CompositionLocalProvider(
        LocalUnit provides unit,
        LocalWords provides words,
        LocalLanguage provides lang,
        LocalLayoutDirection provides if (lang == "ar") LayoutDirection.Rtl else LayoutDirection.Ltr,
        content = content,
    )
}

@Composable
fun u(value: Number): Dp = (value.toFloat() * LocalUnit.current).dp

/** Text size in design units. It follows the watch's size, not its font-size setting: the round layouts have no room to grow. */
@Composable
fun t(value: Number): TextUnit = with(LocalDensity.current) { (value.toFloat() * LocalUnit.current).dp.toSp() }

@Composable
fun word(id: Int, vararg args: Any): String =
    if (args.isEmpty()) LocalWords.current.getString(id) else LocalWords.current.getString(id, *args)

/** A number in the language's own digits (١٢ in Arabic). */
@Composable
fun num(value: Int): String = digits(value, LocalLanguage.current)

fun digits(value: Int, language: String): String {
    val locale = if (language == "ar") Locale.forLanguageTag("ar-u-nu-arab") else Locale.ENGLISH
    return NumberFormat.getIntegerInstance(locale).apply { isGroupingUsed = false }.format(value)
}

@Composable
fun Words(
    text: String,
    size: Number,
    modifier: Modifier = Modifier,
    weight: FontWeight = FontWeight.Normal,
    color: Color = Color.White,
    lines: Int = 2,
    lineHeight: Number? = null,
) {
    BasicText(
        text = text,
        modifier = modifier,
        style = TextStyle(
            color = color,
            fontSize = t(size),
            fontWeight = weight,
            fontFamily = Poppins,
            textAlign = TextAlign.Center,
            lineHeight = t(lineHeight ?: (size.toFloat() * 1.28f)),
        ),
        maxLines = lines,
        overflow = TextOverflow.Ellipsis,
    )
}

/** The red glow behind a screen. [centerY] is where it sits, as a part of the height. */
@Composable
fun Glow(centerY: Float = 0.46f, strength: Float = 0.5f) {
    Canvas(Modifier.fillMaxSize()) {
        val center = Offset(size.width / 2, size.height * centerY)
        drawRect(
            Brush.radialGradient(
                0f to Color(0xFFBE2824).copy(alpha = strength),
                0.56f to Color(0xFF981F1F).copy(alpha = strength * 0.4f),
                1f to Color.Transparent,
                center = center,
                radius = size.width * 0.64f,
            )
        )
    }
}

/** The time, as every watch app shows it at the top. */
@Composable
fun Clock(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val language = LocalLanguage.current
    val now by produceState(System.currentTimeMillis()) {
        while (true) {
            delay(15_000)
            value = System.currentTimeMillis()
        }
    }
    val pattern = if (DateFormat.is24HourFormat(context)) "H:mm" else "h:mm"
    val locale = if (language == "ar") Locale.forLanguageTag("ar-u-nu-arab") else Locale.ENGLISH
    val text = java.text.SimpleDateFormat(pattern, locale).format(Date(now))
    Words(text, 9.5, modifier, FontWeight.Medium, Color(0xFFEFE6E4), lines = 1)
}

@Composable
fun Brand(modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
        Image(
            painterResource(R.mipmap.ic_launcher),
            contentDescription = null,
            modifier = Modifier.size(u(13)).clip(CircleShape),
        )
        Spacer(Modifier.width(u(4)))
        Words(word(R.string.brand), 9.5, weight = FontWeight.Medium, color = Ink.Muted, lines = 1)
    }
}

/**
 * The SOS button. It must be held: the ring fills in [holdMs], and letting go
 * early does nothing, so a brush of the wrist never sends a request.
 * With [holdMs] 0 it is drawn only (the tile and previews).
 */
@Composable
fun SosButton(diameter: Number, modifier: Modifier = Modifier, holdMs: Int = 1400, onHeld: () -> Unit = {}, onHolding: (Boolean) -> Unit = {}) {
    val progress = remember { Animatable(0f) }
    var holding by remember { mutableStateOf(false) }
    val haptics = LocalHapticFeedback.current
    val held by rememberUpdatedState(onHeld)
    val holdingChanged by rememberUpdatedState(onHolding)

    LaunchedEffect(holding) {
        holdingChanged(holding)
        if (holding) {
            progress.animateTo(1f, tween(holdMs, easing = LinearEasing))
            if (holding) {
                haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                holding = false
                held()
            }
        } else {
            progress.animateTo(0f, tween(180))
        }
    }

    val d = u(diameter)
    val box = d * 1.52f
    Box(
        modifier
            .size(box)
            .pointerInput(holdMs) {
                if (holdMs <= 0) return@pointerInput
                detectTapGestures(onPress = {
                    holding = true
                    tryAwaitRelease()
                    holding = false
                })
            },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.fillMaxSize()) {
            val r = d.toPx() / 2 * (1f - 0.07f * progress.value.coerceAtMost(0.2f) * 5f)
            val c = center
            drawCircle(
                Brush.radialGradient(listOf(Color(0x61DC322C), Color.Transparent), c, r * 1.52f),
                r * 1.52f, c,
            )
            if (progress.value == 0f) {
                drawCircle(Color(0x24BE2824), r * 1.34f, c)
                drawCircle(Color(0x4DBE2824), r * 1.155f, c)
            }
            drawCircle(
                Brush.radialGradient(
                    0f to Ink.RedBright, 0.42f to Color(0xFFC12A27), 1f to Ink.RedDeep,
                    center = Offset(c.x - r * 0.32f, c.y - r * 0.48f),
                    radius = r * 1.5f,
                ),
                r, c,
            )
            if (progress.value > 0f) {
                val ring = r * 1.2f
                val stroke = Stroke(width = r * 0.1f, cap = StrokeCap.Round)
                drawCircle(Color.White.copy(alpha = 0.16f), ring, c, style = stroke)
                drawArc(
                    Color.White, -90f, 360f * progress.value, false,
                    topLeft = Offset(c.x - ring, c.y - ring), size = Size(ring * 2, ring * 2), style = stroke,
                )
            }
        }
        Words("SOS", diameter.toFloat() * 0.32f, weight = FontWeight.Bold, lines = 1)
    }
}

/** The ring round the edge of the screen: how far along the request is. */
@Composable
fun EdgeRing(progress: Float) {
    val inset = u(3.5)
    val width = u(4.5)
    Canvas(Modifier.fillMaxSize().padding(inset)) {
        val stroke = Stroke(width.toPx(), cap = StrokeCap.Round)
        val pad = width.toPx() / 2
        val topLeft = Offset(pad, pad)
        val arcSize = Size(size.width - pad * 2, size.height - pad * 2)
        drawArc(Ink.Track, 0f, 360f, false, topLeft, arcSize, style = stroke)
        val sweep = 360f * progress.coerceIn(0f, 1f)
        if (sweep > 0f) {
            drawArc(
                Brush.linearGradient(listOf(Ink.RedHi, Color(0xFFD93A34))),
                -90f, sweep, false, topLeft, arcSize, style = stroke,
            )
        }
        if (progress in 0.01f..0.99f) {
            val radius = arcSize.width / 2
            val angle = Math.toRadians((sweep - 90f).toDouble())
            drawCircle(
                Color.White, width.toPx() * 1.1f,
                Offset(center.x + radius * kotlin.math.cos(angle).toFloat(), center.y + radius * kotlin.math.sin(angle).toFloat()),
            )
        }
    }
}

/** The sweeping rings shown while the watch looks for something: a location, then a technician. */
@Composable
fun Radar(modifier: Modifier = Modifier, icon: Int? = null) {
    val turn by rememberInfiniteTransition(label = "radar").animateFloat(
        0f, 360f, infiniteRepeatable(tween(SWEEP_MS, easing = LinearEasing), RepeatMode.Restart), label = "sweep",
    )
    val size = u(110)
    Box(modifier.size(size), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val r = this.size.width / 2
            rotate(turn) {
                drawCircle(
                    Brush.sweepGradient(
                        0f to Ink.RedBright.copy(alpha = 0f), 0.68f to Ink.RedBright.copy(alpha = 0f),
                        1f to Ink.RedBright.copy(alpha = 0.55f),
                        center = center,
                    ),
                    r * 0.86f,
                )
            }
            val line = Stroke(r * 0.014f)
            drawCircle(Ink.RedHi.copy(alpha = 0.55f), r * 0.25f, style = line)
            drawCircle(Ink.RedHi.copy(alpha = 0.36f), r * 0.54f, style = line)
            drawCircle(Ink.RedHi.copy(alpha = 0.20f), r * 0.84f, style = line)
            drawCircle(Brush.radialGradient(listOf(Ink.RedBright, Ink.Red), center, r * 0.18f), r * 0.18f)
        }
        if (icon != null) {
            Image(painterResource(icon), null, Modifier.size(u(12)), colorFilter = ColorFilter.tint(Color.White))
        } else {
            Box(Modifier.size(u(6)).background(Color.White, CircleShape))
        }
    }
}

/** A glowing red disc with an icon: the head of a status screen. */
@Composable
fun StatusDisc(icon: Int? = null, initials: String? = null, quiet: Boolean = false, modifier: Modifier = Modifier) {
    val d = u(41)
    Box(modifier.size(d * 1.5f), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val r = d.toPx() / 2
            if (quiet) {
                drawCircle(Ink.Tonal, r)
            } else {
                drawCircle(Brush.radialGradient(listOf(Color(0x52DC322C), Color.Transparent), center, r * 1.5f), r * 1.5f)
                drawCircle(Color(0x38BE2824), r * 1.24f)
                drawCircle(
                    Brush.radialGradient(
                        0f to Ink.RedBright, 0.45f to Color(0xFFC12A27), 1f to Ink.RedDeep,
                        center = Offset(center.x - r * 0.32f, center.y - r * 0.48f), radius = r * 1.5f,
                    ),
                    r,
                )
            }
        }
        if (initials != null) {
            Words(initials, 15.5, weight = FontWeight.SemiBold, lines = 1)
        } else if (icon != null) {
            Image(
                painterResource(icon), null, Modifier.size(u(21)),
                colorFilter = ColorFilter.tint(if (quiet) Ink.RedHi else Color.White),
            )
        }
    }
}

private val RedFill = Brush.linearGradient(listOf(Color(0xFFC62F2B), Color(0xFF8A1B1B)))

@Composable
private fun Modifier.press(onClick: () -> Unit): Modifier =
    clickable(remember { MutableInteractionSource() }, indication = null, onClick = onClick)

/** A round button with an icon. Red for the main action, dark for the other. */
@Composable
fun RoundAction(icon: Int, red: Boolean, label: String, onClick: () -> Unit) {
    Box(
        Modifier
            .size(u(36))
            .clip(CircleShape)
            .then(if (red) Modifier.background(RedFill) else Modifier.background(Ink.Tonal))
            .press(onClick),
        contentAlignment = Alignment.Center,
    ) {
        Image(
            painterResource(icon), label, Modifier.size(u(17)),
            colorFilter = ColorFilter.tint(if (red) Color.White else Ink.OnTonal),
        )
    }
}

/** A pill-shaped button with words. */
@Composable
fun Pill(text: String, red: Boolean, modifier: Modifier = Modifier, icon: Int? = null, onClick: () -> Unit) {
    Row(
        modifier
            .height(u(28))
            .clip(RoundedCornerShape(50))
            .then(if (red) Modifier.background(RedFill) else Modifier.background(Ink.Tonal))
            .press(onClick)
            .padding(horizontal = u(13)),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (icon != null) {
            Image(
                painterResource(icon), null, Modifier.size(u(13)),
                colorFilter = ColorFilter.tint(if (red) Color.White else Ink.OnTonal),
            )
            Spacer(Modifier.width(u(4.5)))
        }
        Words(text, 10, weight = FontWeight.SemiBold, color = if (red) Color.White else Ink.OnTonal, lines = 1)
    }
}

/** A small dark chip over the map. */
@Composable
fun MapChip(text: String, icon: Int, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Row(
        modifier
            .height(u(21))
            .clip(RoundedCornerShape(50))
            .background(Color(0xDB141416))
            .press(onClick)
            .padding(horizontal = u(8)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Image(painterResource(icon), null, Modifier.size(u(10)), colorFilter = ColorFilter.tint(Ink.RedHi))
        Spacer(Modifier.width(u(3)))
        Words(text, 8.5, weight = FontWeight.SemiBold, lines = 1)
    }
}

/** The wide red button that hugs the bottom edge of the round screen. [top] is where it starts. */
@Composable
fun BoxScope.EdgeButton(text: String, top: Number, icon: Int? = null, onClick: () -> Unit) {
    Box(Modifier.fillMaxSize().padding(u(4.5)).clip(CircleShape)) {
        Row(
            Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = u(15))
                .fillMaxWidth()
                .height(u(192 - 4.5 - top.toFloat()))
                .clip(RoundedCornerShape(topStart = u(20), topEnd = u(20)))
                .background(Brush.verticalGradient(listOf(Color(0xFFCF332E), Color(0xFF8A1B1B))))
                .press(onClick)
                .padding(top = u(9)),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.Center,
        ) {
            if (icon != null) {
                Image(painterResource(icon), null, Modifier.padding(top = u(1)).size(u(13.5)), colorFilter = ColorFilter.tint(Color.White))
                Spacer(Modifier.width(u(4.5)))
            }
            Words(text, 10.5, weight = FontWeight.SemiBold, lines = 1)
        }
    }
}

/** The two actions under a live request: call (red), open on the phone (dark). */
@Composable
fun BoxScope.CallAndPhone(top: Number, onCall: () -> Unit, onPhone: () -> Unit) {
    Row(
        Modifier.align(Alignment.TopCenter).offset(y = u(top)),
        horizontalArrangement = Arrangement.spacedBy(u(11)),
    ) {
        RoundAction(R.drawable.ic_call, red = true, label = word(R.string.call), onClick = onCall)
        RoundAction(R.drawable.ic_phone, red = false, label = word(R.string.open_on_phone), onClick = onPhone)
    }
}
