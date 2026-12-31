plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "app.awen.reader"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "app.awen.reader"
        minSdk = 31
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
    }

    buildFeatures {
        compose = true
    }

    // Robolectric needs the merged manifest and the resources.
    testOptions.unitTests.isIncludeAndroidResources = true

    lint {
        warningsAsErrors = true
        // New library versions must not turn an unrelated PR red.
        disable += setOf("AndroidGradlePluginVersion", "GradleDependency", "NewerVersionAvailable", "OldTargetApi")
    }
}

kotlin {
    jvmToolchain(17)
}

// Robolectric would download Android itself while the tests run. Gradle fetches it instead,
// so that the tests need no network.
val robolectricAndroid = configurations.create("robolectricAndroid") { isTransitive = false }
val robolectricAndroidDir = layout.buildDirectory.dir("robolectric-android")
val copyRobolectricAndroid = tasks.register<Sync>("copyRobolectricAndroid") {
    from(robolectricAndroid)
    into(robolectricAndroidDir)
}

tasks.withType<Test>().configureEach {
    // An input and not only a dependency, so that another Android jar runs the tests again.
    inputs.files(copyRobolectricAndroid).withPathSensitivity(PathSensitivity.NAME_ONLY)
    systemProperty("robolectric.offline", "true")
    systemProperty("robolectric.dependency.dir", robolectricAndroidDir.get().asFile.path)
}

dependencies {
    implementation(project(":core"))
    implementation(platform(libs.compose.bom))
    implementation(libs.activity.compose)
    implementation(libs.compose.material3)
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.session)
    testImplementation(libs.junit)
    testImplementation(libs.compose.ui.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.media3.test.utils.robolectric)
    robolectricAndroid(libs.robolectric.android.all)
}
