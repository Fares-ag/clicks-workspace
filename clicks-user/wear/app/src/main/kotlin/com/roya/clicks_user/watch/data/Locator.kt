package com.roya.clicks_user.watch.data

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.LocationManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Locale
import kotlin.coroutines.resume

/**
 * The watch's own location. Wear OS answers from the watch's GPS when it has
 * one and a fix, and from the paired phone otherwise; the app asks the same
 * way in both cases.
 */
class Locator(private val context: Context) {

    fun permitted(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    fun switchedOn(): Boolean {
        val manager = context.getSystemService(LocationManager::class.java) ?: return true
        return manager.isLocationEnabled
    }

    /** A fresh reading within twelve seconds (the phone app's limit), else the last one known, else null. */
    @SuppressLint("MissingPermission")
    suspend fun fix(): Fix? {
        if (!permitted()) return null
        val client = LocationServices.getFusedLocationProviderClient(context)
        val cancel = CancellationTokenSource()
        val fresh = try {
            withTimeoutOrNull(12000) {
                client.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cancel.token).await()
            }
        } catch (_: Exception) {
            null
        } finally {
            cancel.cancel()
        }
        val location = fresh ?: try {
            withTimeoutOrNull(3000) { client.lastLocation.await() }
        } catch (_: Exception) {
            null
        } ?: return null
        return Fix(location.latitude, location.longitude, location.accuracy, location.time)
    }

    /** "Al Sadd, Doha" for a point, in the given language. Null when the watch cannot name it. */
    suspend fun placeName(fix: Fix, language: String): String? = withTimeoutOrNull(5000) {
        if (!Geocoder.isPresent()) return@withTimeoutOrNull null
        val geocoder = Geocoder(context, Locale.forLanguageTag(language.ifEmpty { "en" }))
        try {
            val address = if (Build.VERSION.SDK_INT >= 33) {
                suspendCancellableCoroutine { done ->
                    geocoder.getFromLocation(fix.latitude, fix.longitude, 1, object : Geocoder.GeocodeListener {
                        override fun onGeocode(found: MutableList<android.location.Address>) {
                            if (done.isActive) done.resume(found.firstOrNull())
                        }

                        override fun onError(message: String?) {
                            if (done.isActive) done.resume(null)
                        }
                    })
                }
            } else {
                withContext(Dispatchers.IO) {
                    @Suppress("DEPRECATION")
                    geocoder.getFromLocation(fix.latitude, fix.longitude, 1)?.firstOrNull()
                }
            } ?: return@withTimeoutOrNull null
            // A place with no street or district name comes back as a Plus Code ("8FGQ+V4P"): leave it out.
            val area = listOf(address.subLocality, address.thoroughfare, address.featureName)
                .firstOrNull { !it.isNullOrBlank() && !PLUS_CODE.matches(it) }
            val city = address.locality ?: address.adminArea
            listOfNotNull(area?.takeIf { it.isNotBlank() && it != city }, city?.takeIf { it.isNotBlank() })
                .joinToString(if (language == "ar") "، " else ", ")
                .takeIf { it.isNotBlank() }
        } catch (_: Exception) {
            null
        }
    }

    private companion object {
        val PLUS_CODE = Regex("^[23456789CFGHJMPQRVWX]{2,8}\\+[23456789CFGHJMPQRVWX]*([ ,].*)?$", RegexOption.IGNORE_CASE)
    }
}
