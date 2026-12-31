package com.meetpr.barpath

import kotlin.math.*

// computeVelocityLoss
private fun computeVelocityLoss(values: List<Double?>): Pair<Double?, String?> {
    val speeds = values.filterNotNull()
    val n = speeds.size
    if (n != values.size || n < 2 || speeds.any { !it.isFinite() || it <= 0 }) return null to null
    if (n < 4) return (1-speeds.last()/speeds[0])*100 to "first_last"
    val first = (speeds[0]+speeds[1])/2
    val last = (speeds[n-2]+speeds[n-1])/2
    return (1-last/first)*100 to "ends2"
}

// selectReps
private fun selectReps(reps: List<Metrics>, expected: Int?): List<Metrics> {
    if (expected == null || reps.size <= expected) return reps
    val sorted = reps.sortedBy { it.rom }
    val extra = reps.size-expected
    val limit = .70*median(sorted.drop(extra).map { it.rom }.toDoubleArray())
    if (sorted[extra-1].rom >= limit) return reps
    val removed = sorted.take(extra).toSet()
    return reps.filterNot { it in removed }
}

private class Confidence(val level: String, val score: Double, val reasons: List<String>)

// confidenceForSet
private class ConfidenceForSet(reps: List<Metrics>, val reviewHome: Boolean) {
    private val rom = reps.map { it.rom }.toDoubleArray()
    private val mid = median(rom)
    private val unstable = rom.size >= CONF_ROM_MIN_REPS && mid > 0 && (rom.max()-rom.min())/mid > CONF_ROM_SPREAD

    // confidenceForSet.classify
    fun classify(m: Metrics, extraHard: List<String>, extraSoft: List<String>): Confidence {
        val hard = mutableListOf<String>()
        val soft = mutableListOf<String>()
        if (m.boundaryLimited) hard.add("BOUNDARY")
        if (m.pullUncertain) hard.add("PULL_UNCERTAIN")
        if (reviewHome) hard.add("HOME_REVIEW")
        if (m.gapCount > 0) hard.add("TRACK_GAP")
        if (unstable) {
            val deviation = abs(m.rom-mid)/mid
            if (deviation > CONF_ROM_DEVIATION) hard.add("ROM_OUTLIER")
            else if (deviation < CONF_ROM_DEVIATION) soft.add("ROM_UNSTABLE_SET")
        }
        if (m.device == null || m.device.mean <= 0 || m.phase.mean/m.device.mean < CONF_WINDOW_RATIO)
            soft.add("WINDOW_DISAGREE")
        if (m.qualityMedian == null) soft.add("NO_QUALITY")
        hard.addAll(extraHard)
        soft.addAll(extraSoft)
        return when {
            hard.isNotEmpty() -> Confidence("low", max(0, 20-5*(hard.size-1))/100.0, hard+soft)
            soft.isNotEmpty() -> Confidence("medium", max(40, 60-5*(soft.size-1))/100.0, soft)
            else -> Confidence("high", 1.0, emptyList())
        }
    }
}

// repDoubts
private fun Tracked.repDoubts(m: Metrics, c: Controls): List<String> = buildList {
    var clipped = false
    var count = 0
    var dim = 0
    for ((i, s) in samples.withIndex()) {
        if (i%256 == 0) c.check()
        if (s.time < m.tStart || s.time > m.tEnd) continue
        clipped = clipped || s.partialCircle
        count++
        if (dark[i] != 0) dim++
    }
    if (clipped) add("outOfFrame")
    if (dim > count/2.0) add("dark")
}

// vbt-engine.analyze diagnostics.seed (also emitted in trace before NO_REPS)
internal fun Plan.seedDiagnostics(sample: Sample): Seed {
    val circle = checkNotNull(request.circle)
    val x = checkNotNull(sample.x)
    val y = checkNotNull(sample.y)
    val shift = v8Hypot(x-cx, y-cy)
    val usedX = if (shift > 0) x/source.width else circle.x
    val usedY = if (shift > 0) y/source.height else circle.y
    return Seed(circle.x, circle.y, circle.radius, usedX, usedY, circle.radius, shift > 0, shift/r, 1.0)
}

