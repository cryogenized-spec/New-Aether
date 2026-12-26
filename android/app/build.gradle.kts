plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.chaquo.python")
}

val backendUrlProp: String = (project.findProperty("AETHER_BACKEND_URL") as String?)
    ?.trim()
    ?.trimEnd('/')
    ?: ""

android {
    namespace = "com.aetherdeck.assistant"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.aetherdeck.assistant"
        minSdk = 28
        targetSdk = 35
        versionCode = 2
        versionName = "1.0.1-redmi15-arm64"

        // Lean single-architecture bundle strictly for Xiaomi Redmi 15 4G (Snapdragon 685, 64-bit arm64-v8a)
        ndk {
            abiFilters += listOf("arm64-v8a")
        }

        buildConfigField("String", "AETHER_BACKEND_URL", "\"$backendUrlProp\"")
        buildConfigField("String", "TARGET_ABI", "\"arm64-v8a\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources {
            excludes += setOf(
                "/META-INF/{AL2.0,LGPL2.1}",
                "META-INF/DEPENDENCIES"
            )
        }
    }
}

chaquopy {
    defaultConfig {
        version = "3.12"
        pip {
            // Lean on-device utility & document stack compiled strictly for arm64-v8a
            install("pillow")
            install("fpdf2")
            install("openpyxl")
            install("qrcode")
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.material:material:1.12.0")
}
