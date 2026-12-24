plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

android {
    namespace = "com.zhcreative.ffsensitive.admin"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.zhcreative.ffsensi.admin"
        minSdk = 24
        targetSdk = 35
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
    }
    signingConfigs {
        create("ffs") {
            // The key is never in the repo. GitHub Actions restores it from the FFS_KEY secret.
            val ks = System.getenv("FFS_KEYSTORE")
            if (!ks.isNullOrBlank()) {
                storeFile = file(ks)
                storePassword = System.getenv("FFS_KEY_PASS")
                keyAlias = "ffs"
                keyPassword = System.getenv("FFS_KEY_PASS")
                storeType = "PKCS12"
            }
        }
    }
    buildTypes {
        debug { }
        release { isMinifyEnabled = false; signingConfig = if (System.getenv("FFS_KEYSTORE").isNullOrBlank()) signingConfigs.getByName("debug") else signingConfigs.getByName("ffs") }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.biometric:biometric:1.1.0")
}
