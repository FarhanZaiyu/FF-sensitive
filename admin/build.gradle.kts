plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

android {
    namespace = "com.zhcreative.ffsensitive.admin"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.zhcreative.ffsensitive.admin"
        minSdk = 24
        targetSdk = 35
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
    }
    signingConfigs {
        create("ffs") {
            storeFile = rootProject.file("signing/ffs.p12")
            storePassword = "ffsensitive"
            keyAlias = "ffs"
            keyPassword = "ffsensitive"
            storeType = "PKCS12"
        }
    }
    buildTypes {
        debug { signingConfig = signingConfigs.getByName("ffs") }
        release { isMinifyEnabled = false; signingConfig = signingConfigs.getByName("ffs") }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.biometric:biometric:1.1.0")
}
