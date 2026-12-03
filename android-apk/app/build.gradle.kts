plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val targetAppUrl: String = (project.findProperty("APP_URL") as String?)
    ?: System.getenv("APP_URL")
    ?: "https://www.banricana.site"

val appVersionCode: Int = ((project.findProperty("VERSION_CODE") as String?)
    ?: System.getenv("VERSION_CODE")
    ?: "1").toIntOrNull() ?: 1

val appVersionName: String = (project.findProperty("VERSION_NAME") as String?)
    ?: System.getenv("VERSION_NAME")
    ?: "1.0.0"

android {
    namespace = "site.banricana.zeostream"
    compileSdk = 35

    defaultConfig {
        applicationId = "site.banricana.zeostream"
        minSdk = 24
        targetSdk = 35
        versionCode = appVersionCode
        versionName = appVersionName
        buildConfigField("String", "APP_URL", "\"$targetAppUrl\"")
    }

    signingConfigs {
        create("release") {
            val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (!keystorePath.isNullOrBlank() && file(keystorePath).exists()) {
                val resolvedStorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: "zeostream123"
                val resolvedKeyAlias = System.getenv("ANDROID_KEY_ALIAS")
                    ?: System.getenv("ANDROID_KEYSTORE_ALIAS")
                    ?: "zeostream"
                val resolvedKeyPassword = System.getenv("ANDROID_KEY_PASSWORD")
                    ?: resolvedStorePassword
                storeFile = file(keystorePath)
                storePassword = resolvedStorePassword
                keyAlias = resolvedKeyAlias
                keyPassword = resolvedKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            val releaseSigning = signingConfigs.getByName("release")
            if (releaseSigning.storeFile != null) {
                signingConfig = releaseSigning
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.browser:browser:1.8.0")
}
