// The Sanad RSA watch app for Wear OS. A plain Android project, kept apart
// from the Flutter app's own Gradle build (../android) so neither can break
// the other. Versions match that build: AGP 8.9.1, Kotlin 2.3.0.
plugins {
    id("com.android.application") version "8.9.1" apply false
    id("org.jetbrains.kotlin.android") version "2.3.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.3.0" apply false
}