// tracker-core.analyze / vbt-engine.analyze diagnostics
private fun Analysis.diagnostics(p: Plan, seed: Sample, conflict: Boolean): Diagnostics {
    val dt = diffArray(series.t)
    val med = median(dt)
    val p05 = percentile(dt, .05)
    val p95 = percentile(dt, .95)
    val timed = p.times.size
    val errors = p.clock.errors
    return Diagnostics(
        faceMotionPairs = 0,
        unobservedIntervals = series.gaps.holes.size,
        inputSamples = timed+errors.size,
        timedSamples = timed,
        usableTimingSamples = timed,
        timingInvalidFrames = errors.size,
        timingErrors = errors,
        validSamples = valid,
        usedSamples = series.n,
        droppedFrames = timed-valid,
        dropRate = (timed-valid).toDouble()/timed,
        trackingGapFrames = series.gaps.times.size,
        dtMedian = med,
        dtP05 = p05,
        dtP95 = p95,
        nominalFps = 1/med,
        isVFR = (p95-p05)/med > .15,
        sigmaY = series.sigma,
        sigmaV = series.sigma*d.noiseGain,
        vOn = series.vOn,
        vOff = series.vOff,
        sgWindowSeconds = WINDOW_SECONDS,
        sgNEquivalent = median(d.count),
        sgPolyOrder = POLY_ORDER,
        sgNoiseGain = d.noiseGain,
        qMin = qMin,
        metersPerPixel = metersPerPixel,
        deltaM = PHASE_DELTA_M.toDouble(),
        repOrder = reps.first().order,
        concentricAdjustments = reps.mapIndexedNotNull { i, m ->
            m.adjustment?.let { IndexedAdjustment(i+1, it.startSeconds, it.endSeconds, it.startCM, it.endCM) }
        },
        lockoutTails = reps.mapIndexedNotNull { i, m -> m.tail?.let { LockoutTail(i+1, it) } },
        rejectedCandidates = series.rejected,
        scale = scale,
        seedTime = p.times[p.seed],
        lift = p.request.lift,
        seed = p.seedDiagnostics(seed),
        orderConflict = conflict
    )
}

// vbt-engine.analyze
internal fun analyze(p: Plan, tracked: Tracked): Measurement {
    val c = p.controls
    c.check()
    if (tracked.trackLost) c.reject("TRACK_LOST")
    val a = analyzeTracked(p, tracked.samples)
    val first = p.request.startSeconds
    val lift = p.request.lift
    val expected = p.request.expectedReps
    val selected = selectReps(a.reps, expected)
    val count = RepCount(a.reps.size, expected, selected.size, expected == null || expected == selected.size,
        selected.size != a.reps.size)
    val s = a.series
    var k = 0
    val frames = tracked.samples.mapIndexed { j, sample ->
        if (j%128 == 0) c.check()
        val time = sample.time-first
        if (k >= s.n || s.t[k] != sample.time) MotionFrame(time, false, null, null, null)
        else {
            val i = k++
            MotionFrame(time, true, (a.originX+s.X[i]/a.metersPerPixel)/p.source.width,
                (a.originY-s.Y[i]/a.metersPerPixel)/p.source.height, if (a.d.count[i] >= 2) s.V[i] else null)
        }
    }
    val doubts = buildList {
        if (tracked.compressed) add("compressed")
        if (tracked.cameraUnstable) add("unstable")
        if (tracked.offAxisDeg != null && tracked.offAxisDeg > 30) add("oblique")
    }
    val group = buildList {
        val user = a.scale.userRadiusPx
        val rim = a.scale.rimRadiusPx
        if (rim != null && abs(user-rim) > .10*user) add("SCALE_SUSPECT")
        if (!count.matches) add("COUNT_MISMATCH")
    }
    val classifier = ConfidenceForSet(selected, s.reviewHome)
    val reps = selected.map { m ->
        val local = tracked.repDoubts(m, c)
        val travel = m.rom*100
        val bottom = m.phase.start.t-first
        val top = m.phase.end.t-first
        val hard = buildList {
            if (doubts.isNotEmpty() || local.isNotEmpty()) add("SHOOTING")
            if (travel > (if (lift == "bench") 60 else 85)) add("ROM_IMPLAUSIBLE")
        }
        val confidence = classifier.classify(m, hard, group)
        Repetition(min(m.tStart-first, bottom), bottom, top, max(m.tEnd-first, top), m.phase.mean, travel,
            m.device?.mean, m.device?.start?.t?.minus(first), m.device?.end?.t?.minus(first),
            confidence.level, confidence.score, confidence.reasons, m.order, m.adjustment, m.tail?.let { true }, m.tail, local)
    }
    val loss = computeVelocityLoss(reps.map { it.mean })
    val thresholdLoss = computeVelocityLoss(reps.map { it.meanThreshold })
    val usual = if (lift == "deadlift") "con-first" else "ecc-first"
    val conflict = reps.any { it.order != usual }
    val incomplete = s.rejected.any {
        it["reason"] in listOf("GAP_IN_CONCENTRIC", "TIME_GAP_IN_CONCENTRIC", "UNOBSERVED_ENDPOINT")
    }
    val review = !count.matches || doubts.isNotEmpty() || conflict || incomplete ||
        reps.any { it.confidence != "high" || it.doubts.isNotEmpty() }
    val diagnostics = a.diagnostics(p, tracked.samples[p.seed], conflict)
    c.check()
    c.progress(1.0)
    c.check()
    return Measurement("0.3.2-spike", "barpath-v5", true, reps, count, frames, doubts, review,
        loss.first, loss.second, thresholdLoss.first, diagnostics)
}
