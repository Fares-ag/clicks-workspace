import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// The watch app shares the phone app's signing key and Maps key: both live
// in ../android (key.properties, local.properties), outside git.
fun props(path: String): Properties = Properties().also { p ->
    val f = rootProject.file(path)
    if (f.exists()) f.reader(Charsets.UTF_8).use { p.load(it) }
}
val phoneLocal = props("../android/local.properties")
val keyPropertiesFile = rootProject.file("../android/key.properties")
val keyProperties = props("../android/key.properties")

val mapsApiKey: String =
    phoneLocal.getProperty("GOOGLE_MAPS_API_KEY")?.takeIf { it.isNotBlank() }
        ?: System.getenv("GOOGLE_MAPS_API_KEY").orEmpty()

// Fail closed, as the phone build does: a release must carry the upload key.
if (!keyPropertiesFile.exists()) {
    val releaseRequested = gradle.startParameter.taskNames.any { it.contains("Release", ignoreCase = true) }
    if (releaseRequested) {
        throw GradleException(
            "android/key.properties missing - refusing to build a release watch app without the upload keystore"
        )
    }
}

android {
    namespace = "com.roya.clicks_user.watch"
    compileSdk = 36

    defaultConfig {
        // The same id as the phone app: the watch and the phone can only talk
        // (Wearable Data Layer) when the id and the signing key both match.
        applicationId = "com.roya.clicks_user"
        minSdk = 30 // Wear OS 3
        targetSdk = 35 // Google Play requires 35 for Wear OS since 31 Aug 2026
        // Google Play wants a number no other upload of this app has used,
        // phone or watch. Watch builds count up from one million.
        versionCode = 1_000_003
        versionName = "1.0.2"

        manifestPlaceholders["GOOGLE_MAPS_API_KEY"] = mapsApiKey
        // Without a key the confirm screen keeps its drawn map.
        buildConfigField("boolean", "HAS_MAPS_KEY", mapsApiKey.isNotBlank().toString())
    }

    signingConfigs {
        if (keyPropertiesFile.exists()) {
            create("release") {
                keyAlias = keyProperties["keyAlias"] as String
                keyPassword = keyProperties["keyPassword"] as String
                storeFile = rootProject.file("../android/app/" + (keyProperties["storeFile"] as String))
                storePassword = keyProperties["storePassword"] as String
            }
        }
    }

    buildTypes {
        debug {
            // -PshrunkDebug: the test build, shrunk the way the store build
            // is, so the whole flow can be tried on it against a test server.
            if (providers.gradleProperty("shrunkDebug").isPresent) {
                isMinifyEnabled = true
                isShrinkResources = true
                proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            }
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = if (keyPropertiesFile.exists()) signingConfigs.getByName("release") else null
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.01.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.wear.compose:compose-foundation:1.4.1")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.core:core-ktx:1.15.0")
    // The Maps library brings an old Fragment, which breaks the permission prompt.
    implementation("androidx.fragment:fragment-ktx:1.8.5")

    // The link to the phone, the watch's own location, and the map.
    implementation("com.google.android.gms:play-services-wearable:19.0.0")
    implementation("com.google.android.gms:play-services-location:21.3.0")
    implementation("com.google.android.gms:play-services-maps:19.0.0")
    implementation("androidx.wear:wear-remote-interactions:1.1.0")
    implementation("androidx.wear:wear-ongoing:1.0.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.9.0")

    // The tile.
    implementation("androidx.wear.tiles:tiles:1.4.1")
    implementation("androidx.wear.protolayout:protolayout:1.2.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-guava:1.9.0")
    implementation("com.google.guava:guava:33.3.1-android")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
