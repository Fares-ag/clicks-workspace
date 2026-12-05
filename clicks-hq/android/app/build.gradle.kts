import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "qa.qtree.hq"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        // flutter_local_notifications needs newer Java date classes on old phones.
        isCoreLibraryDesugaringEnabled = true
    }

    defaultConfig {
        applicationId = "qa.qtree.hq"
        // Firebase messaging and the fingerprint prompt need Android 6 or later.
        minSdk = maxOf(flutter.minSdkVersion, 23)
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        // Google Maps key, from android/maps.properties (MAPS_API_KEY=..., not in git).
        // Kept out of local.properties, which Flutter rewrites on every build.
        // Without it the app draws its own plain map (build without MAPS_ENABLED).
        val maps = Properties().apply {
            for (name in listOf("local.properties", "maps.properties")) {
                val f = rootProject.file(name)
                if (f.exists()) f.inputStream().use { load(it) }
            }
        }
        val mapsKey = maps.getProperty("MAPS_API_KEY", "").trim()
        if (mapsKey.isEmpty()) logger.warn("QTree HQ: no MAPS_API_KEY in android/maps.properties; Google Maps will not load.")
        manifestPlaceholders["mapsApiKey"] = mapsKey
    }

    buildTypes {
        release {
            // TODO: Add your own signing config for the release build.
            // Signing with the debug keys for now, so `flutter run --release` works.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}
