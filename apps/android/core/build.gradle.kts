plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation(libs.serialization.json)
    testImplementation(kotlin("test"))
}

// The cases are shared with any other app built from the specification.
val sharedCases = rootProject.layout.projectDirectory.dir("../../docs/spec/cases")

tasks.test {
    useJUnitPlatform()
    inputs.dir(sharedCases).withPathSensitivity(PathSensitivity.RELATIVE)
    systemProperty("awen.spec.cases", sharedCases.asFile.path)
}
