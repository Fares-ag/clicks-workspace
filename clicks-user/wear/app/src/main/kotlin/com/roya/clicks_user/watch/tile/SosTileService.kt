package com.roya.clicks_user.watch.tile

import android.content.Context
import android.content.res.Configuration
import androidx.wear.protolayout.ActionBuilders
import androidx.wear.protolayout.ColorBuilders.argb
import androidx.wear.protolayout.DimensionBuilders.dp
import androidx.wear.protolayout.DimensionBuilders.expand
import androidx.wear.protolayout.DimensionBuilders.sp
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.protolayout.LayoutElementBuilders.Box
import androidx.wear.protolayout.LayoutElementBuilders.Column
import androidx.wear.protolayout.LayoutElementBuilders.FontStyle
import androidx.wear.protolayout.LayoutElementBuilders.LayoutElement
import androidx.wear.protolayout.LayoutElementBuilders.Spacer
import androidx.wear.protolayout.LayoutElementBuilders.Text
import androidx.wear.protolayout.ModifiersBuilders.Background
import androidx.wear.protolayout.ModifiersBuilders.Clickable
import androidx.wear.protolayout.ModifiersBuilders.Corner
import androidx.wear.protolayout.ModifiersBuilders.Modifiers
import androidx.wear.protolayout.ResourceBuilders
import androidx.wear.protolayout.TimelineBuilders
import androidx.wear.tiles.RequestBuilders
import androidx.wear.tiles.TileBuilders
import androidx.wear.tiles.TileService
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.roya.clicks_user.watch.R
import com.roya.clicks_user.watch.data.Phase
import com.roya.clicks_user.watch.data.WatchState
import com.roya.clicks_user.watch.ui.digits
import java.util.Locale

/**
 * The tile, one swipe from the watch face. With nothing running it is the SOS
 * button; a tile can only be tapped, so the tap opens the app, where the
 * button must be held. During a request it shows where the request stands,
 * as the app last heard it.
 */
class SosTileService : TileService() {

    override fun onTileRequest(requestParams: RequestBuilders.TileRequest): ListenableFuture<TileBuilders.Tile> {
        val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val language = getSharedPreferences("sanad_session", Context.MODE_PRIVATE)
            .getString("language", "").orEmpty().ifEmpty { Locale.getDefault().language }
        val words = createConfigurationContext(
            Configuration(resources.configuration).apply { setLocale(Locale.forLanguageTag(if (language == "ar") "ar" else "en")) }
        ).resources

        val fresh = System.currentTimeMillis() - prefs.getLong("at", 0) < STALE_MS
        val phase = if (fresh) Phase.of(prefs.getString("phase", "idle")) else Phase.IDLE
        val eta = prefs.getInt("eta", 0)

        val layout = if (!phase.live) {
            column(
                text(words.getString(R.string.brand), 12f, MUTED),
                gap(8f),
                sosDisc(),
                gap(8f),
                text(words.getString(R.string.tap_for_help), 13f, LABEL),
            )
        } else {
            val title = when (phase) {
                Phase.FINDING -> words.getString(R.string.finding_title)
                Phase.FEE_DUE -> words.getString(R.string.pay_title)
                Phase.ASSIGNED -> words.getString(R.string.your_technician)
                Phase.EN_ROUTE -> words.getString(R.string.on_the_way)
                Phase.ARRIVED -> words.getString(R.string.arrived)
                Phase.ON_HOLD -> words.getString(R.string.on_hold_title)
                else -> words.getString(R.string.in_progress_title)
            }
            val parts = mutableListOf<LayoutElement>(text(words.getString(R.string.brand), 12f, MUTED), gap(6f))
            if (phase == Phase.EN_ROUTE && eta > 0) {
                parts += text("${digits(eta, language)} ${words.getString(R.string.min)}", 34f, WHITE, bold = true)
                parts += gap(2f)
            }
            parts += text(title, 15f, WHITE, bold = phase != Phase.EN_ROUTE || eta <= 0)
            column(*parts.toTypedArray())
        }

        val root = Box.Builder()
            .setWidth(expand()).setHeight(expand())
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
            .setModifiers(Modifiers.Builder().setClickable(openApp()).build())
            .addContent(layout)
            .build()

        return Futures.immediateFuture(
            TileBuilders.Tile.Builder()
                .setResourcesVersion("1")
                .setFreshnessIntervalMillis(if (phase.live) 60_000 else 0)
                .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(root))
                .build()
        )
    }

    override fun onTileResourcesRequest(requestParams: RequestBuilders.ResourcesRequest): ListenableFuture<ResourceBuilders.Resources> =
        Futures.immediateFuture(ResourceBuilders.Resources.Builder().setVersion("1").build())

    private fun openApp(): Clickable = Clickable.Builder()
        .setId("open")
        .setOnClick(
            ActionBuilders.LaunchAction.Builder()
                .setAndroidActivity(
                    ActionBuilders.AndroidActivity.Builder()
                        .setPackageName(packageName)
                        .setClassName("com.roya.clicks_user.watch.MainActivity")
                        .build()
                )
                .build()
        )
        .build()

    private fun text(value: String, size: Float, color: Int, bold: Boolean = false): LayoutElement =
        Text.Builder()
            .setText(value)
            .setMaxLines(2)
            .setFontStyle(
                FontStyle.Builder()
                    .setSize(sp(size))
                    .setColor(argb(color))
                    .setWeight(if (bold) LayoutElementBuilders.FONT_WEIGHT_BOLD else LayoutElementBuilders.FONT_WEIGHT_MEDIUM)
                    .build()
            )
            .build()

    private fun gap(height: Float): LayoutElement = Spacer.Builder().setHeight(dp(height)).build()

    private fun column(vararg parts: LayoutElement): LayoutElement =
        Column.Builder()
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .apply { parts.forEach { addContent(it) } }
            .build()

    /** The red SOS disc with its soft ring. */
    private fun sosDisc(): LayoutElement {
        fun disc(size: Float, color: Int, content: LayoutElement?): Box = Box.Builder()
            .setWidth(dp(size)).setHeight(dp(size))
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
            .setModifiers(
                Modifiers.Builder()
                    .setBackground(
                        Background.Builder().setColor(argb(color)).setCorner(Corner.Builder().setRadius(dp(size / 2)).build()).build()
                    )
                    .build()
            )
            .apply { if (content != null) addContent(content) }
            .build()
        return disc(96f, RING, disc(78f, RED, text("SOS", 26f, WHITE, bold = true)))
    }

    companion object {
        private const val PREFS = "sanad_tile"
        private const val STALE_MS = 3 * 60 * 1000L
        private const val WHITE = 0xFFFFFFFF.toInt()
        private const val MUTED = 0xFFCFC3C0.toInt()
        private const val LABEL = 0xFFF3E6E3.toInt()
        private const val RED = 0xFFC12A27.toInt()
        private const val RING = 0xFF4A1512.toInt()

        /** Called by the app with each answer from the server, so the tile shows the same. */
        fun remember(context: Context, state: WatchState) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val changed = prefs.getString("phase", "") != state.phase.wire || prefs.getInt("eta", 0) != (state.etaMinutes ?: 0)
            prefs.edit()
                .putString("phase", state.phase.wire)
                .putInt("eta", state.etaMinutes ?: 0)
                .putLong("at", System.currentTimeMillis())
                .apply()
            if (changed) {
                try {
                    getUpdater(context).requestUpdate(SosTileService::class.java)
                } catch (_: Exception) {
                }
            }
        }
    }
}
