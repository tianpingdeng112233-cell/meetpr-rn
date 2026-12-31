package com.meetpr.barpath

import kotlin.math.*
import java.util.concurrent.CancellationException

data class Circle(val time: Double, val x: Double, val y: Double, val radius: Double)
// suggestCircle only. The confirmed Circle passed to measure has no aspect.
data class SuggestedCircle(val time: Double, val x: Double, val y: Double, val radius: Double, val aspect: Double)
data class Request(
    val startSeconds: Double, val endSeconds: Double, val circle: Circle?, val diameterM: Double,
    val lift: String, val expectedReps: Int? = null
)
/** The caller must not modify [times] during measure or suggestCircle. */
class Source(
    val width: Int, val height: Int, val times: DoubleArray,
    val compressed: Boolean = false, val cameraUnstable: Boolean = false
)
class MeasurementError internal constructor(val code: String) : Exception(code)
internal class Controls(val cancelled: () -> Boolean = { false }, val progress: (Double) -> Unit = {}) {
    // checkCancelled
    fun check() {
        if (cancelled() || Thread.currentThread().isInterrupted) throw CancellationException("CANCELLED")
    }

    // fail
    fun reject(code: String): Nothing {
        check()
        throw MeasurementError(code)
    }

    // frameAt / checkFrame
    fun frameAt(source: Source, frame: (Int) -> ByteArray, index: Int): ByteArray {
        check()
        val gray = frame(index)
        check()
        if (gray.size.toLong() != source.width.toLong() * source.height) reject("BAD_FRAME")
        return gray
    }
}

data class TimingError(val index: Int, val reason: String)
internal class Timeline(val indices: List<Int>, val errors: List<TimingError>)
internal class Plan(
    val source: Source, val request: Request, val controls: Controls, val clock: Timeline,
    val cx: Double, val cy: Double, val r: Double, val seed: Int
) {
    val times = DoubleArray(clock.indices.size) { source.times[clock.indices[it]] }
}

internal data class Sample(
    val time: Double, val valid: Boolean = false, val x: Double? = null, val y: Double? = null,
    val r: Double? = null, val rimRadiusPx: Double? = null, val gamma: Double = 0.0,
    val partialCircle: Boolean = false, val gammaAnchor: Double = 0.0
)
internal data class Tracked(
    val samples: List<Sample>, val dark: IntArray, val offAxisDeg: Double?, val trackLost: Boolean,
    val compressed: Boolean, val cameraUnstable: Boolean
)

// median / sortedCopy
internal fun median(a: DoubleArray): Double {
    if (a.isEmpty()) return Double.NaN
    val s = a.sortedArray()
    val i = s.size / 2
    return if (s.size % 2 == 1) s[i] else .5 * (s[i-1] + s[i])
}

// timeline
internal fun timeline(s: Source, start: Double, end: Double, c: Controls): Timeline {
    c.check()
    if (s.width < 8 || s.height < 8 || s.times.isEmpty()) c.reject("BAD_SOURCE")
    if (!start.isFinite() || !end.isFinite() || start < 0 || start >= end) c.reject("BAD_TRIM")
    val indices = mutableListOf<Int>()
    val errors = mutableListOf<TimingError>()
    var last = Double.NEGATIVE_INFINITY
    for ((i, t) in s.times.withIndex()) {
        if (i % 256 == 0) c.check()
        when {
            !t.isFinite() -> errors.add(TimingError(i, "NON_FINITE_PTS"))
            t < start || t > end -> continue
            t - last <= 1e-4 -> errors.add(TimingError(i, "NON_MONOTONIC_PTS"))
            else -> { indices.add(i); last = t }
        }
    }
    if (indices.isEmpty()) c.reject("EMPTY_TRIM")
    return Timeline(indices, errors)
}

