package com.meetpr.barpath

data class Measurement(
    val engineVersion: String, val metricVersion: String, val sameVideoOnly: Boolean,
    val reps: List<Repetition>, val count: RepCount, val frames: List<MotionFrame>,
    val doubts: List<String>, val requiresReview: Boolean, val velocityLossPct: Double?,
    val velocityLossSupport: String?, val velocityLossPctThreshold: Double?, val diagnostics: Diagnostics
)

data class RepCount(val detected: Int, val expected: Int?, val used: Int, val matches: Boolean, val constrained: Boolean)

data class Repetition(
    val start: Double, val bottom: Double, val top: Double, val end: Double,
    val mean: Double, val travelCM: Double, val meanThreshold: Double?,
    val thresholdStart: Double?, val thresholdEnd: Double?, val confidence: String,
    val confidenceScore: Double, val confidenceReasons: List<String>, val order: String,
    val concentricAdjustment: Adjustment?, val lockoutTailTrimmed: Boolean?,
    val lockoutTailSeconds: Double?, val doubts: List<String>
)

data class MotionFrame(val time: Double, val valid: Boolean, val x: Double?, val y: Double?, val velocity: Double?)
data class Scale(
    val userRadiusPx: Double, val usedRadiusPx: Double, val policy: String,
    val rimRadiusPx: Double?, val rimSpread: Double?, val rimSupportFrames: Int
)
data class Seed(
    val inputX: Double, val inputY: Double, val inputRadius: Double, val usedX: Double, val usedY: Double,
    val usedRadius: Double, val snapped: Boolean, val shiftRatio: Double, val radiusRatio: Double
)
data class IndexedAdjustment(
    val index: Int, val startSeconds: Double, val endSeconds: Double, val startCM: Double, val endCM: Double
)
data class LockoutTail(val index: Int, val seconds: Double)
data class Diagnostics(
    val faceMotionPairs: Int, val unobservedIntervals: Int, val inputSamples: Int, val timedSamples: Int,
    val usableTimingSamples: Int, val timingInvalidFrames: Int, val timingErrors: List<TimingError>,
    val validSamples: Int, val usedSamples: Int, val droppedFrames: Int, val dropRate: Double, val trackingGapFrames: Int,
    val dtMedian: Double, val dtP05: Double, val dtP95: Double, val nominalFps: Double, val isVFR: Boolean,
    val sigmaY: Double, val sigmaV: Double, val vOn: Double, val vOff: Double, val sgWindowSeconds: Double,
    val sgNEquivalent: Double, val sgPolyOrder: Int, val sgNoiseGain: Double, val qMin: Double, val metersPerPixel: Double,
    val deltaM: Double, val repOrder: String, val concentricAdjustments: List<IndexedAdjustment>,
    val lockoutTails: List<LockoutTail>, val rejectedCandidates: List<Map<String, Any>>, val scale: Scale,
    val seedTime: Double, val lift: String, val seed: Seed, val orderConflict: Boolean
)
