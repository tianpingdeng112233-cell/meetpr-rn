package com.meetpr.barpath

data class MobileFrame(val time: Double, val valid: Boolean, val x: Double, val y: Double, val velocity: Double)

data class AndroidRep(
    val start: Double, val bottom: Double, val top: Double, val end: Double,
    val meanThreshold: Double?, val thresholdStart: Double?, val thresholdEnd: Double?,
    val confidence: String, val confidenceScore: Double, val confidenceReasons: List<String>,
    val concentricAdjustment: Adjustment?, val meanSpeed: Double, val travelCm: Double, val reason: String?
)

data class IOSRep(
    val start: Double, val bottom: Double, val top: Double, val end: Double,
    val meanThreshold: Double?, val thresholdStart: Double?, val thresholdEnd: Double?,
    val confidence: String, val confidenceScore: Double, val confidenceReasons: List<String>,
    val concentricAdjustment: Adjustment?, val mean: Double, val travelCM: Double, val doubts: List<String>
)

data class AndroidMeasurement(
    val engineVersion: String, val metricVersion: String, val sameVideoOnly: Boolean, val reason: String?,
    val requiresReview: Boolean, val frames: List<MobileFrame>, val count: RepCount, val scale: Scale,
    val velocityLossPctThreshold: Double?, val reps: List<AndroidRep>
)

data class IOSMeasurement(
    val engineVersion: String, val metricVersion: String, val sameVideoOnly: Boolean, val doubts: List<String>,
    val requiresReview: Boolean, val frames: List<MobileFrame>, val count: RepCount, val scale: Scale,
    val velocityLossPctThreshold: Double?, val reps: List<IOSRep>
)

// mobileFrames
private fun Measurement.mobileFrames() = frames.map {
    if (it.valid && it.x?.isFinite() == true && it.y?.isFinite() == true && it.velocity?.isFinite() == true) {
        MobileFrame(it.time, true, it.x, it.y, it.velocity)
    } else MobileFrame(it.time, false, 0.0, 0.0, 0.0)
}

// toAndroid.reason
private fun reason(list: List<String>) = when (val first = list.firstOrNull()) {
    "oblique" -> "angle"
    "unstable" -> "shake"
    else -> first
}

// toAndroid / mobileRep
fun Measurement.toAndroid() = AndroidMeasurement(
    engineVersion, metricVersion, true, reason(doubts), requiresReview, mobileFrames(), count, diagnostics.scale,
    velocityLossPctThreshold, reps.map { r ->
        AndroidRep(r.start, r.bottom, r.top, r.end, r.meanThreshold, r.thresholdStart, r.thresholdEnd,
            r.confidence, r.confidenceScore, r.confidenceReasons, r.concentricAdjustment, r.mean, r.travelCM, reason(r.doubts))
    }
)

// toIOS / mobileRep
fun Measurement.toIOS() = IOSMeasurement(
    engineVersion, metricVersion, true, doubts, requiresReview, mobileFrames(), count, diagnostics.scale,
    velocityLossPctThreshold, reps.map { r ->
        IOSRep(r.start, r.bottom, r.top, r.end, r.meanThreshold, r.thresholdStart, r.thresholdEnd,
            r.confidence, r.confidenceScore, r.confidenceReasons, r.concentricAdjustment, r.mean, r.travelCM, r.doubts)
    }
)