// prepare / calibration / calibrate (vertical diameter only)
internal fun prepare(s: Source, req: Request, c: Controls): Plan {
    val clock = timeline(s, req.startSeconds, req.endSeconds, c)
    val circle = req.circle ?: c.reject("BAD_CIRCLE")
    val (time, x, y, radius) = circle
    if (x !in 0.0..1.0 || y !in 0.0..1.0 || time !in req.startSeconds..req.endSeconds ||
        !(radius > 0 && radius <= .5)) c.reject("BAD_CIRCLE")
    if (req.diameterM !in .15.. .50) c.reject("BAD_DIAMETER")
    val cx = x*s.width
    val cy = y*s.height
    val r = radius*s.width
    if (r <= 3 || cy-r < 0 || cy+r > s.height) c.reject("BAD_CIRCLE")
    if (req.lift !in listOf("squat", "bench", "deadlift")) c.reject("BAD_LIFT")
    if (req.expectedReps != null && req.expectedReps <= 0) c.reject("BAD_COUNT")
    val indices = clock.indices
    var seed = 0
    val dt = DoubleArray(indices.size - 1) { i ->
        if (i % 256 == 0) c.check()
        val t = s.times[indices[i+1]]
        if (abs(t-time) < abs(s.times[indices[seed]]-time)) seed = i+1
        t - s.times[indices[i]]
    }
    val halfGap = max(WINDOW_SECONDS/4, if (dt.isEmpty()) 0.0 else 2*median(dt))
    if (abs(s.times[indices[seed]]-time) > halfGap + CLOCK_EPS_S) c.reject("SEED_TIME_GAP")
    return Plan(s, req, c, clock, cx, cy, r, seed)
}

// Uint8Array
internal fun ByteArray.gray(i: Int) = (this[i].toInt() and 255).toDouble()

// darkFrame
private fun darkFrame(gray: ByteArray): Int {
    var bright = 0
    var count = 0
    for (i in gray.indices step max(1, gray.size/512)) {
        if (gray.gray(i) >= 64) bright++
        count++
    }
    return if (bright < count*.05) 1 else 0
}

// track
internal fun track(p: Plan, frame: (Int) -> ByteArray): Tracked {
    val c = p.controls
    val s = p.source
    val indices = p.clock.indices
    val seed = p.seed
    c.progress(0.0)
    val gray = c.frameAt(s, frame, indices[seed])
    val forward = FaceTracker(p, gray, p.times[seed])
    val reverse = if (seed > 0) FaceTracker(p, gray, -p.times[seed]) else null
    val samples = arrayOfNulls<Sample>(indices.size)
    val dark = IntArray(indices.size)
    dark[seed] = darkFrame(gray)
    var done = 1

    // track.scan
    fun scan(direction: Int, tracker: FaceTracker): Boolean {
        var j = seed + direction
        while (j in indices.indices) {
            val next = c.frameAt(s, frame, indices[j])
            dark[j] = darkFrame(next)
            tracker.step(next, direction * p.times[j])
            if (++done % 16 == 0) c.progress(done.toDouble() / (indices.size+1))
            j += direction
        }
        val (frames, aborted) = tracker.finish()
        for (i in frames.indices) {
            if (i == 0 && direction < 0) continue
            if (i % 256 == 0) c.check()
            j = seed + direction*i
            samples[j] = frames[i].copy(time = p.times[j])
        }
        return aborted
    }
    val forwardLost = scan(1, forward)
    val reverseLost = reverse != null && scan(-1, reverse)
    c.check()
    return Tracked(samples.requireNoNulls().asList(), dark, forward.offAxisDeg, forwardLost || reverseLost,
        s.compressed, s.cameraUnstable)
}

// V8 FastMathHypot(x, y). In the two-term Kahan sum the first compensation is
// zero, and there is no third term to consume the second compensation.
internal fun v8Hypot(x: Double, y: Double): Double {
    val a = abs(x)
    val b = abs(y)
    if (a.isInfinite() || b.isInfinite()) return Double.POSITIVE_INFINITY
    val scale = max(a, b)
    if (scale.isNaN()) return Double.NaN
    if (scale == 0.0) return 0.0
    val u = a / scale
    val v = b / scale
    return sqrt(u*u + v*v) * scale
}
