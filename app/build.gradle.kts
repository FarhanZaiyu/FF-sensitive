plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

android {
    namespace = "com.zhcreative.ffsensitive"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.zhcreative.ffsensitive"
        minSdk = 24
        targetSdk = 35
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
        // AdMob: Google's official TEST ids. Replace with your own AdMob app id / banner id before publishing.
        manifestPlaceholders["admobAppId"] = "ca-app-pub-3940256099942544~3347511713"
        buildConfigField("String", "BANNER_ID", "\"ca-app-pub-3940256099942544/6300978111\"")
        buildConfigField("String", "CONFIG_URL", "\"https://ff-sensitive.zhsurprise.workers.dev/config\"")
    }

    buildFeatures { buildConfig = true }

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
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("ffs")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.gms:play-services-ads:23.6.0")
}
