import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
    // Triple-T Gradle Play Publisher — uploads AABs directly to Google Play
    id("com.github.triplet.play") version "3.10.1"
}

// Apply Google Services only when google-services.json is present (graceful degrade).
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
}

// Read Google Maps API key from local.properties
val localPropertiesFile = rootProject.file("local.properties")
val localProperties = Properties()
if (localPropertiesFile.exists()) {
    localPropertiesFile.reader(Charsets.UTF_8).use { localProperties.load(it) }
}
// local.properties first, then the environment: the release script and CI
// pass the key that way. Without this the native map got an empty key
// whenever local.properties did not carry it, and showed a blank grid.
val mapsApiKey: String =
    localProperties.getProperty("GOOGLE_MAPS_API_KEY")?.takeIf { it.isNotBlank() }
        ?: System.getenv("GOOGLE_MAPS_API_KEY").orEmpty()

// Read signing config from key.properties
val keyPropertiesFile = rootProject.file("key.properties")
val keyProperties = Properties()
if (keyPropertiesFile.exists()) {
    keyPropertiesFile.reader(Charsets.UTF_8).use { keyProperties.load(it) }
}

// Fail closed: release artifacts must be signed with the upload keystore. Without
// key.properties Gradle would otherwise fall back to the public Android debug key.
if (!keyPropertiesFile.exists()) {
    val releaseRequested = gradle.startParameter.taskNames.any { taskName ->
        taskName.contains("Release", ignoreCase = true)
    }
    if (releaseRequested) {
        throw GradleException(
            "android/key.properties missing - refusing to build a release artifact without the upload keystore"
        )
    }
}

android {
    namespace = "com.roya.clicks_user"
    compileSdk = maxOf(flutter.compileSdkVersion, 37)
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }

    kotlin {
        compilerOptions {
            jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_11
        }
    }

    signingConfigs {
        if (keyPropertiesFile.exists()) {
            create("release") {
                keyAlias = keyProperties["keyAlias"] as String
                keyPassword = keyProperties["keyPassword"] as String
                storeFile = file(keyProperties["storeFile"] as String)
                storePassword = keyProperties["storePassword"] as String
            }
        }
    }

    defaultConfig {
        applicationId = "com.roya.clicks_user"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName

        manifestPlaceholders["GOOGLE_MAPS_API_KEY"] = mapsApiKey
    }

    buildTypes {
        release {
            signingConfig = if (keyPropertiesFile.exists()) {
                signingConfigs.getByName("release")
            } else {
                null
            }
        }
    }
}

flutter {
    source = "../.."
}

play {
    serviceAccountCredentials.set(file("../../play-service-account.json"))
    track.set("alpha") // change to "alpha", "beta", or "production" when ready
    defaultToAppBundles.set(true)
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
    // The link to the watch (WatchBridge.kt, WatchRelayService.kt).
    implementation("com.google.android.gms:play-services-wearable:19.0.0")
}

// shared_preferences_android pulls androidx.datastore 1.1.7, whose
// libdatastore_shared_counter.so fails Google Play's 16 KB page-size check.
// Force 1.2.1+ which ships a rebuilt native lib (see androidx/datastore 1.2.1).
configurations.configureEach {
    resolutionStrategy.eachDependency {
        if (requested.group == "androidx.datastore") {
            useVersion("1.2.1")
            because("Fix 16KB page-size alignment for libdatastore_shared_counter.so")
        }
    }
}
